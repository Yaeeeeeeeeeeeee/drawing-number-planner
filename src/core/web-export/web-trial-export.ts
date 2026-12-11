import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, open, realpath, rm, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { PassThrough, Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import Database from 'better-sqlite3';
import { createDatabaseSnapshot } from '../../db/backup.js';
import type { PlannerDatabase } from '../../db/database.js';
import { validateWorkspaceRelativePath } from '../files/workspace-paths.js';
import { ArchiverOutboundArchiveWriter } from '../outbound/outbound-package-service.js';
import type { TaskContext } from '../tasks/task-types.js';
import { WEB_EXPORT_ROOT, WEB_SCHEMA_MAX, type WebExportResult } from './web-export-types.js';

type Category = 'pdf' | 'bom-asset' | 'qr-indexed' | 'qr-manual';
type Reference = { category: Category; id: number | string; source: string; fileName?: string; expectedHash?: string };
type Failure = { category: Category; recordId: number | string; relativePath?: string; reason: string };
type Fingerprint = { sizeBytes: number; sha256: string };
type Payload = Fingerprint & { path: string; category: Category | 'database'; categories?: Category[] };
type Located = { reference: Reference; source: string; archivePath: string; sizeBytes: number };
const reportPaths = {
  files: 'checksums/files-sha256.json',
  integrity: 'checks/source-integrity.json',
  qrManualPathMap: 'checks/qr-manual-path-map.json',
};
const tableQueries = [
  ['pdf', 'pdf_files', 'id, relative_path as source'],
  ['bom-asset', 'bom_assets', 'id, relative_path as source'],
  ['qr-indexed', 'qr_code_files', 'id, relative_path as source'],
  ['qr-manual', 'qr_manual_files', 'id, absolute_path as source, file_name as fileName, content_sha256 as expectedHash'],
] as const;

function error(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}
function codeOf(reason: unknown) {
  return typeof reason === 'object' && reason && 'code' in reason ? String(reason.code) : '';
}
function portablePath(input: string): string {
  validateWorkspaceRelativePath(input);
  const parts = input.split(/[\\/]/);
  if (parts.some(part => !part || /[<>:"|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part))) {
    throw error('UNSAFE_PATH', '文件路径不适用于 Windows ZIP');
  }
  return parts.join('/');
}
function inside(root: string, file: string) {
  const diff = relative(root, file);
  return diff === '' || (diff !== '..' && !diff.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) && !isAbsolute(diff));
}
function checkExtension(path: string, category: Category) {
  const extensions = category === 'pdf' || category === 'qr-manual' ? ['.pdf']
    : category === 'bom-asset' ? ['.png', '.jpg', '.jpeg', '.webp'] : ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf'];
  if (!extensions.includes(extname(path).toLowerCase())) throw error('UNSUPPORTED_FILE_TYPE', '文件格式与索引类型不符');
}
async function inspectFile(root: string, source: string) {
  if (!inside(root, source)) throw error('PATH_OUTSIDE_WORKSPACE', '路径越界');
  let path = root;
  for (const component of relative(root, source).split(/[\\/]/)) {
    path = join(path, component);
    const item = await lstat(path);
    if (item.isSymbolicLink()) throw error('SYMLINK', '路径包含符号链接或目录联接');
  }
  const canonical = await realpath(source);
  const item = await lstat(source);
  if (!inside(root, canonical) || relative(source, canonical) !== '' || !item.isFile()) {
    throw error('UNSAFE_PATH', '目标不是可安全读取的原始文件');
  }
  return item;
}
async function locate(reference: Reference, workspace: string | null): Promise<Located> {
  if (reference.category === 'qr-manual') {
    const id = String(reference.id);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || portablePath(id) !== id || typeof reference.source !== 'string' || !isAbsolute(reference.source)
        || !reference.fileName || portablePath(reference.fileName) !== reference.fileName) {
      throw error('UNSAFE_PATH', '手动二维码记录路径无效');
    }
    if (/^(?:\\\\|\/\/)/.test(reference.source)) throw error('UNSAFE_PATH', '手动二维码仅接受本机路径');
    checkExtension(reference.source, reference.category);
    checkExtension(reference.fileName, reference.category);
    const source = resolve(reference.source);
    const { size } = await inspectFile(parse(source).root, source);
    return { reference, source, archivePath: `files/qr-manual/${id}/${reference.fileName}`, sizeBytes: size };
  }
  const path = portablePath(reference.source);
  checkExtension(path, reference.category);
  if (!workspace) throw error('WORKSPACE_NOT_CONFIGURED', '未配置资料根目录');
  const source = join(workspace, ...path.split('/'));
  const { size } = await inspectFile(workspace, source);
  return { reference, source, archivePath: `files/materials/${path}`, sizeBytes: size };
}

async function streamFingerprint(source: string, signal: AbortSignal, target?: string, root?: string): Promise<Fingerprint> {
  const hash = createHash('sha256');
  let sizeBytes = 0;
  const file = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = await file.stat();
    const same = (other: typeof before) => before.dev === other.dev && before.ino === other.ino && before.size === other.size
      && before.mtimeMs === other.mtimeMs && before.ctimeMs === other.ctimeMs;
    if (!before.isFile() || (root && !same(await inspectFile(root, source)))) throw error('SOURCE_CHANGED', '原文件已变化');
    const stream = before.size > 0 ? file.createReadStream({ autoClose: false, end: before.size - 1 }) : Readable.from([]);
    const meter = new PassThrough();
    meter.on('data', (chunk: Buffer) => { hash.update(chunk); sizeBytes += chunk.length; });
    await pipeline(stream, meter, target ? createWriteStream(target, { flags: 'wx' })
      : new Writable({ write(_chunk, _encoding, next) { next(); } }), { signal });
    if (sizeBytes !== before.size || !same(await file.stat()) || (root && !same(await inspectFile(root, source)))) {
      throw error('SOURCE_CHANGED', '原文件在读取期间发生变化');
    }
    return { sizeBytes, sha256: hash.digest('hex') };
  } finally { await file.close(); }
}

function missing(reference: Reference, reason: unknown): Failure {
  let relativePath: string | undefined;
  if (reference.category !== 'qr-manual') {
    try { relativePath = portablePath(reference.source); } catch { /* Never disclose an invalid or external path. */ }
  }
  const code = codeOf(reason);
  return { category: reference.category, recordId: typeof reference.id === 'number' || /^[a-zA-Z0-9_-]+$/.test(reference.id) ? reference.id : 'invalid-id', ...(relativePath ? { relativePath } : {}),
    reason: ['ENOENT', 'ENOTDIR'].includes(code) ? 'FILE_NOT_FOUND' : code || 'COPY_FAILED' };
}

const sqlIdentifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';
function inspectSnapshot(path: string) {
  const snapshot = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const integrityCheck = snapshot.pragma('integrity_check') as Array<{ integrity_check: string }>;
    if (integrityCheck.length !== 1 || integrityCheck[0].integrity_check !== 'ok') {
      throw error('INTEGRITY_CHECK_FAILED', '数据库完整性检查失败，已停止导出');
    }
    const foreignKeyCheck = snapshot.pragma('foreign_key_check') as unknown[];
    if (foreignKeyCheck.length) throw error('FOREIGN_KEY_CHECK_FAILED', `数据库存在 ${foreignKeyCheck.length} 项外键违例，已停止导出`);
    const schemaVersion = Number(snapshot.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get());
    if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1) throw error('UNKNOWN_SCHEMA', '无法读取数据库 Schema 版本');
    const names = snapshot.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND substr(name,1,7) <> 'sqlite_' ORDER BY name").pluck().all() as string[];
    const tables = names.map(name => ({ name, rowCount: Number(snapshot.prepare(`SELECT count(*) FROM ${sqlIdentifier(name)}`).pluck().get()) }));
    const references = tableQueries.flatMap(([category, table, selection]) => !names.includes(table) ? []
      : (snapshot.prepare(`SELECT ${selection} FROM ${table} ORDER BY id`).all() as Omit<Reference, 'category'>[])
        .map(row => ({ ...row, category })));
    const highlightedTables = tables.filter(row => row.name.startsWith('drawing_lifecycle_') ||
      ['qr_manual_files', 'outbound_package_parts', 'bom_current', 'appearance_bom_current', 'pdf_product_assignments'].includes(row.name));
    return { references, checks: { integrityCheck, foreignKeyCheck, foreignKeyViolationCount: 0, schemaVersion,
      tableCount: tables.length, expectedTableCount: 71, tableCountMatchesExpected: tables.length === 71, tables, highlightedTables } };
  } finally { snapshot.close(); }
}
async function requireSpace(directory: string, bytes: number) {
  const disk = await statfs(directory, { bigint: true });
  if (disk.bavail * disk.bsize < BigInt(Math.ceil(bytes))) throw error('ENOSPC', '目标磁盘空间不足，无法生成导出包');
}

export async function exportWebTrialPackage(input: {
  database: PlannerDatabase;
  workspaceRoot: string | null;
  destination: string;
  desktopAppVersion: string;
}, task: TaskContext): Promise<WebExportResult> {
  const { database, destination, desktopAppVersion } = input;
  if (!isAbsolute(destination) || extname(destination).toLowerCase() !== '.zip') throw error('INVALID_OUTPUT', '请选择 ZIP 保存位置');
  const directory = await realpath(dirname(destination));
  if (/^(?:\\\\|\/\/)/.test(directory)) throw error('INVALID_OUTPUT', '请选择本机目录保存 ZIP');
  const output = join(directory, basename(destination));
  try { await lstat(output); throw error('EEXIST', '目标 ZIP 已存在，请选择新文件名'); }
  catch (reason) { if (codeOf(reason) !== 'ENOENT') throw reason; }
  const workspace = input.workspaceRoot ? await realpath(input.workspaceRoot).catch(reason => {
    if (['ENOENT', 'EACCES', 'EPERM'].includes(codeOf(reason))) return null;
    throw reason;
  }) : null;
  if ((workspace && inside(workspace, directory)) || (input.workspaceRoot && inside(resolve(input.workspaceRoot), directory))) {
    throw error('INVALID_OUTPUT', '请选择资料根目录以外的位置保存 ZIP');
  }
  const report = (phase: string, message: string, processed = 0, total: number | null = null) =>
    task.report({ phase, message, processed, total });
  report('snapshot', '正在生成 SQLite 快照');
  await requireSpace(directory, Number(database.pragma('page_count', { simple: true })) *
    Number(database.pragma('page_size', { simple: true })) + 1024 * 1024);
  task.throwIfCancelled();
  const staging = await mkdtemp(join(directory, '.drawing-planner-export-'));
  try {
    const dbPath = 'db/planner.db';
    const dbFile = join(staging, dbPath);
    await mkdir(dirname(dbFile));
    createDatabaseSnapshot(database, database.name, dbFile);
    task.throwIfCancelled();
    report('integrity', '正在检查数据库完整性和外键');
    const { checks, references } = inspectSnapshot(dbFile);
    const dbFingerprint = await streamFingerprint(dbFile, task.signal);
    const failures: Failure[] = [];
    const records: Located[] = [];
    report('inventory', '数据库检查通过，正在核对文件索引', 0, references.length);
    for (const [index, reference] of references.entries()) {
      task.throwIfCancelled();
      try { records.push(await locate(reference, workspace)); }
      catch (reason) { failures.push(missing(reference, reason)); }
      report('inventory', '数据库检查通过，正在核对文件索引', index + 1, references.length);
    }
    const candidateSizes = new Map(records.map(record => [record.archivePath, record.sizeBytes]));
    const bytes = [...candidateSizes.values()].reduce((total, value) => total + value, 0);
    await requireSpace(directory, 2 * bytes + dbFingerprint.sizeBytes + 1024 * 1024 + references.length * 1024);
    const entries: Payload[] = [];
    const qrFiles: Array<{ file_id: string; path: string; file_name: string; sizeBytes: number; sha256: string }> = [];
    const copied = new Map<string, { source: string; payload: Payload }>();
    report('copy', '数据库检查通过，正在收集业务文件', 0, records.length);
    for (const [index, record] of records.entries()) {
      task.throwIfCancelled();
      const { reference, source, archivePath } = record;
      const key = reference.category === 'qr-manual' ? 'manual:' + source : archivePath.normalize('NFC').toLowerCase();
      const previous = copied.get(key);
      const target = join(staging, archivePath);
      try {
        if (previous && previous.source !== source) throw error('PATH_COLLISION', '包内文件路径冲突');
        let payload = previous?.payload;
        if (!payload) {
          await mkdir(dirname(target), { recursive: true });
          const fingerprint = await streamFingerprint(source, task.signal, target, reference.category === 'qr-manual' ? parse(source).root : workspace!);
          if (reference.expectedHash && reference.expectedHash !== fingerprint.sha256) throw error('SOURCE_CHANGED', '手动二维码原始内容与登记指纹不一致');
          payload = { ...fingerprint, path: archivePath, category: reference.category, categories: [reference.category] };
          copied.set(key, { source, payload });
          entries.push(payload);
        }
        if (reference.expectedHash && reference.expectedHash !== payload.sha256) throw error('SOURCE_CHANGED', '手动二维码原始内容与登记指纹不一致');
        if (!payload.categories?.includes(reference.category)) payload.categories?.push(reference.category);
        if (reference.category === 'qr-manual') qrFiles.push({
          file_id: String(reference.id), path: payload.path, file_name: reference.fileName!,
          sizeBytes: payload.sizeBytes, sha256: payload.sha256,
        });
      } catch (reason) {
        if (!previous) await rm(target, { force: true });
        task.throwIfCancelled();
        if (codeOf(reason) === 'ENOSPC') throw error('ENOSPC', '目标磁盘空间不足，已停止导出');
        failures.push(missing(reference, reason));
      }
      report('copy', '数据库检查通过，正在收集业务文件', index + 1, records.length);
    }
    const webCompatible = checks.schemaVersion <= WEB_SCHEMA_MAX;
    const complete = failures.length === 0;
    const fileCounts = Object.fromEntries(tableQueries.map(([category]) => [category, {
      references: references.filter(row => row.category === category).length,
      exported: entries.filter(row => row.categories?.includes(category)).length,
      missing: failures.filter(row => row.category === category).length,
    }]));
    const manifest = {
      formatVersion: 1, exportedAt: new Date().toISOString(), desktopAppVersion, schemaVersion: checks.schemaVersion,
      snapshotMethod: 'VACUUM main INTO', database: { path: dbPath, ...dbFingerprint }, integrityCheck: 'ok',
      foreignKeyViolationCount: 0, tableCount: checks.tableCount, expectedTableCount: checks.expectedTableCount,
      tableCountMatchesExpected: checks.tableCountMatchesExpected, fileCounts, missingCount: failures.length,
      complete, webSchemaCompatibility: { compatible: webCompatible, supportedThrough: WEB_SCHEMA_MAX,
        message: webCompatible ? '符合 Web 当前 Schema 上限' : 'Web 暂不兼容此 Schema' },
      historyArchivePolicy: 'metadata-only', reports: reportPaths,
    };
    const metadata = [
      ['manifest.json', manifest],
      [reportPaths.integrity, checks],
      [reportPaths.files, { files: [{ ...manifest.database, category: 'database' }, ...entries], missingFiles: failures }],
      [reportPaths.qrManualPathMap, { count: qrFiles.length, sourceCount: fileCounts['qr-manual'].references, files: qrFiles }],
    ] as const;
    for (const [path, value] of metadata) {
      await mkdir(dirname(join(staging, path)), { recursive: true });
      await writeFile(join(staging, path), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    }
    const zip = join(staging, 'pending.zip');
    const directories = ['files/materials/', 'files/qr-manual/'];
    const paths = [dbPath, ...entries.map(entry => entry.path), ...metadata.map(([name]) => name)];
    const zipEntries = [...directories.map(path => ({ sourcePath: '', archiveName: `${WEB_EXPORT_ROOT}/${path}`, directory: true })),
      ...paths.map(path => ({ sourcePath: join(staging, path), archiveName: `${WEB_EXPORT_ROOT}/${path}` }))];
    report('zip', '正在生成 ZIP', 0, zipEntries.length);
    const written = await new ArchiverOutboundArchiveWriter().write({
      temporaryPath: zip, signal: task.signal,
      entries: zipEntries,
      onProgress: (done, total) => report('zip', '正在生成 ZIP', done, total),
    });
    if (written !== zipEntries.length) throw error('ZIP_INCOMPLETE', 'ZIP 写入条目数量不一致');
    report('verify', '正在计算 ZIP SHA-256');
    const { sha256 } = await streamFingerprint(zip, task.signal);
    task.beginFinalizing();
    await link(zip, output);
    return { path: output, sha256, fileCount: entries.length, missingCount: failures.length, schemaVersion: checks.schemaVersion,
      tableCount: checks.tableCount, webCompatible, complete };
  } catch (reason) {
    if (codeOf(reason) === 'ENOSPC') throw error('ENOSPC', '目标磁盘空间不足，已停止导出');
    if (codeOf(reason) === 'EEXIST') throw error('EEXIST', '目标 ZIP 已存在，请选择新文件名');
    throw reason;
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

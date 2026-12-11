import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type PlannerDatabase } from '../../src/db/database.js';
import { migrateDatabase } from '../../src/db/migrations.js';
import { exportWebTrialPackage } from '../../src/core/web-export/web-trial-export.js';
import { WEB_EXPORT_ROOT } from '../../src/core/web-export/web-export-types.js';
import type { TaskContext } from '../../src/core/tasks/task-types.js';
import { populateWebExportFixture, samplePdfPath } from '../fixtures/web-export.js';
import { startServer } from '../../src/server/start-server.js';

const digest = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const unzip = (zip: string, target: string) => {
  const test = spawnSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])', zip, target]);
  expect(test.status, test.stderr.toString()).toBe(0);
  return join(target, WEB_EXPORT_ROOT);
};
function task(controller = new AbortController(), report: TaskContext['report'] = vi.fn()): TaskContext {
  return { id: 'synthetic', signal: controller.signal, report, throwIfCancelled: () => controller.signal.throwIfAborted(), beginFinalizing: vi.fn() };
}
describe('D04 desktop export', () => {
  let root: string;
  let db: PlannerDatabase;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'd04-tests-'));
    db = openDatabase(join(root, 'planner.db'));
    migrateDatabase(db, { databaseExists: false, createBackup() {} });
  });
  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  it('creates an independently verifiable package with all 71 tables, committed WAL, deduplicated files and sanitized manifests', async () => {
    db.pragma('journal_mode = WAL');
    db.pragma('wal_autocheckpoint = 0');
    const reader = new Database(db.name);
    reader.exec('BEGIN');
    reader.prepare('SELECT count(*) FROM products').get();
    const { workspaceRoot } = populateWebExportFixture(db, root, { missing: true, large: true, hostileIndex: true });
    symlinkSync(join(workspaceRoot, samplePdfPath), join(workspaceRoot, 'linked.pdf'));
    db.prepare(`INSERT INTO pdf_files(relative_path,file_name,match_status,conversion_type,size_bytes,modified_at,scanned_at)
      VALUES ('linked.pdf','linked.pdf','unmatched','outlined',1,'test','test')`).run();
    const source = digest(readFileSync(db.name));
    const wal = digest(readFileSync(db.name + '-wal'));
    const file = digest(readFileSync(join(workspaceRoot, samplePdfPath)));
    const beforeNet = vi.spyOn(globalThis, 'fetch');
    try {
      const destination = join(root, '出口.zip');
      const result = await exportWebTrialPackage({ database: db, workspaceRoot, destination, desktopAppVersion: '1.8.1' }, task());
      expect(result).toMatchObject({ complete: false, schemaVersion: 30, webCompatible: true, fileCount: 4, missingCount: 3, tableCount: 71 });
      expect(result.sha256).toBe(digest(readFileSync(destination)));
      expect(digest(readFileSync(db.name))).toBe(source);
      expect(digest(readFileSync(db.name + '-wal'))).toBe(wal);
      expect(digest(readFileSync(join(workspaceRoot, samplePdfPath)))).toBe(file);
      expect(beforeNet).not.toHaveBeenCalled();
      const packageRoot = unzip(destination, join(root, 'unpacked'));
      const json = (path: string) => JSON.parse(readFileSync(join(packageRoot, path), 'utf8'));
      const { database, reports, historyArchivePolicy } = json('manifest.json');
      expect(historyArchivePolicy).toBe('metadata-only');
      expect(digest(readFileSync(join(packageRoot, database.path)))).toBe(database.sha256);
      const ready = new Database(join(packageRoot, database.path), { readonly: true });
      try {
        expect(ready.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(ready.pragma('foreign_key_check')).toEqual([]);
        expect(ready.prepare("SELECT sku FROM products WHERE sku = 'MOCK-EXPORT'").pluck().get()).toBe('MOCK-EXPORT');
        expect(ready.prepare('SELECT zip_relative_path FROM outbound_package_parts').pluck().get()).toBe('历史外发.zip');
      } finally { ready.close(); }
      const integrity = json(reports.integrity);
      expect(integrity.tables).toHaveLength(71);
      expect(integrity.highlightedTables).toContainEqual({ name: 'qr_manual_files', rowCount: 2 });
      expect(integrity.highlightedTables).toContainEqual({ name: 'outbound_package_parts', rowCount: 1 });
      const checksums = json(reports.files);
      expect(checksums.files).toHaveLength(5);
      expect(checksums.missingFiles.map((entry: {reason: string}) => entry.reason).sort())
        .toEqual(['FILE_NOT_FOUND', 'SYMLINK', 'UNSUPPORTED_FILE_TYPE']);
      for (const entry of checksums.files) {
        const bytes = readFileSync(join(packageRoot, entry.path));
        expect(bytes.length).toBe(entry.sizeBytes);
        expect(digest(bytes)).toBe(entry.sha256);
      }
      const qr = json(reports.qrManualPathMap);
      expect(qr.files.map((row: {file_id: string}) => row.file_id)).toEqual(['test-001', 'test-002']);
      expect(new Set(qr.files.map((row: {path: string}) => row.path)).size).toBe(1);
      for (const path of ['manifest.json', ...Object.values(reports) as string[]]) {
        expect(readFileSync(join(packageRoot, path), 'utf8')).not.toContain(root);
      }
      expect(existsSync(join(packageRoot, 'files/materials/settings.json'))).toBe(false);
      expect(existsSync(join(packageRoot, 'exports'))).toBe(false);
      expect(readdirSync(root).some(name => name.startsWith('.drawing-planner-export-'))).toBe(false);
    } finally { beforeNet.mockRestore(); reader.close(); }
  });
  it('aborts on foreign key violations and leaves no incomplete ZIP', async () => {
    db.pragma('foreign_keys = OFF');
    db.prepare("INSERT INTO outbound_package_parts(package_id,part_number,zip_relative_path) VALUES (999,1,'missing.zip')").run();
    const destination = join(root, 'broken.zip');
    await expect(exportWebTrialPackage({ database: db, workspaceRoot: null, destination, desktopAppVersion: '1.8.1' }, task()))
      .rejects.toMatchObject({ code: 'FOREIGN_KEY_CHECK_FAILED' });
    expect(existsSync(destination)).toBe(false);
    expect(readdirSync(root).some(name => name.startsWith('.drawing-planner-export-'))).toBe(false);
  });
  it('marks newer schemas incompatible and reports a table count difference without modifying the schema', async () => {
    db.prepare("INSERT INTO schema_migrations(version,applied_at) VALUES (31,'test')").run();
    db.exec('CREATE TABLE mock_future(id INTEGER)');
    const destination = join(root, 'upgraded.zip');
    const result = await exportWebTrialPackage({ database: db, workspaceRoot: null, destination, desktopAppVersion: '1.8.1' }, task());
    expect(result).toMatchObject({ complete: true, schemaVersion: 31, webCompatible: false, tableCount: 72 });
    const packageRoot = unzip(destination, join(root, 'unpacked'));
    expect(JSON.parse(readFileSync(join(packageRoot, 'checks/qr-manual-path-map.json'), 'utf8'))).toEqual({ count: 0, sourceCount: 0, files: [] });
    expect(existsSync(join(packageRoot, 'files/materials'))).toBe(true);
  });
  it('cleans temporary files when the user cancels and never overwrites a ZIP', async () => {
    const { workspaceRoot } = populateWebExportFixture(db, root);
    const destination = join(root, 'cancelled.zip');
    const input = { database: db, workspaceRoot, destination, desktopAppVersion: '1.8.1' };
    const controller = new AbortController();
    await expect(exportWebTrialPackage(input, task(controller, progress => {
      if (progress.phase === 'copy' && progress.processed === 1) controller.abort(new Error('cancelled'));
    }))).rejects.toThrow('cancelled');
    expect(readdirSync(root).some(name => name.startsWith('.drawing-planner-export-'))).toBe(false);
    const zipAbort = new AbortController();
    await expect(exportWebTrialPackage(input, task(zipAbort, progress => {
      if (progress.phase === 'zip' && progress.processed === 1) zipAbort.abort(new Error('cancelled in ZIP'));
    }))).rejects.toThrow('cancelled in ZIP');
    expect(existsSync(destination)).toBe(false);
    expect(readdirSync(root).some(name => name.startsWith('.drawing-planner-export-'))).toBe(false);
    await exportWebTrialPackage(input, task());
    const original = digest(readFileSync(destination));
    await expect(exportWebTrialPackage(input, task())).rejects.toMatchObject({ code: 'EEXIST' });
    expect(digest(readFileSync(destination))).toBe(original);
  });
  it('holds database switching while private desktop export runs and exposes no HTTP export command', async () => {
    const server = await startServer({ dataDir: join(root, 'service'), port: 0 });
    const destination = join(root, 'ipc.zip');
    try {
      const response = await fetch(server.url + '/api/tasks/web-trial-export', { method: 'POST',
        headers: { origin: server.url, 'x-planner-token': server.token, 'content-type': 'application/json' },
        body: JSON.stringify({ destination }),
      });
      expect(response.status).toBe(404);
      expect(existsSync(destination)).toBe(false);
      const started = server.webExportAction('start', destination, '1.8.1')!;
      await expect(server.prepareDatabaseSwitch()).rejects.toMatchObject({ code: 'DATABASE_SWITCH_BUSY' });
      await vi.waitFor(() => expect(server.webExportAction('status', started.id)?.status).toBe('completed'), { timeout: 5_000 });
      expect(existsSync(destination)).toBe(true);
    } finally { await server.close(); }
  });
});

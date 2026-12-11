import { exportWebTrialPackage } from '../core/web-export/web-trial-export.js';
import { WEB_EXPORT_KIND } from '../core/web-export/web-export-types.js';
import type { LocalTaskView } from '../core/tasks/task-types.js';
import { AitSelections } from '../core/packaging/ait-selections.js';
import {registerPackagingTemplateInspectionRoutes} from './routes/packaging-template-inspection.js';
import { createHash } from 'node:crypto';
import { AppearanceService } from '../core/products/appearance-service.js';
import { registerAppearanceRoutes } from './routes/appearances.js';
import { QrManualService, type QrManualInput } from '../core/qr/qr-manual-service.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';

import Fastify, {type FastifyRequest,type FastifyReply,type HookHandlerDoneFunction,type RouteOptions,type FastifyInstance} from 'fastify';
import Database from 'better-sqlite3';
import {validateProductionDatabaseConnection} from '../main/database-validation.js';
import fastifyStatic from '@fastify/static';

import { resolveAppPaths } from '../core/config/app-paths.js';
import { BomService } from '../core/bom/bom-service.js';
import { DictionaryService } from '../core/dictionaries/dictionary-service.js';
import { DrawingQueryService } from '../core/drawings/drawing-query-service.js';
import { FileRepository } from '../core/files/file-repository.js';
import { FileService } from '../core/files/file-service.js';
import { MaterialBatchService } from '../core/files/material-batch-service.js';
import { OutboundReferenceService } from '../core/outbound/outbound-reference-service.js';
import { OutboundPackageService } from '../core/outbound/outbound-package-service.js';
import { cleanupStaleOutboundArtifacts } from '../core/outbound/outbound-artifact-ownership.js';
import { IndexedPdfResolver } from '../core/files/indexed-pdf-resolver.js';
import { resolveWorkspacePath } from '../core/files/workspace-paths.js';
import { WorkspaceSettingsStore } from '../core/files/workspace-settings.js';
import { PlanningService } from '../core/planning/planning-service.js';
import { ProductService } from '../core/products/product-service.js';
import { QrService } from '../core/qr/qr-service.js';
import { QrRepository } from '../core/qr/qr-repository.js';
import { openDatabase } from '../db/database.js';
import { migrateDatabase } from '../db/migrations.js';
import { registerDictionaryRoutes } from './routes/dictionaries.js';
import { registerBomRoutes } from './routes/boms.js';
import { registerDrawingRoutes } from './routes/drawings.js';
import { registerFileRoutes } from './routes/files.js';
import { registerEmailTemplateImportRoutes } from './routes/email-template-import.js';
import { registerImportRoutes } from './routes/import.js';
import { registerMaterialBatchRoutes } from './routes/material-batches.js';
import { registerOutboundReferenceRoutes } from './routes/outbound-reference.js';
import { registerOutboundPackageRoutes } from './routes/outbound-packages.js';
import { registerProductRoutes } from './routes/products.js';
import { ProductCleanupService } from '../core/products/product-cleanup-service.js';
import { registerPlanningRoutes } from './routes/planning.js';
import {PlanningDraftStore} from '../core/planning/planning-draft-store.js';
import { registerQrCodeRoutes } from './routes/qr-codes.js';
import { TaskRegistry } from '../core/tasks/task-registry.js';
import { registerTaskRoutes } from './routes/tasks.js';
import {PackagingCatalogService} from '../core/packaging/packaging-catalog.js';
import {PackagingTaskService} from '../core/packaging/packaging-task-service.js';
import {WindowsIllustratorAutomation} from '../core/packaging/illustrator-automation.js';
import {PackagingMonitor} from '../core/packaging/packaging-monitor.js';
import {registerPackagingCatalogRoutes} from './routes/packaging-catalog.js';
import {registerPackagingTaskRoutes} from './routes/packaging-tasks.js';
import { assertLoopbackHost, registerLocalAccess } from './security/local-access.js';
import type { StartupPhase } from '../service/startup-progress.js';

export interface ServerOptions {
  host?: '127.0.0.1';
  port?: number;
  token?: string;
  dataDir?: string;
  allowedOrigins?: string[];
  rendererDir?: string;
  requireExistingDatabase?: boolean;
  scanStallTimeoutMs?: number;
  onStartupProgress?: (phase: StartupPhase) => void;
}

export interface RunningServer {
  url: string;
  token: string;
  qrManualAction(action: string, input: unknown): unknown;
  selectAitTrusted(path: unknown): unknown;
  resolvePdfFilePath(id: unknown): string;
  resolveBomAssetPath(id: unknown): string;
  resolveQrFilePath(relativePath: string): { path: string; mimeType: string };
  setOutboundOutputRoot(path: string): string;
  resolveOutboundPackagePath(id: unknown, partNumber?: unknown): string;
  prepareDatabaseSwitch(): Promise<void>;
  webExportAction(action: string, input?: string, desktopAppVersion?: string): LocalTaskView | null;
  close(): Promise<void>;
}

class QrFileResolverError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
function qrFileError(code: string, message: string): QrFileResolverError { return new QrFileResolverError(code, message); }

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? '127.0.0.1';
  assertLoopbackHost(host);
  const token = options.token ?? crypto.randomUUID();
  const paths = resolveAppPaths(options.dataDir ?? join(process.cwd(), 'work', 'runtime-data'));
  mkdirSync(paths.baseDir, { recursive: true });
  mkdirSync(paths.exports, { recursive: true });
  options.onStartupProgress?.('database-open');
  const databaseExists = Boolean(options.requireExistingDatabase) || existsSync(paths.database);
  // SQLite enforces existence at open, including after the async desktop stop.
  const database = options.requireExistingDatabase
    ? new Database(paths.database,{fileMustExist:true}) : openDatabase(paths.database);
  let server: ReturnType<typeof Fastify> | undefined;
  let packagingTasks:PackagingTaskService|undefined;
  let packagingMonitor:PackagingMonitor|undefined;
  try {
    if (options.requireExistingDatabase) {
      options.onStartupProgress?.('database-validation');
      validateProductionDatabaseConnection(database);
      database.pragma('foreign_keys = ON');
      database.pragma('journal_mode = WAL');
    }
    options.onStartupProgress?.('database-migration');
    migrateDatabase(database, {
      databaseExists,
      createBackup() {},
    });
    options.onStartupProgress?.('service-initialization');
    server = Fastify({ logger: false, forceCloseConnections: true });
    let switchingDatabase = false;
    let shuttingDown = false;
    const activeRequests = new Map<string,{runningHandlers:number;responseEnded:boolean}>();
    const endResponse = (request:FastifyRequest) => {
      const state = activeRequests.get(request.id);
      if (!state) return;
      state.responseEnded = true;
      if (state.runningHandlers === 0) activeRequests.delete(request.id);
    };
    server.addHook('onRequest', async (request:FastifyRequest, reply:FastifyReply) => {
      if (shuttingDown) return reply.code(503).send({error:{code:'SERVICE_STOPPING',message:'本地服务正在停止'}});
      if (switchingDatabase) return reply.code(503).send({error:{code:'DATABASE_SWITCHING',message:'数据库切换准备中，请稍后重试'}});
      activeRequests.set(request.id,{runningHandlers:0,responseEnded:false});
      reply.raw.once('close',()=>endResponse(request));
    });
    server.addHook('onResponse', async (request:FastifyRequest) => { endResponse(request); });
    server.addHook('onRequestAbort', async (request:FastifyRequest) => { endResponse(request); });
    server.addHook('onRoute',(route:RouteOptions)=>{
      const handler=route.handler;
      route.handler=function(this:FastifyInstance,request:FastifyRequest,reply:FastifyReply){
        // An aborted pre-handler may resume after the request gate closed.
        if (shuttingDown) return reply.code(503).send({error:{code:'SERVICE_STOPPING',message:'本地服务正在停止'}});
        if (switchingDatabase) return reply.code(503).send({error:{code:'DATABASE_SWITCHING',message:'数据库切换准备中，请稍后重试'}});
        const state=activeRequests.get(request.id)??{runningHandlers:0,responseEnded:reply.raw.destroyed};
        activeRequests.set(request.id,state); state.runningHandlers++;
        const settled=()=>{
          state.runningHandlers--;
          if (state.responseEnded && state.runningHandlers===0) activeRequests.delete(request.id);
        };
        try {
          const result=handler.call(this,request,reply);
          if (result && typeof (result as {then?:unknown}).then==='function') return Promise.resolve(result).finally(settled);
          settled(); return result;
        } catch(error) { settled(); throw error; }
      };
    });
  server.addHook('onResponse',(request:FastifyRequest,reply:FastifyReply,done:HookHandlerDoneFunction)=>{
    if(reply.statusCode<300&&((request.method==='PUT'&&request.url==='/api/files/settings')
      ||request.method==='POST'&&(['/api/packaging/tasks','/api/packaging/create-temporary-directories'].includes(request.url)||/^\/api\/packaging\/tasks\/[^/]+\/delete$/u.test(request.url))))packagingMonitor?.refresh();
    done();
  });


    const localAccess = registerLocalAccess(server, {
      token,
      allowedOrigins: options.allowedOrigins ?? [],
    });
    server.post('/api/session', async () => ({ token }));
    server.get('/api/health', async () => ({ status: 'ok' }));
    const fileRepository = new FileRepository(database);
    const workspaceSettings = new WorkspaceSettingsStore(paths.settings);
    const indexedPdfResolver = new IndexedPdfResolver(fileRepository, workspaceSettings);
    const qrRepository = new QrRepository(database);
    const tasks = new TaskRegistry();
    // Private desktop export uses its own registry, outside /api/tasks.
    const webExports = new TaskRegistry({ maxRetained: 5 });
    const activeExports = () => webExports.list().filter(task => ['queued', 'running', 'finalizing'].includes(task.status));
    webExports.register(WEB_EXPORT_KIND, (payload, context) => {
      const { destination, desktopAppVersion } = payload as { destination: string; desktopAppVersion: string };
      return exportWebTrialPackage({ database, workspaceRoot: workspaceSettings.get().workspaceRoot, destination, desktopAppVersion }, context);
    });
    registerDictionaryRoutes(server, new DictionaryService(database));
    registerProductRoutes(server, new ProductService(database), new ProductCleanupService(database,
      () => tasks.list().some((task) => ['queued', 'running', 'finalizing'].includes(task.status))));
    const resolveQrFilePath = (relativePath:string) => {
      const indexed = qrRepository.getIndexedQrFile(relativePath);
      if (!indexed) throw qrFileError('QR_FILE_NOT_FOUND', '未找到已关联的二维码文件');
      if (!indexed.isPresent) throw qrFileError('QR_FILE_MISSING', '二维码文件已缺失，请重新扫描资料库');
      const workspaceRoot = workspaceSettings.get().workspaceRoot;
      if (!workspaceRoot) throw qrFileError('WORKSPACE_NOT_CONFIGURED', '请先设置资料根目录');
      const resolved = resolveWorkspacePath(workspaceRoot, indexed.relativePath, { requireExistingParent: true });
      try {
        const canonical = realpathSync.native(resolved);
        if (!statSync(canonical).isFile()) throw qrFileError('QR_FILE_UNAVAILABLE', '二维码文件当前不可用，请重新扫描资料库');
        return { path: canonical, mimeType: indexed.mimeType };
      } catch (error) {
        if (error instanceof QrFileResolverError) throw error;
        throw qrFileError('QR_FILE_UNAVAILABLE', '二维码文件当前不可用，请重新扫描资料库');
      }
    };
    const qrManual = new QrManualService(database,resolveQrFilePath);
    registerAppearanceRoutes(server, new AppearanceService(database));
    registerQrCodeRoutes(server, new QrService(database), qrManual);
    const drawingQueryService = new DrawingQueryService(database, () => workspaceSettings.get().workspaceRoot);
    registerDrawingRoutes(server, drawingQueryService);
    const scanLogDir = join(paths.baseDir, 'logs');
    const fileService = new FileService(fileRepository, workspaceSettings, undefined,
      () => packagingTasks?.hasOperations() ?? false, entry => {
        mkdirSync(scanLogDir, { recursive: true });
        appendFileSync(join(scanLogDir, 'pdf-scans.jsonl'), JSON.stringify({ pid: process.pid, ...entry }) + '\n');
      }, { stallTimeoutMs: options.scanStallTimeoutMs });
    registerFileRoutes(server, fileService, tasks, indexedPdfResolver);
    const packagingCatalog=new PackagingCatalogService(database,paths.baseDir);
    const aitSelections=new AitSelections();
    const illustrator=new WindowsIllustratorAutomation({operationRoot:join(paths.baseDir,'illustrator-operations')});
    packagingTasks=new PackagingTaskService(database,{workspaceRoot:()=>workspaceSettings.get().workspaceRoot,dataDir:paths.baseDir,catalog:packagingCatalog,automation:illustrator,files:fileService});
    packagingTasks.recover();
    registerPackagingCatalogRoutes(server,packagingCatalog,aitSelections);
    registerPackagingTaskRoutes(server,packagingTasks,illustrator,tasks);
    registerPackagingTemplateInspectionRoutes(server,illustrator,{dataDir:paths.baseDir,selections:aitSelections});
    packagingMonitor=new PackagingMonitor(packagingTasks,fileService);
    registerMaterialBatchRoutes(server, new MaterialBatchService(database, () => workspaceSettings.get().workspaceRoot));
    registerOutboundReferenceRoutes(server, new OutboundReferenceService(database));
    registerOutboundPackageRoutes(server, new OutboundPackageService(database, {
      workspaceRoot: () => workspaceSettings.get().workspaceRoot,
      outputRoot: () => workspaceSettings.getOutboundOutputRoot() ?? paths.exports,
    }), tasks);
    registerPlanningRoutes(server, new PlanningService(database),new PlanningDraftStore(join(paths.baseDir,'planning-drafts.json')));
    registerBomRoutes(server, new BomService(database, () => workspaceSettings.get().workspaceRoot));
    await registerImportRoutes(server, database, () => {}, tasks);
    await registerEmailTemplateImportRoutes(server, database);
    registerTaskRoutes(server, tasks);
    if (options.rendererDir) await server.register(fastifyStatic, { root: options.rendererDir });
    options.onStartupProgress?.('http-listen');
    const address = await server.listen({ host, port: options.port ?? 4317 });
    if (!options.allowedOrigins) localAccess.allowOrigin(address);
    options.onStartupProgress?.('outbound-maintenance');
    let configuredOutputRoot: string | null = null;
    try { configuredOutputRoot = workspaceSettings.getOutboundOutputRoot(); }
    catch (error) { console.error(`[outbound-cleanup] ${error instanceof Error ? error.message : '外发目录设置无效'}`); }
    const activeTaskIds = new Set(tasks.list().filter((task) => ['queued', 'running', 'finalizing'].includes(task.status))
      .map((task) => task.id));
    for (const outputRoot of new Set([paths.exports, configuredOutputRoot].filter((value): value is string => Boolean(value)))) {
      cleanupStaleOutboundArtifacts(outputRoot, { activeTaskIds, nowMs: Date.now(), minimumAgeMs: 60 * 60 * 1_000 });
    }

    options.onStartupProgress?.('health-check');
    try {
      const health=await fetch(address+'/api/health',{signal:AbortSignal.timeout(10_000)});
      if (!health.ok || (await health.json() as {status?:unknown}).status!=='ok') throw new Error('健康响应无效');
    } catch(error) {
      throw new Error('本地服务健康检查未通过',{cause:error});
    }
    // Initial observation must not compete with protected startup validation.
    packagingMonitor.start();

    return {
      prepareDatabaseSwitch: async () => {
        // Private parent/child IPC only. No HTTP route or renderer-supplied token.
        const busy = () => activeExports().length > 0 || activeRequests.size > 0 || tasks.list().some(task => ['queued','running','finalizing'].includes(task.status))
          || Boolean(fileService.scanStatus().active) || Boolean(packagingTasks?.hasOperations()) || Boolean(packagingTasks?.hasUnsettledAutomation());
        if (switchingDatabase || busy()) throw Object.assign(new Error('文件生成、归档、索引或 Illustrator 操作尚未结束，请完成后再切换数据库'),{code:'DATABASE_SWITCH_BUSY'});
        // Close the request gate synchronously before yielding so no new work races the check.
        switchingDatabase = true;
        await packagingMonitor?.close();
      },
      webExportAction: (action, input, desktopAppVersion) => {
        if (action === 'current') return webExports.list()[0] ?? null;
        if (action === 'start' && typeof input === 'string' && typeof desktopAppVersion === 'string') {
          if (activeExports().length) throw new Error('已有 Web 试用数据包正在导出');
          return webExports.create(WEB_EXPORT_KIND, { destination: input, desktopAppVersion });
        }
        if (typeof input !== 'string') throw new Error('导出任务编号无效');
        if (action === 'status') return webExports.get(input);
        if (action === 'cancel') return webExports.cancel(input);
        throw new Error('导出操作无效');
      },
      selectAitTrusted: path => {if(typeof path!=='string')throw new Error('INVALID_AIT_PATH');return aitSelections.selectTrusted(path);},
      qrManualAction: (action, input) => {
        if (!input || typeof input !== 'object') throw new Error('INVALID_QR_MANUAL_INPUT');
        const data = input as Record<string, unknown>;
        switch (action) {
          case 'select': if (typeof data.path !== 'string') throw new Error('INVALID_QR_FILE'); return qrManual.selectTrustedFile(data.path);
          case 'preview': return qrManual.preview(data as unknown as QrManualInput);
          case 'comparison': if(Object.keys(data).length!==1||typeof data.previewId!=='string')throw new Error('INVALID_QR_PREVIEW'); return qrManual.comparisonBytes(data.previewId);
          case 'commit': if (typeof data.previewId !== 'string') throw new Error('INVALID_QR_PREVIEW'); return qrManual.commit(data.previewId, data.exception as {confirmed:boolean;reason:string}|undefined);
          case 'history': return qrManual.history(Number(data.id));
          case 'unlink': return qrManual.unlink(Number(data.id), String(data.revision));
          case 'resolve': if (typeof data.fileId !== 'string') throw new Error('INVALID_QR_FILE'); return qrManual.resolveFile(data.fileId);
          default: throw new Error('INVALID_QR_MANUAL_ACTION');
        }
      },
      url: address,
      token,
      resolvePdfFilePath: (id) => typeof id === 'object' && id !== null && 'kind' in id && id.kind === 'drawing-file'
        ? drawingQueryService.resolveObservedFile(id) : indexedPdfResolver.resolve(id),
      resolveBomAssetPath: (id) => {
        if (!Number.isInteger(id) || Number(id) <= 0) throw qrFileError('INVALID_BOM_ASSET_ID', 'BOM 附件索引无效');
        const indexed = database.prepare('select relative_path as relativePath from bom_assets where id = ?')
          .get(id) as { relativePath: string } | undefined;
        if (!indexed) throw qrFileError('BOM_ASSET_NOT_FOUND', '未找到 BOM 附件');
        const workspaceRoot = workspaceSettings.get().workspaceRoot;
        if (!workspaceRoot) throw qrFileError('WORKSPACE_NOT_CONFIGURED', '请先设置资料根目录');
        const resolved = resolveWorkspacePath(workspaceRoot, indexed.relativePath, { requireExistingParent: true });
        try {
          const canonical = realpathSync.native(resolved);
          if (!statSync(canonical).isFile()) throw qrFileError('BOM_ASSET_UNAVAILABLE', 'BOM 附件当前不可用');
          return canonical;
        } catch (error) {
          if (error instanceof QrFileResolverError) throw error;
          throw qrFileError('BOM_ASSET_UNAVAILABLE', 'BOM 附件当前不可用');
        }
      },
      resolveQrFilePath,
      setOutboundOutputRoot: (path) => workspaceSettings.setOutboundOutputRoot(path),
      resolveOutboundPackagePath: (id, partNumber) => {
        if (!Number.isInteger(id) || Number(id) <= 0) throw new Error('外发压缩包编号无效');
        if (partNumber !== undefined && (!Number.isInteger(partNumber) || Number(partNumber) <= 0)) throw new Error('分包序号无效');
        const frozen=database.prepare('select parts_json as parts from outbound_v2_snapshots where package_id=?').get(id) as {parts:string}|undefined;
        if(frozen){const parts=JSON.parse(frozen.parts) as Array<{partNumber:number;absolutePath:string;contentSha256:string}>;const part=parts.find(part=>part.partNumber===Number(partNumber??1));if(!part||!part.absolutePath?.toLowerCase().endsWith('.zip'))throw new Error('未找到外发分包');try{const canonical=realpathSync.native(part.absolutePath);if(!statSync(canonical).isFile()||createHash('sha256').update(readFileSync(canonical)).digest('hex')!==part.contentSha256)throw new Error();return canonical;}catch{throw new Error('原压缩包不存在或内容已变化，历史记录仍保留');}}
        const row = (partNumber === undefined ? database.prepare("select zip_relative_path as relativePath from outbound_packages where id = ? and status = 'completed'").get(id)
          : database.prepare(`select part.zip_relative_path as relativePath from outbound_package_parts part
            join outbound_packages package on package.id = part.package_id
            where package.id = ? and package.status = 'completed' and part.part_number = ?`).get(id, partNumber)) as { relativePath: string | null } | undefined;
        if (!row?.relativePath) throw new Error('未找到已完成的外发压缩包');
        const outputRoot = workspaceSettings.getOutboundOutputRoot() ?? paths.exports;
        const resolved = resolveWorkspacePath(outputRoot, row.relativePath, { requireExistingParent: true });
        try { const canonical = realpathSync.native(resolved); if (!statSync(canonical).isFile()) throw new Error(); return canonical; }
        catch { throw new Error('压缩包当前不可用'); }
      },
      close: async () => {
        shuttingDown = true;
        const exportsToDrain = activeExports();
        for (const task of exportsToDrain) {
          if (task.status !== 'finalizing') webExports.cancel(task.id);
        }
        const scanDrained = fileService.closeScans();
        server!.server.closeAllConnections();
        const httpClosed=server!.close();
        await packagingMonitor?.close();
        await packagingTasks?.close();
        await scanDrained;
        await httpClosed;
        await Promise.all(exportsToDrain.map(task => webExports.wait(task.id)));
        if (database.open) database.close();
      },
    };
  } catch (error) {
    await packagingMonitor?.close().catch(()=>undefined);
    await packagingTasks?.close().catch(()=>undefined);
    if (server) await server.close().catch(() => undefined);
    if (database.open) database.close();
    throw error;
  }
}

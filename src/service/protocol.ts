import type { ServerOptions } from '../server/start-server.js';
import type { StartupPhase } from './startup-progress.js';

export type LocalServiceConfig = Pick<ServerOptions, 'dataDir' | 'allowedOrigins' | 'rendererDir' | 'port' | 'requireExistingDatabase'>;

export type ParentToServiceMessage =
  | { type: 'start'; config: LocalServiceConfig }
  | { type: 'stop' }
  | { type: 'request'; id: number; method: ServiceRequestMethod; args: unknown[] };

export type ServiceRequestMethod =
  | 'prepareDatabaseSwitch'
  | 'webExportAction'
  | 'qrManualAction'
  | 'selectAitTrusted'
  | 'resolvePdfFilePath'
  | 'resolveBomAssetPath'
  | 'resolveQrFilePath'
  | 'setOutboundOutputRoot'
  | 'resolveOutboundPackagePath';

export type ServiceToParentMessage =
  | { type: 'startup-progress'; phase: StartupPhase }
  | { type: 'ready'; url: string; token: string }
  | { type: 'startup-error'; code?: string; message: string }
  | { type: 'stopped' }
  | { type: 'response'; id: number; ok: true; value: unknown }
  | { type: 'response'; id: number; ok: false; error: { code?: string; message: string } };


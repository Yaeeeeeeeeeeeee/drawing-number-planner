export const WEB_EXPORT_KIND = 'web-trial-export';
export const WEB_EXPORT_ROOT = 'DrawingPlanner-Desktop-Export';
export const WEB_SCHEMA_MAX = 30;

export interface WebExportResult {
  path: string;
  sha256: string;
  fileCount: number;
  missingCount: number;
  schemaVersion: number;
  tableCount: number;
  webCompatible: boolean;
  complete: boolean;
}
export function webExportName(now = new Date()): string {
  return `${WEB_EXPORT_ROOT}-${now.toISOString().slice(0, 19).replace(/[:-]/g, '').replace('T', '-')}.zip`;
}

const { contextBridge, ipcRenderer, webUtils } = require('electron') as typeof import('electron');

contextBridge.exposeInMainWorld('plannerDesktop', {
  openPdfInDefaultApp(pdfFileId: unknown) { return ipcRenderer.invoke('planner:open-pdf', pdfFileId); },
  showFileInFolder(pdfFileId: unknown) {
    const observed = typeof pdfFileId === 'object' && pdfFileId !== null
      ? pdfFileId as Record<string, unknown> : null;
    const validObserved = observed?.kind === 'drawing-file'
      && ['planned', 'historical'].includes(String(observed.origin))
      && Number.isInteger(observed.recordId) && Number(observed.recordId) > 0
      && typeof observed.relativePath === 'string' && Boolean(observed.relativePath);
    if ((!Number.isInteger(pdfFileId) || Number(pdfFileId) <= 0) && !validObserved) {
      return Promise.resolve({ ok: false, error: { code: 'INVALID_PDF_FILE_ID', message: 'PDF 文件索引无效' } });
    }
    return ipcRenderer.invoke('planner:show-file-in-folder', pdfFileId);
  },
  exportBomPdf(id: unknown, revision: unknown) { return ipcRenderer.invoke('planner:bom-export', id, revision); },
  showBomAssetInFolder(assetId: unknown) {
    if (!Number.isInteger(assetId) || Number(assetId) <= 0) {
      return Promise.resolve({ ok: false, error: { code: 'INVALID_BOM_ASSET_ID', message: 'BOM 附件索引无效' } });
    }
    return ipcRenderer.invoke('planner:show-bom-asset-in-folder', assetId);
  },
  qrFileAction(relativePath: unknown, action: unknown) {
    if (typeof relativePath !== 'string' || !['open', 'show', 'preview'].includes(String(action))) {
      return Promise.resolve({ ok: false, error: { code: 'INVALID_QR_FILE_ACTION', message: '二维码文件操作无效' } });
    }
    return ipcRenderer.invoke('planner:qr-file-action', relativePath, action);
  },
  selectAitFile() { return ipcRenderer.invoke('planner:select-ait'); },
  registerDroppedAit(file: File) {
    const path = webUtils.getPathForFile(file);
    if (!path) return Promise.reject(new Error('请选择本机 AIT 原始文件'));
    return ipcRenderer.invoke('planner:drop-ait', path);
  },
  qrManualSelectFile() { return ipcRenderer.invoke('planner:qr-manual-select'); },
  registerDroppedQrPdf(file: File) {
    const path = webUtils.getPathForFile(file);
    if (!path) return Promise.reject(new Error('请拖入本地PDF文件'));
    return ipcRenderer.invoke('planner:qr-manual-drop', path);
  },
  qrManualAction(action: unknown, input: unknown) {
    if (!['preview','comparison','commit','history','unlink','open','show'].includes(String(action))) return Promise.reject(new Error('INVALID_QR_MANUAL_ACTION'));
    return ipcRenderer.invoke('planner:qr-manual-action', action, input);
  },
  chooseOutboundDirectory() { return ipcRenderer.invoke('planner:choose-outbound-directory'); },
  showOutboundPackageInFolder(packageId: unknown, partNumber?: unknown) {
    if (!Number.isInteger(packageId) || Number(packageId) <= 0) return Promise.resolve({ ok: false, error: { code: 'INVALID_PACKAGE_ID', message: '外发压缩包编号无效' } });
    return ipcRenderer.invoke('planner:show-outbound-package-in-folder', packageId, partNumber);
  },
  webExport(action: unknown, id?: unknown) {
    return ipcRenderer.invoke('planner:web-export', action, id);
  },
  getRecoveryStatus() { return ipcRenderer.invoke('planner:recovery-status'); },
  terminateTask() { return ipcRenderer.invoke('planner:recovery-terminate-task'); },
  reloadRenderer() { return ipcRenderer.invoke('planner:recovery-reload-renderer'); },
  restartService() { return ipcRenderer.invoke('planner:recovery-restart-service'); },
  reselectDatabase() { return ipcRenderer.invoke('planner:recovery-reselect-database'); },
  relaunchApp() { return ipcRenderer.invoke('planner:recovery-relaunch-app'); },
  onServiceRestarted(callback: unknown) {
    if (typeof callback !== 'function') return () => undefined;
    const listener = () => callback();
    ipcRenderer.on('planner:service-restarted', listener);
    return () => ipcRenderer.removeListener('planner:service-restarted', listener);
  },
});

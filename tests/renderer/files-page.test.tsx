import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../src/renderer/data/client';
import { FilesPage } from '../../src/renderer/pages/FilesPage';

const file = { id: 1, relativePath: 'SAMKYO\\冰柜\\ZC100\\02.0404.010.0401001-LOGO.pdf',
  fileName: '02.0404.010.0401001-LOGO.pdf', drawingId: 10, fullCode: '02.0404.010.0401001',
  displayName: 'SAMKYO-ZC100白色-LOGO', productId: 9, sku: 'SKDZC100JP', model: 'ZC100', productCategory: '冰柜', brandName: 'SAMKYO', projectItemName: 'LOGO', colorName: '白色',
  matchStatus: 'matched' as const, detectedCodes: ['02.0404.010.0401001'], conversionType: 'source' as const,
  sizeBytes: 1024, modifiedAt: '2026-08-25T00:00:00Z', scannedAt: '2026-08-25T01:00:00Z', isPresent: true };
const outlined = { ...file, id: 2, relativePath: 'SAMKYO\\冰柜\\ZC100\\02.0404.010.0401001-LOGO（转曲）.pdf',
  fileName: '02.0404.010.0401001-LOGO（转曲）.pdf', conversionType: 'outlined' as const, sizeBytes: 2048 };
const unmatched = { ...file, id: 3, relativePath: 'unknown.pdf', fileName: 'unknown.pdf', drawingId: null, fullCode: null,
  displayName: null, productId: null, sku: null, model: null, productCategory: null, brandName: null, projectItemName: null, colorName: null, matchStatus: 'unmatched' as const,
  detectedCodes: [], conversionType: 'source' as const };
const pending = { ...unmatched, id: 4, relativePath: '02.0404.010.0401000-invalid.pdf',
  fileName: '02.0404.010.0401000-invalid.pdf', matchStatus: 'pending' as const,
  detectedCodes: ['02.0404.010.0401000'], classificationWarning: 'invalid-format' };
const conversionConflict = { ...file, id: 5, classificationWarning: 'conversion-conflict' };
const missing = { ...unmatched, id: 6, relativePath: 'stale.pdf', fileName: 'stale.pdf', isPresent: false };

function apiFixture(configured = false) {
  return {
    getWorkspaceSettings: vi.fn().mockResolvedValue(configured
      ? { workspaceRoot: 'X:\\Library', configured: true, available: true }
      : { workspaceRoot: null, configured: false, available: false }),
    updateWorkspaceSettings: vi.fn().mockResolvedValue({ workspaceRoot: 'X:\\Library', configured: true, available: true }),
    scanPdfFiles: vi.fn().mockResolvedValue({ total: 4, matched: 2, pending: 1, historicalRegistered: 1,
      unmatched: 1, conflict: 0, source: 3, outlined: 1, missing: 0, scanId: 11, currentTotal: 4,
      comparison: { added: 1, missing: 1, moved: 1, changed: 1, unchanged: 0 }, scannedAt: '2026-08-25T01:00:00Z' }),
    getLatestFileScan: vi.fn().mockResolvedValue(null),
    getFileScanChanges: vi.fn().mockResolvedValue({ scan: { id: 11, currentTotal: 4, completedAt: '2026-08-25T01:00:00Z', added: 1, missing: 1, moved: 1, changed: 1, unchanged: 0 },
      changes: { added: [{ id: 1, type: 'added', indexKind: 'qr', relativePath: 'new.png', previousRelativePath: null, fileName: 'new.png', fullCode: null }],
        missing: [{ id: 2, type: 'missing', indexKind: 'pdf', relativePath: 'gone.pdf', previousRelativePath: null, fileName: 'gone.pdf', fullCode: null }],
        changed: [{ id: 3, type: 'changed', indexKind: 'pdf', relativePath: 'edited.pdf', previousRelativePath: null, fileName: 'edited.pdf', fullCode: null }] } }),
    cleanupPdfFiles: vi.fn().mockResolvedValue({ cleaned: 1 }),
    getFileIndexClearPreview: vi.fn().mockResolvedValue({ workspaceRoot: 'X:\\Library',
      counts: { pdfFiles: 4, qrCodeFiles: 2, materialBatches: 1, scanChanges: 4, scanRuns: 2 } }),
    clearFileIndex: vi.fn().mockResolvedValue({ pdfFiles: 4, qrCodeFiles: 2, materialBatches: 1, scanChanges: 4, scanRuns: 2 }),
    searchPdfFiles: vi.fn().mockResolvedValue({ items: [file, outlined, unmatched, pending], total: 4, page: 1, pageSize: 100 }),
    listProducts: vi.fn().mockResolvedValue([{ id: 9, sku: 'SKDZC100JP', model: 'ZC100', productCategory: '冰柜', status: 'active' }]),
    listMaterialBatches: vi.fn().mockResolvedValue([{ id: 2, sku: 'SKDZC100JP', model: 'ZC100', productId: 9, name: '06.20260309' }]),
  };
}

describe('FilesPage', () => {
  it('selects individual files directly and preserves selection when a filter changes', async () => {
    const api=apiFixture(true);
    const historical={...file,id:20,fileName:'old-version.pdf',relativePath:'old-version.pdf',isPresent:false};
    api.searchPdfFiles.mockResolvedValue({items:[file,historical],total:2,page:1,pageSize:100});
    Object.assign(api,{previewPdfManagement:vi.fn()});
    render(<FilesPage api={api as never}/>);
    expect(await screen.findByRole('checkbox',{name:'选择 old-version.pdf'})).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox',{name:`选择 ${file.fileName}`}));
    expect(screen.getByText('已选 1 条')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'筛选'}));
    api.searchPdfFiles.mockResolvedValue({items:[historical],total:1,page:1,pageSize:100});
    fireEvent.change(screen.getByRole('combobox',{name:'匹配状态'}),{target:{value:'pending'}});
    await waitFor(()=>expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({matchStatus:'pending'})));
    expect(screen.getByText('已选 1 条')).toBeVisible();
    await waitFor(()=>expect(screen.queryByRole('checkbox',{name:`选择 ${file.fileName}`})).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button',{name:'切换到已选文件'}));
    expect(within(screen.getByRole('complementary',{name:'已选文件'})).getByText(file.fileName.replace(/\.pdf$/i,''))).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'关闭'}));
    fireEvent.click(screen.getByRole('button',{name:'筛选'}));
    expect(screen.getByRole('combobox',{name:'匹配状态'})).toHaveValue('pending');
  });

  it('left-aligns filename, batch and matched-code headers and body cells without changing row identities', async () => {
    const view = render(<FilesPage api={apiFixture(true) as never} />);
    await screen.findByText('02.0404.010.0401001-LOGO',{selector:'.file-primary'});
    for (const key of ['name','batch','batchStatus','matchStatus','conversion','drawing']) {
      expect(view.container.querySelector(`th[data-column-key="${key}"]`)).toHaveStyle({textAlign:['name','drawing'].includes(key)?'left':'center'});
      const cells=view.container.querySelectorAll(`tbody td[data-column-key="${key}"]`);
      expect(cells.length).toBeGreaterThan(0);
      for(const cell of cells) expect(cell).toHaveStyle({textAlign:['name','drawing'].includes(key)?'left':'center'});
    }
    expect(screen.getByRole('checkbox',{name:'选择 02.0404.010.0401001-LOGO.pdf'})).toBeVisible();
  });

  beforeEach(() => { Object.defineProperty(window, 'innerWidth', {configurable:true,value:1600}); });
  it('keeps manual file filters when all files clears only navigation scope', async () => {
    const api = apiFixture(true); render(<FilesPage api={api as never} />);
    await screen.findByRole('button', { name: '全部文件' });
    fireEvent.click(screen.getByRole('button',{name:'筛选'}));
    fireEvent.change(screen.getByLabelText('文件关键词'), { target: { value: 'manual' } });
    fireEvent.change(screen.getByRole('combobox',{name:'匹配状态'}), { target: { value: 'pending' } });

    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({keyword:'manual',matchStatus:'pending'})));
    fireEvent.click(screen.getByRole('button', { name: '待关联产品' }));
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({ keyword: 'manual', matchStatus: 'pending', unassociatedProduct: 'true' })));
    fireEvent.click(screen.getByRole('button', { name: '全部文件' }));
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenCalledWith({ keyword: 'manual', keywordIn: 'file-name-or-code', matchStatus: 'pending', conversionType: '', presence: 'all', managementState:'included', page: 1, pageSize: 100 }));
    expect(screen.getAllByLabelText('文件关键词')).toHaveLength(1);
    expect(screen.getByLabelText('文件关键词')).toHaveAttribute('placeholder', '搜索文件名 / 图号');
    expect(screen.queryByRole('button', { name: '待确认文件' })).not.toBeInTheDocument();
    expect(screen.queryByText('回收站')).not.toBeInTheDocument();
  });

  it('searches and clears within the selected model without filtering the catalog counts', async () => {
    const api = {
      ...apiFixture(true),
      getPdfFileNavigation: vi.fn((_filters: Record<string, unknown>) => Promise.resolve({total:4, unassociatedProducts:2, categories:[], products:[], batches:[]})),
    };
    render(<FilesPage api={api as never} />);
    await screen.findByRole('columnheader', {name:'产品'});
    fireEvent.click(await screen.findByRole('button', { name: '产品 SKDZC100JP · ZC100' }));
    const search = screen.getByRole('searchbox', {name:'文件关键词'});
    expect(screen.queryByRole('columnheader', {name:'产品'})).not.toBeInTheDocument();
    fireEvent.change(search, {target:{value:'LOGO'}});
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({
      productId:9, keyword:'LOGO', keywordIn:'file-name-or-code',
    })));
    expect(api.getPdfFileNavigation.mock.calls.every(([filters]) => !filters.keyword)).toBe(true);
    fireEvent.click(screen.getByRole('button', {name:'清除搜索'}));
    expect(search).toHaveValue('');
    await screen.findByText('当前列表：4 条索引');
    const refresh = screen.getByRole('button', {name:'刷新列表'});
    await waitFor(() => expect(refresh).toBeEnabled());
    api.searchPdfFiles.mockClear();
    fireEvent.click(refresh);
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenCalledWith(expect.objectContaining({productId:9, keyword:''})));
    expect(api.scanPdfFiles).not.toHaveBeenCalled();
  });

  it('finishes workspace metadata loading when navigation changes before the first query resolves', async () => {
    const api = apiFixture(true);
    let release!: (value: {workspaceRoot:string;configured:boolean;available:boolean}) => void;
    api.getWorkspaceSettings.mockImplementationOnce(() => new Promise(resolve => {release=resolve;}));
    render(<FilesPage api={api as never} />);
    fireEvent.click(screen.getByRole('button',{name:'待关联产品'}));
    await screen.findAllByText('冰柜 · ZC100',{selector:'.file-product strong'});
    release({workspaceRoot:'X:\\Library',configured:true,available:true});
    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    expect(await screen.findByDisplayValue('X:\\Library')).toBeVisible();
    expect(await screen.findByRole('button',{name:'产品 SKDZC100JP · ZC100'})).toBeVisible();
  });

  it('opens the exact product and batch supplied by drawing navigation without scanning or mutation', async () => {
    const api = apiFixture(true);
    render(<FilesPage api={api as never} initialTarget={{productId:9,materialBatchId:2,fullCode:file.fullCode}} />);
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenCalledWith(expect.objectContaining({keyword:file.fullCode,productId:9,materialBatchId:2,presence:'all'})));
    expect(api.scanPdfFiles).not.toHaveBeenCalled();
    expect(api.cleanupPdfFiles).not.toHaveBeenCalled();
    expect(api.updateWorkspaceSettings).not.toHaveBeenCalled();
  });

  it('keeps a file-location failure visible without a file detail panel', async () => {
    delete window.plannerDesktop;
    render(<FilesPage api={apiFixture(true) as never} />);
    fireEvent.click(await screen.findByRole('button', { name: `打开 ${file.fileName} 的位置` }));
    expect(await screen.findByRole('alert')).toHaveTextContent('请在 Windows 桌面版打开文件位置');
    expect(screen.queryByRole('complementary',{name:'文件详情'})).not.toBeInTheDocument();
  });
  it('copies the row path directly and keeps preview disabled for a missing file', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText}});
    try {
      const api = apiFixture(true);
      api.searchPdfFiles.mockResolvedValue({items:[file, missing], total:2, page:1, pageSize:100});
      render(<FilesPage api={api as never}/>);
      expect(await screen.findByRole('button', {name:`预览 ${file.fileName}`})).toBeEnabled();
      expect(screen.getByRole('button', {name:`预览 ${missing.fileName}`})).toBeDisabled();
      fireEvent.click(screen.getByRole('button', {name:`复制 ${file.fileName} 的完整相对路径`}));
      await screen.findByText('已复制');
      expect(writeText).toHaveBeenCalledWith(file.relativePath);
      fireEvent.click(screen.getByRole('button',{name:'关闭成功提示'}));
      expect(screen.queryByText('已复制')).toBeNull();
      vi.useFakeTimers();
      try {
        const copy=screen.getByRole('button',{name:`复制 ${file.fileName} 的完整相对路径`});
        await act(async()=>{ fireEvent.click(copy); });
        act(()=>vi.advanceTimersByTime(4000));
        await act(async()=>{ fireEvent.click(copy); });
        act(()=>vi.advanceTimersByTime(4999));
        expect(screen.getAllByText('已复制')).toHaveLength(1);
        act(()=>vi.advanceTimersByTime(1));
        expect(screen.queryByText('已复制')).toBeNull();
      } finally { vi.useRealTimers(); }

      expect(screen.queryByText('文件详情：')).not.toBeInTheDocument();
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('navigates with real product IDs and expands indexed paths separately from cleanup selection', async () => {
    const api = apiFixture(true);
    render(<FilesPage api={api as never} />);
    fireEvent.click(await screen.findByRole('button', { name: '产品 SKDZC100JP · ZC100' }));
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({ productId: 9, page: 1 })));
    fireEvent.click(screen.getByRole('button',{name:`查看 ${file.fileName} 的完整相对路径`}));
    expect(screen.getByText(file.relativePath)).toBeVisible();
    expect(screen.queryByRole('button',{name:/文件详情/})).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: `选择 ${file.fileName}` })).not.toBeChecked();
    expect(api.scanPdfFiles).not.toHaveBeenCalled();
    expect(api.cleanupPdfFiles).not.toHaveBeenCalled();
  });
  it('keeps legal cross-batch instances visible and explains that they are not scan duplicates', async () => {
    const first = { ...file, id: 71, relativePath: 'T40\\00.首批大货\\same.pdf',
      materialBatchId: 1, materialBatchName: '00.首批大货', materialBatchStatus: 'recognized' };
    const current = { ...file, id: 72, relativePath: 'T40\\06.20260309\\same.pdf',
      materialBatchId: 2, materialBatchName: '06.20260309', materialBatchStatus: 'recognized' };
    const api = apiFixture(true);
    api.searchPdfFiles.mockResolvedValue({ items: [first, current], total: 2, page: 1, pageSize: 100 });

    render(<FilesPage api={api as never} />);


    expect(await screen.findAllByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' })).toHaveLength(2);
    expect(screen.getByText('首批大货', { selector: '.files-batch-code' })).toBeVisible();
    expect(screen.getByText('20260309', { selector: '.files-batch-code' })).toBeVisible();
    expect(screen.queryByText(/同一图号出现在不同资料批次属于正常历史快照/)).not.toBeInTheDocument();
    expect(screen.queryByText('扫描重复')).not.toBeInTheDocument();
  });

  it('shows canonical product identity, uses product IDs to filter, and labels unlinked files', async () => {
    const api = apiFixture(true);
    render(<FilesPage api={api as never} />);

    expect(await screen.findAllByText('冰柜 · ZC100', { selector: '.file-product strong' })).toHaveLength(2);
    expect(screen.getAllByText('SKU：SKDZC100JP', { selector: '.file-product small' })).toHaveLength(2);
    expect(screen.getAllByText('待关联').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '产品 SKDZC100JP · ZC100' }));
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({ productId: 9 })));
  });
  it('opens a present file by PDF index ID and disables missing file locations', async () => {
    const showFileInFolder = vi.fn().mockResolvedValue({ ok: true }); window.plannerDesktop = { showFileInFolder };
    const api = apiFixture(true); api.searchPdfFiles.mockResolvedValue({ items: [file, missing], total: 2, page: 1, pageSize: 100 });
    render(<FilesPage api={api as never} />); await screen.findByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });

    fireEvent.click(screen.getByRole('button', { name: `打开 ${file.fileName} 的位置` }));
    await waitFor(() => expect(showFileInFolder).toHaveBeenCalledWith(file.id));
    expect(screen.getByRole('button', { name: `打开 ${missing.fileName} 的位置` })).toBeDisabled();
    expect(screen.getByText('缺失',{selector:'.presence-label'})).toBeVisible();
  });

  it('shows the desktop-only browser message without calling the API', async () => {
    delete window.plannerDesktop; const api = apiFixture(true);
    render(<FilesPage api={api as never} />); await screen.findByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });

    fireEvent.click(screen.getByRole('button', { name: `打开 ${file.fileName} 的位置` }));

    expect(await screen.findByText('请在 Windows 桌面版打开文件位置')).toBeVisible();
    expect(api.searchPdfFiles).toHaveBeenCalledTimes(1);
  });

  it('shows an unconfigured workspace and enables scanning only after a valid root is saved', async () => {
    const api = apiFixture(); render(<FilesPage api={api as never} />);
    expect(await screen.findByText('尚未设置资料根目录')).toBeVisible();
    expect(screen.getByRole('button', { name: '扫描资料库' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('资料根目录'), { target: { value: 'X:\\Library' } });
    fireEvent.click(screen.getByRole('button', { name: '保存根目录' }));

    expect(await screen.findByText('资料根目录已保存')).toBeVisible();
    expect(screen.getByRole('button', { name: '扫描资料库' })).toBeEnabled();
  });

  it('retains the typed path and does not suggest success when saving fails', async () => {
    const api = apiFixture(); api.updateWorkspaceSettings.mockRejectedValueOnce(new ApiError('WORKSPACE_INVALID', '目录不存在'));
    render(<FilesPage api={api as never} />); await screen.findByText('尚未设置资料根目录');
    fireEvent.change(screen.getByLabelText('资料根目录'), { target: { value: 'X:\\Missing' } });
    fireEvent.click(screen.getByRole('button', { name: '保存根目录' }));

    expect(await screen.findByText('目录不存在')).toBeVisible();
    expect(screen.getByLabelText('资料根目录')).toHaveValue('X:\\Missing');
    expect(screen.queryByText('资料根目录已保存')).not.toBeInTheDocument();
  });

  it('scans the configured root and renders operational statistics plus source and outlined files', async () => {
    let release!: (value: Awaited<ReturnType<ReturnType<typeof apiFixture>['scanPdfFiles']>>) => void;
    const api = apiFixture(true); api.scanPdfFiles.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    render(<FilesPage api={api as never} />); await screen.findByDisplayValue('X:\\Library');
    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    fireEvent.click(screen.getByRole('button', { name: '扫描资料库' }));
    expect(screen.getByRole('button', { name: '扫描中…' })).toBeDisabled();
    release({ total: 4, matched: 2, pending: 1, historicalRegistered: 1, unmatched: 1, conflict: 0,
      source: 3, outlined: 1, missing: 0, scanId: 11, currentTotal: 4,
      comparison: { added: 1, missing: 1, moved: 0, changed: 0, unchanged: 2 }, scannedAt: '2026-08-25T01:00:00Z' });

    expect(await screen.findByText('4 个本次扫描 PDF 索引')).toBeVisible();
    expect(screen.getByText('2 已匹配')).toBeVisible();
    expect(screen.getByText('1 未匹配')).toBeVisible();
    expect(screen.getByText('1 待确认')).toBeVisible();
    expect(screen.getByText('1 个历史图号已登记')).toBeVisible();
    expect(screen.getByText('1 转曲后')).toBeVisible();
    expect(screen.getByText(file.fileName.replace(/\.pdf$/i, ''))).toBeVisible();
    expect(screen.getByText(outlined.fileName.replace(/\.pdf$/i, ''))).toBeVisible();
    expect(screen.getAllByText('转曲前', { selector: '.pdf-tag' })).toHaveLength(3);
    expect(screen.getByText('转曲后', { selector: '.pdf-tag' })).toBeVisible();
  });

  it('refreshes the latest selected scope when a scan finishes after navigation changes', async () => {
    const api = apiFixture(true);
    const summary = await api.scanPdfFiles();
    let finishScan!: (value: typeof summary) => void;
    api.scanPdfFiles.mockImplementationOnce(() => new Promise(resolve => { finishScan = resolve; }));
    api.searchPdfFiles.mockImplementation(async (filters: Record<string, unknown>) => ({items: filters.unassociatedProduct ? [unmatched] : [file], total:1,page:1,pageSize:50}));
    render(<FilesPage api={api as never} initialTarget={{productId:9,fullCode:''}} />);
    await screen.findByDisplayValue('X:\\Library');
    fireEvent.click(screen.getByRole('button',{name:'扫描资料库'}));
    fireEvent.click(screen.getByRole('button',{name:'待关联产品'}));
    await screen.findByText('unknown',{selector:'.file-primary'});
    finishScan(summary);
    await waitFor(() => expect(screen.getByRole('button',{name:'扫描资料库'})).toBeEnabled());
    expect(screen.getByRole('button',{name:'待关联产品'})).toHaveAttribute('aria-current','page');
    expect(screen.getByText('unknown',{selector:'.file-primary'})).toBeVisible();
    expect(screen.queryByText(file.fileName.replace(/\.pdf$/i,''),{selector:'.file-primary'})).not.toBeInTheDocument();
  });

  it('separates current library state from this scan changes and expands grouped details in place', async () => {
    const api = apiFixture(true); render(<FilesPage api={api as never} />);
    await screen.findByDisplayValue('X:\\Library');
    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    fireEvent.click(screen.getByRole('button', { name: '扫描资料库' }));

    expect(await screen.findByText('当前索引统计')).toBeVisible();
    expect(screen.getByText('本次扫描变化（PDF）')).toBeVisible();
    expect(screen.getByText('1 新增')).toBeVisible();
    expect(screen.getByText('1 确认缺失')).toBeVisible();
    expect(screen.getByText('1 路径变化')).toBeVisible();
    expect(screen.getByText('1 内容变化')).toBeVisible();
    const viewChanges = screen.getByRole('button', { name: '查看本次变化' });
    expect(viewChanges).toHaveAttribute('aria-expanded', 'false');
    expect(viewChanges).toHaveAttribute('aria-controls', 'scan-change-details');
    fireEvent.click(viewChanges);

    expect(await screen.findByText('新增')).toBeVisible();
    expect(screen.getByText('删除/缺失')).toBeVisible();
    expect(screen.getByText('变化')).toBeVisible();
    expect(screen.getByText('二维码 · new.png', { selector: '.scan-change-group span' })).toBeVisible();
    expect(screen.getByText('PDF · gone', { selector: '.scan-change-group span' })).toBeVisible();
    expect(screen.getByText('PDF · edited', { selector: '.scan-change-group span' })).toBeVisible();
    expect(api.getFileScanChanges).toHaveBeenCalledWith(11);
    const collapseChanges = screen.getByRole('button', { name: '收起本次变化' });
    expect(collapseChanges).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(collapseChanges);
    expect(screen.queryByLabelText('本次扫描变化详情')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看本次变化' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('refreshes material-batch filter options after a successful scan', async () => {
    const api = apiFixture(true);
    api.listMaterialBatches.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: 12, sku: 'SKDWT040JP', model: 'T40', productId: 9, name: '06.20260309' },
    ]);
    render(<FilesPage api={api as never} />);
    await screen.findByDisplayValue('X:\\Library');

    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    fireEvent.click(screen.getByRole('button', { name: '扫描资料库' }));

    fireEvent.click(screen.getByRole('button',{name:'展开产品 SKDZC100JP · ZC100'}));
    expect(await screen.findByRole('button', { name: '批次 20260309' })).toBeVisible();
    expect(api.listMaterialBatches).toHaveBeenCalledTimes(2);
  });

  it('shows pending candidates and their reason without presenting them as occupied', async () => {
    const api = apiFixture(true); render(<FilesPage api={api as never} />);

    expect(await screen.findByText(pending.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' })).toBeVisible();
    expect(screen.getByText('待确认', { selector: '.pdf-tag.pending' })).toBeVisible();
    expect(screen.getByText('02.0404.010.0401000', { selector: '.code-cell' })).toBeVisible();
    expect(screen.getByText('invalid-format', { selector: '.files-match-reason' })).toBeVisible();
    expect(screen.queryByText('历史已占号')).not.toBeInTheDocument();
  });

  it('shows directory and filename conversion conflicts for reliably matched files', async () => {
    const api = apiFixture(true);
    api.searchPdfFiles.mockResolvedValueOnce({ items: [conversionConflict], total: 1, page: 1, pageSize: 100 });
    render(<FilesPage api={api as never} />);

    expect(await screen.findByText('目录与文件名的转曲标记冲突')).toBeVisible();
    expect(screen.getByText(conversionConflict.fullCode)).toBeVisible();
  });

  it('submits combined filters and shows unmatched or missing states without stale requests winning', async () => {
    const api = apiFixture(true); render(<FilesPage api={api as never} />);
    await screen.findByText(unmatched.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });
    fireEvent.click(screen.getByRole('button',{name:'筛选'}));
    fireEvent.change(screen.getByLabelText('文件关键词'), { target: { value: 'unknown' } });
    fireEvent.change(screen.getByRole('combobox',{name:'匹配状态'}), { target: { value: 'unmatched' } });
    fireEvent.change(screen.getByLabelText('存在状态'), { target: { value: 'missing' } });


    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenLastCalledWith({ keyword: 'unknown', keywordIn: 'file-name-or-code', matchStatus: 'unmatched',
      conversionType: '', presence: 'missing', managementState:'included', page: 1, pageSize: 100 }));
  });

  it('shows the PDF list without traditional pagination controls',async()=>{
    const api=apiFixture(true);render(<FilesPage api={api as never}/>);
    await screen.findByText(file.fileName.replace(/\.pdf$/i,''),{selector:'.file-primary'});
    expect(screen.queryByRole('navigation',{name:'PDF 分页'})).not.toBeInTheDocument();
    expect(api.searchPdfFiles).toHaveBeenCalledWith(expect.objectContaining({page:1,pageSize:100}));
  });

  it('confirms a single missing-index cleanup and refreshes the displayed count', async () => {
    const api = apiFixture(true);
    api.searchPdfFiles.mockResolvedValue({ items: [missing], total: 1, page: 1, pageSize: 100 });
    render(<FilesPage api={api as never} />);
    await screen.findByText(missing.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });

    fireEvent.click(screen.getByRole('checkbox',{name:`选择 ${missing.fileName}`}));
    fireEvent.click(screen.getByRole('button',{name:'移除文件记录'}));
    expect(await screen.findByText('此操作只清理数据库索引记录，不会删除磁盘文件，也不会释放历史图号。')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '确认清理索引记录' }));

    await waitFor(() => expect(api.cleanupPdfFiles).toHaveBeenCalledWith([missing.id]));
    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenCalledTimes(2));
    expect(screen.getByText('当前列表：1 条索引')).toBeVisible();
  });

  it('selects only missing rows on the current page for a confirmed batch cleanup', async () => {
    const api = apiFixture(true);
    api.searchPdfFiles.mockResolvedValue({ items: [file, missing], total: 2, page: 1, pageSize: 100 });
    render(<FilesPage api={api as never} />);
    await screen.findByText(missing.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });

    expect(screen.getByRole('checkbox', { name: `选择 ${file.fileName}` })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '全选已加载缺失记录' }));
    expect(screen.getByRole('checkbox', { name: `选择 ${missing.fileName}` })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '移除文件记录' }));
    fireEvent.click(await screen.findByRole('button', { name: '确认清理索引记录' }));

    await waitFor(() => expect(api.cleanupPdfFiles).toHaveBeenCalledWith([missing.id]));
    await waitFor(() => expect(screen.getByRole('button', {name:'移除文件记录'})).toBeDisabled());
  });

  it('uses a configured-root two-step phrase confirmation before clearing the library index', async () => {
    const api = apiFixture(true);
    render(<FilesPage api={api as never} />);
    await screen.findByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });

    fireEvent.click(screen.getByRole('button', { name: '清空资料库索引' }));
    expect(await screen.findByText('资料根目录：X:\\Library')).toBeVisible();
    expect(screen.getByText('不会删除 X:\\Library 中的任何实际文件。')).toBeVisible();
    expect(screen.getByText('PDF 索引：4')).toBeVisible();
    expect(screen.getByText('二维码索引：2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '继续' }));

    const confirmation = screen.getByLabelText('确认短语');
    fireEvent.change(confirmation, { target: { value: '清空资料库' } });
    expect(screen.getByRole('button', { name: '确认清空资料库索引' })).toBeDisabled();
    fireEvent.change(confirmation, { target: { value: '清空资料库索引' } });
    fireEvent.click(screen.getByRole('button', { name: '确认清空资料库索引' }));

    await waitFor(() => expect(api.clearFileIndex).toHaveBeenCalledWith('清空资料库索引'));
    expect(await screen.findByText('已清空 4 条 PDF 索引、2 条二维码索引、1 个资料批次、4 条扫描变化和 2 次扫描记录')).toBeVisible();
  });

  it('clears a selected deleted batch filter so the next scan shows rebuilt batches and files', async () => {
    const rebuilt = { ...file, id: 12, fileName: 'rebuilt.pdf', relativePath: 'rebuilt.pdf' };
    const api = apiFixture(true);
    api.searchPdfFiles.mockResolvedValueOnce({ items: [file], total: 1, page: 1, pageSize: 100 })
      .mockResolvedValueOnce({ items: [file], total: 1, page: 1, pageSize: 100 })
      .mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 100 })
      .mockResolvedValueOnce({ items: [rebuilt], total: 1, page: 1, pageSize: 100 });
    api.listMaterialBatches.mockResolvedValueOnce([{ id: 2, productId:9, sku: 'SKDZC100JP', model: 'ZC100', name: '旧批次' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 12, productId:9, sku: 'SKDWT040JP', model: 'T40', name: '重扫批次' }]);
    render(<FilesPage api={api as never} />);
    await screen.findByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });
    fireEvent.click(screen.getByRole('button',{name:'展开产品 SKDZC100JP · ZC100'}));
    fireEvent.click(screen.getByRole('button',{name:'批次 旧批次'}));

    fireEvent.click(screen.getByRole('button', { name: '清空资料库索引' }));
    fireEvent.click(await screen.findByRole('button', { name: '继续' }));
    fireEvent.change(screen.getByLabelText('确认短语'), { target: { value: '清空资料库索引' } });
    fireEvent.click(screen.getByRole('button', { name: '确认清空资料库索引' }));

    await waitFor(() => expect(api.searchPdfFiles).toHaveBeenNthCalledWith(3, expect.not.objectContaining({ materialBatchId: 2 })));
    expect(screen.getByRole('button',{name:'全部文件'})).toHaveAttribute('aria-current','page');
    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    fireEvent.click(screen.getByRole('button', { name: '扫描资料库' }));
    expect(await screen.findByRole('button', { name: '批次 重扫批次' })).toBeVisible();
    expect(screen.getByText('rebuilt', { selector: '.file-primary' })).toBeVisible();
  });

  it('closes a pending missing-index cleanup confirmation after a full index clear', async () => {
    const api = apiFixture(true); api.searchPdfFiles.mockResolvedValue({ items: [missing], total: 1, page: 1, pageSize: 100 });
    render(<FilesPage api={api as never} />);
    await screen.findByText(missing.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });
    fireEvent.click(screen.getByRole('checkbox',{name:`选择 ${missing.fileName}`}));
    fireEvent.click(screen.getByRole('button',{name:'移除文件记录'}));
    expect(await screen.findByRole('dialog', { name: '确认清理 PDF 索引记录' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '清空资料库索引' }));
    fireEvent.click(await screen.findByRole('button', { name: '继续' }));
    fireEvent.change(screen.getByLabelText('确认短语'), { target: { value: '清空资料库索引' } });
    fireEvent.click(screen.getByRole('button', { name: '确认清空资料库索引' }));

    await waitFor(() => expect(api.clearFileIndex).toHaveBeenCalledWith('清空资料库索引'));
    expect(screen.queryByRole('dialog', { name: '确认清理 PDF 索引记录' })).not.toBeInTheDocument();
  });

  it('keeps a completed index clear successful when the post-clear refresh fails', async () => {
    const api = apiFixture(true);
    api.searchPdfFiles.mockResolvedValueOnce({ items: [file], total: 1, page: 1, pageSize: 100 })
      .mockRejectedValueOnce(new Error('列表刷新失败'));
    render(<FilesPage api={api as never} />);
    await screen.findByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' });

    fireEvent.click(screen.getByRole('button', { name: '清空资料库索引' }));
    fireEvent.click(await screen.findByRole('button', { name: '继续' }));
    fireEvent.change(screen.getByLabelText('确认短语'), { target: { value: '清空资料库索引' } });
    fireEvent.click(screen.getByRole('button', { name: '确认清空资料库索引' }));

    expect(await screen.findByText('已清空 4 条 PDF 索引、2 条二维码索引、1 个资料批次、4 条扫描变化和 2 次扫描记录')).toBeVisible();
    expect(await screen.findByText('索引已清空，但列表刷新失败：列表刷新失败')).toBeVisible();
    expect(screen.queryByText('清空资料库索引失败')).not.toBeInTheDocument();
    expect(screen.queryByText(file.fileName.replace(/\.pdf$/i, ''), { selector: '.file-primary' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'SKDZC100JP · ZC100 · 06.20260309' })).not.toBeInTheDocument();
  });
});

it('renders one empty PDF list region without a second empty table',async()=>{
 const api=apiFixture();api.searchPdfFiles.mockResolvedValue({items:[],total:0,page:1,pageSize:100});
 render(<FilesPage api={api as never}/>);await screen.findByRole('heading',{name:'请先设置资料根目录'});
 expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('opens root settings from the empty list and returns to the scoped search after saving', async () => {
  const api = apiFixture();
  api.searchPdfFiles.mockResolvedValue({items: [], total: 0, page: 1, pageSize: 100});
  api.updateWorkspaceSettings.mockRejectedValueOnce(new Error('目录无效'));
  render(<FilesPage api={api as never} initialTarget={{productId: 9, fullCode: 'LOGO'}} />);
  const setup = await screen.findByRole('button', {name: '设置资料根目录'});
  expect(setup.closest('.empty-state')).toBeTruthy();
  fireEvent.click(setup);
  const root = screen.getByLabelText('资料根目录');
  expect(root).toHaveFocus();
  fireEvent.change(root, {target: {value: 'X:\\Library'}});
  fireEvent.click(screen.getByRole('button', {name: '保存根目录'}));
  expect(await screen.findByText('目录无效')).toBeVisible();
  expect(root).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: '保存根目录'}));
  expect(await screen.findByRole('heading', {name: '没有符合条件的 PDF'})).toBeVisible();
  expect(root.closest('details')).not.toHaveAttribute('open');
  expect(screen.getByLabelText('文件关键词')).toHaveFocus();
  expect(screen.getByLabelText('文件关键词')).toHaveValue('LOGO');
  expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({productId: 9, keyword: 'LOGO'}));
  expect(screen.queryByRole('button', {name: '设置资料根目录'})).toBeNull();
});

it('places source-folder membership in the batch column and leaves business batch status empty',async()=>{
 const api=apiFixture(true);
 const source={...file,relativePath:'冰柜\\SKDZU070JP-ZU70SD\\02.未转曲源文件\\铭牌.pdf',fileName:'铭牌.pdf',materialBatchId:null,materialBatchName:null};
 api.searchPdfFiles.mockResolvedValue({items:[source],total:1,page:1,pageSize:100});
 render(<FilesPage api={api as never}/>);
 const checkbox=await screen.findByRole('checkbox',{name:'选择 铭牌.pdf'});const row=checkbox.closest('tr')!;
 expect(row.querySelector('[data-column-key=batch]')).toHaveTextContent('未转曲源文件');
 expect(row.querySelector('[data-column-key=batch]')).not.toHaveTextContent('未归入批次');
 expect(row.querySelector('[data-column-key=batchStatus]')).toHaveTextContent('—');
 expect(within(row).queryByText('当前批次')).toBeNull();expect(within(row).queryByText('历史批次')).toBeNull();
});

it('labels the latest automatic product scan without replacing global navigation counts or file membership',async()=>{
  const api=apiFixture(true);const scope={kind:'products',productDirectories:['SAMKYO/冰柜/ZC100']};
  api.getLatestFileScan.mockResolvedValue({id:12,currentTotal:2,completedAt:'2026-10-30',added:1,missing:0,moved:0,changed:0,unchanged:1,scope});
  Object.assign(api,{getPdfFileNavigation:vi.fn().mockResolvedValue({total:500,unassociatedProducts:0,categories:[],products:[],batches:[]})});
  api.getFileScanChanges.mockResolvedValue({scan:{id:12,currentTotal:2,completedAt:'2026-10-30',added:1,missing:0,moved:0,changed:0,unchanged:1,scope},changes:{added:[],missing:[],changed:[]}});
  render(<FilesPage api={api as never}/>);await screen.findByDisplayValue('X:\\Library');fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
  expect(await screen.findByText('本次扫描范围：产品目录 · SAMKYO/冰柜/ZC100')).toBeVisible();
  expect(screen.getByText('产品范围索引统计')).toBeVisible();expect(screen.getByText('2 个所选产品范围 PDF 索引')).toBeVisible();
  expect(screen.getByText('目录索引 500')).toBeVisible();expect(screen.getByRole('checkbox',{name:`选择 ${file.fileName}`})).toBeVisible();
  expect(api.searchPdfFiles).toHaveBeenCalledWith(expect.not.objectContaining({productId:9}));expect(api.scanPdfFiles).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'查看本次变化'}));const details=await screen.findByRole('region',{name:'本次扫描变化详情'});
  expect(within(details).getByText('变化范围：产品目录 · SAMKYO/冰柜/ZC100')).toBeVisible();expect(api.getFileScanChanges).toHaveBeenCalledWith(12);
});

describe('PDF quick filters and scan scope',()=>{
  beforeEach(()=>Object.defineProperty(window,'innerWidth',{configurable:true,value:1600}));
  it('switches source, outlined, missing and all shortcuts without changing selected product scope',async()=>{
    const api=apiFixture(true);render(<FilesPage api={api as never} initialTarget={{productId:9}}/>);
    fireEvent.click(await screen.findByRole('button',{name:'筛选'}));
    expect(screen.queryByRole('group',{name:'PDF 快捷筛选'})).toBeNull();
    for(const [conversionType,presence] of [['source','all'],['outlined','all'],['','missing'],['','all']]){
      fireEvent.change(screen.getByLabelText('转曲类型'),{target:{value:conversionType}});
      fireEvent.change(screen.getByLabelText('存在状态'),{target:{value:presence}});
      await waitFor(()=>expect(api.searchPdfFiles).toHaveBeenCalledWith(expect.objectContaining({productId:9,conversionType,presence})));
    }
    expect(api.scanPdfFiles).not.toHaveBeenCalled();
  });
  it('sends inclusive local file change dates and manual batch to list/count queries but only product ID to a scan',async()=>{
    const api=apiFixture(true);const scanProduct=vi.fn().mockResolvedValue({...await api.scanPdfFiles(),comparison:{added:1,missing:1,moved:0,changed:0,unchanged:3,scope:{kind:'products',productDirectories:['冰柜/ZC100']}}});api.scanPdfFiles.mockClear();
    const getPdfFileNavigation=vi.fn().mockResolvedValue({total:4,unassociatedProducts:0,categories:[],products:[],batches:[],batchProducts:[{materialBatchId:2,productId:9}]});
    Object.assign(api,{packaging:{scanProduct},getPdfFileNavigation});
    render(<FilesPage api={api as never} initialTarget={{productId:9}}/>);await screen.findByText('目录索引 4');
    fireEvent.click(screen.getByRole('button',{name:'筛选'}));
    fireEvent.change(screen.getByLabelText('产品型号',{selector:'select'}),{target:{value:'9'}});fireEvent.change(screen.getByLabelText('资料批次筛选'),{target:{value:'2'}});
    fireEvent.change(screen.getByLabelText('文件变更日期从'),{target:{value:'2026-11-01'}});fireEvent.change(screen.getByLabelText('文件变更日期至'),{target:{value:'2026-11-02'}});

    const dates={modifiedFrom:new Date(2026,10,1,0,0,0,0).toISOString(),modifiedTo:new Date(2026,10,2,23,59,59,999).toISOString(),materialBatchId:2};
    await waitFor(()=>expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({...dates,productId:9})));
    await waitFor(()=>expect(getPdfFileNavigation).toHaveBeenCalledWith(expect.objectContaining(dates)));
    expect(screen.queryByText('列表筛选不限制扫描；当前型号扫描包含源文件和全部量产批次。')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'扫描当前型号'}));
    await waitFor(()=>expect(scanProduct).toHaveBeenCalledWith(9));expect(scanProduct.mock.calls[0]).toEqual([9]);expect(api.scanPdfFiles).not.toHaveBeenCalled();
    expect(await screen.findByText('当前型号扫描完成')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    expect(screen.getByText('本次扫描范围：产品目录 · 冰柜/ZC100')).toBeVisible();
    expect(screen.getByText('4 个所选产品范围 PDF 索引')).toBeVisible();
    expect(screen.getByText('1 确认缺失')).toBeVisible();expect(screen.getByText('0 扫描失败')).toBeVisible();
  });
  it('keeps retry disabled until the stopped scan releases ownership, then retries the same product', async () => {
    const api = apiFixture(true);
    const activeScan = {
      id: 'execution', taskId: 'task', status: 'running', source: 'product',
      scope: { kind: 'products', productDirectories: ['冰柜/ZC100'] },
      startedAt: '2026-11-19T00:00:00Z', progress: { phase: 'reading', processed: 0, total: 1, message: '读取' },
    };
    let snapshot: unknown = { active: null, recent: null };
    let reject!: (error: Error) => void;
    const scanProduct = vi.fn().mockImplementationOnce(() => {
      snapshot = { active: activeScan, recent: null };
      return new Promise((_, fail) => { reject = fail; });
    }).mockRejectedValue(new Error('fixture only'));
    const cancelLocalTask = vi.fn(async () => {
      snapshot = { active: { ...activeScan, status: 'stopping' }, recent: null };
    });
    Object.assign(api, { packaging: { scanProduct }, getPdfScanStatus: async () => snapshot, cancelLocalTask });
    render(<FilesPage api={api as never} initialTarget={{productId: 9}} />);
    const scan = await screen.findByRole('button', { name: '扫描当前型号' });
    await waitFor(() => expect(scan).toBeEnabled());
    fireEvent.click(scan);
    fireEvent.click(await screen.findByRole('button',{name:'扫描进行中'}));
    fireEvent.click(await screen.findByText('取消扫描', { selector:'button' }));
    await screen.findByText('当前型号扫描：停止中');
    expect(scan).toBeDisabled();
    expect(cancelLocalTask).toHaveBeenCalledWith('task');
    expect(scanProduct).toHaveBeenCalledTimes(1);
    snapshot = { active: null, recent: { ...activeScan, status: 'cancelled' } };
    reject(new ApiError('TASK_CANCELLED', '任务已取消'));
    const retry = await screen.findByRole('button', { name: '按原范围重试' });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    expect(scanProduct.mock.calls).toEqual([[9], [9]]);
    expect(api.scanPdfFiles).not.toHaveBeenCalled();
  });

  it('keeps the last successful summary and reports unknown counts after an incomplete scan',async()=>{
    const api=apiFixture(true);api.scanPdfFiles.mockRejectedValueOnce(new Error('目录不可访问，上次索引未更改'));
    api.getLatestFileScan.mockResolvedValue({id:10,currentTotal:12,completedAt:'2026-10-30',added:2,missing:3,moved:0,changed:1,unchanged:9});
    render(<FilesPage api={api as never}/>);await screen.findByDisplayValue('X:\\Library');
    fireEvent.click(screen.getByRole('button',{name:'扫描资料库'}));
    expect(await screen.findByText(/扫描未完成：目录不可访问/)).toBeVisible();
    expect(screen.getByText('本次扫描未完成；新增、变化、确认缺失和失败文件数尚未确定。')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'详细信息'}));
    expect(screen.getByText('12 个本次扫描 PDF 索引')).toBeVisible();expect(screen.getByText('3 确认缺失')).toBeVisible();
    expect(screen.queryByText('0 确认缺失')).not.toBeInTheDocument();
  });
  it('clears a detailed batch filter after the batch index was explicitly cleared',async()=>{
    const api=apiFixture(true);render(<FilesPage api={api as never}/>);await screen.findByDisplayValue('X:\\Library');
    fireEvent.click(screen.getByRole('button',{name:'筛选'}));fireEvent.change(screen.getByLabelText('产品型号',{selector:'select'}),{target:{value:'9'}});fireEvent.change(screen.getByLabelText('资料批次筛选'),{target:{value:'2'}});
    await waitFor(()=>expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.objectContaining({materialBatchId:2})));
    fireEvent.click(screen.getByRole('button',{name:'清空资料库索引'}));fireEvent.click(await screen.findByRole('button',{name:'继续'}));fireEvent.change(screen.getByLabelText('确认短语'),{target:{value:'清空资料库索引'}});fireEvent.click(screen.getByRole('button',{name:'确认清空资料库索引'}));
    await waitFor(()=>expect(api.searchPdfFiles).toHaveBeenLastCalledWith(expect.not.objectContaining({materialBatchId:2})));
    expect(screen.getByLabelText('资料批次筛选')).toHaveValue('');
  });
});

it('keeps successful PDF metadata and files when products fail, and retries without losing filters',async()=>{
 const api=apiFixture(true);api.listProducts.mockRejectedValueOnce(new Error('产品资料离线'));render(<FilesPage api={api as never}/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('产品资料离线');expect(await screen.findByText('02.0404.010.0401001-LOGO',{selector:'.file-primary'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'筛选'}));fireEvent.change(screen.getByLabelText('文件关键词'),{target:{value:'保留条件'}});
 expect(screen.getByLabelText('资料批次筛选')).toHaveTextContent('全部批次');fireEvent.click(screen.getByRole('button',{name:'重试 PDF 辅助资料'}));
 await waitFor(()=>expect(screen.queryByRole('alert')).not.toBeInTheDocument());expect(screen.getByLabelText('文件关键词')).toHaveValue('保留条件');expect(screen.getByRole('button',{name:'产品 SKDZC100JP · ZC100'})).toBeVisible();
});

it('retains PDF catalog and counts after a failed refresh and retries without clearing root drafts',async()=>{
 const api={...apiFixture(true),getPdfFileNavigation:vi.fn().mockResolvedValue({total:4,unassociatedProducts:0,categories:[],products:[],batches:[]}),getDrawingNavigation:vi.fn().mockResolvedValue({batches:[]})};
 const view=render(<FilesPage api={api as never}/>);await screen.findByRole('button',{name:'产品 SKDZC100JP · ZC100'});
 fireEvent.click(screen.getByRole('button',{name:'详细信息'}));const input=screen.getByDisplayValue('X:\\Library');fireEvent.change(input,{target:{value:'未保存的根目录'}});
 view.rerender(<FilesPage api={api as never} active={false}/>);api.listProducts.mockRejectedValueOnce(new Error('目录离线'));api.listMaterialBatches.mockRejectedValueOnce(new Error('批次离线'));api.getDrawingNavigation.mockRejectedValueOnce(new Error('图号导航离线'));api.getPdfFileNavigation.mockRejectedValue(new Error('统计离线'));
 view.rerender(<FilesPage api={api as never}/>);expect(await screen.findByRole('alert')).toHaveTextContent('目录离线');expect(screen.getByRole('button',{name:'产品 SKDZC100JP · ZC100'})).toBeVisible();expect(input).toHaveValue('未保存的根目录');expect(screen.getByText('目录索引 4')).toBeVisible();
 api.getPdfFileNavigation.mockResolvedValue({total:4,unassociatedProducts:0,categories:[],products:[],batches:[]});fireEvent.click(screen.getByRole('button',{name:'重试 PDF 辅助资料'}));await waitFor(()=>expect(screen.queryByRole('alert')).not.toBeInTheDocument());expect(input).toHaveValue('未保存的根目录');
});

it('distinguishes an empty PDF index from filtered no-results and offers retry for failed index loads',async()=>{
 const api=apiFixture(true);api.searchPdfFiles.mockResolvedValue({items:[],total:0,page:1,pageSize:100});render(<FilesPage api={api as never}/>);
 expect(await screen.findByText('暂无 PDF 文件索引')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'筛选'}));fireEvent.change(screen.getByLabelText('文件关键词'),{target:{value:'不存在'}});
 expect(await screen.findByText('没有符合条件的 PDF')).toBeVisible();
 api.searchPdfFiles.mockRejectedValueOnce(new Error('索引离线'));fireEvent.change(screen.getByLabelText('文件关键词'),{target:{value:'重试'}});expect(await screen.findByRole('alert')).toHaveTextContent('索引离线');
 fireEvent.click(screen.getByRole('button',{name:'重新加载 PDF'}));await waitFor(()=>expect(screen.queryByRole('alert')).not.toBeInTheDocument());expect(screen.getByLabelText('文件关键词')).toHaveValue('重试');
});

it('restores a cached directory immediately and ignores a late response from the previous directory', async () => {
  Object.defineProperty(window,'innerWidth',{configurable:true,value:1600});
  const api = apiFixture(true);
  Object.assign(api,{previewPdfManagement:vi.fn()});
  render(<FilesPage api={api as never}/>);
  const checkbox = await screen.findByRole('checkbox',{name:`选择 ${file.fileName}`});
  fireEvent.click(checkbox);
  let resolveProduct!: (value:unknown)=>void;
  api.searchPdfFiles.mockImplementationOnce(()=>new Promise(resolve=>{resolveProduct=resolve;}));
  fireEvent.click(await screen.findByRole('button',{name:'待关联产品'}));
  expect(screen.getByText('已选 1 条')).toBeVisible();
  const requests=api.searchPdfFiles.mock.calls.length;
  fireEvent.click(screen.getByRole('button',{name:'全部文件'}));
  expect(screen.getByRole('checkbox',{name:`选择 ${file.fileName}`})).toBeChecked();
  expect(api.searchPdfFiles.mock.calls).toHaveLength(requests);
  await act(async()=>resolveProduct({items:[],total:0,page:1,pageSize:100}));
  expect(screen.getByRole('checkbox',{name:`选择 ${file.fileName}`})).toBeChecked();
  expect(api.scanPdfFiles).not.toHaveBeenCalled();
});

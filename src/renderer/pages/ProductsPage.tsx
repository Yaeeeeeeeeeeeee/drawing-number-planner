import {QrCodesPage,type ProductQrWorkspace} from './QrCodesPage';
import {ChevronDown,ChevronRight,RotateCcw} from 'lucide-react';
import {isQrPurposeApplicable} from '../../core/qr/qr-applicability';
import './v4-page-tables.css';
import { ProductAppearancePanel, type ProductVersionTarget } from './products/ProductAppearancePanel';
import type { AppearanceApi } from '../data/appearance-client';
import './products/product-appearance.css';
import { productQrPurposes, type ProductQrTarget } from './products/product-qr-navigation';
import { createPortal } from 'react-dom';
import { useModalFocus } from '../components/useModalFocus';
import { PageHeader } from '../components/PageHeader';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import type { ConfirmHistoricalProductCandidateView, DictionaryItemView, HistoricalProductCandidateView, PlannerApi, ProductQrCodeView, ProductView } from '../data/client';
import { ProductCleanupPanel } from '../components/ProductCleanupPanel';
import { DataTable } from '../components/DataTable';
import { resetTableLayouts, useHasResizedTable } from '../components/useTableLayout';
import { HistoricalProductsDrawer } from './products/HistoricalProductsDrawer';
import { PRODUCTS_TABLE, PRODUCT_PURPOSES_TABLE } from './products/product-table-layout';
import './products/product-archive.css';
import { QueryFeedback, type QueryState } from '../components/QueryFeedback';
import { EmptyState } from '../components/EmptyState';
import { isProductsMockEnabled } from './products/products-mock';
import { ProductsMockPage } from './products/ProductsMockPage';
import { ProductBomRoundtripMock } from './products/ProductBomRoundtripMock';

const blank = { sku: '', model: '', productCategory: '', brandId: '', productSizeId: '', defaultAppearanceId: '', referenceProductId: '' };
const sameCandidate = (left: HistoricalProductCandidateView, right: HistoricalProductCandidateView) =>
  left.productCategory === right.productCategory && left.sku === right.sku && left.model === right.model;

interface ProductsPageProps {
  api: PlannerApi & AppearanceApi;
  onOpenVersion?: (target: ProductVersionTarget) => void;
  onOpenQr?: (target: ProductQrTarget) => void;
  active?: boolean;
  integrateQr?: boolean;
}
export function ProductsPage({integrateQr, ...props}:ProductsPageProps) {
  if (isProductsMockEnabled()) return new URLSearchParams(window.location.search).get('flow') === 'bom' ? <ProductBomRoundtripMock/> : <ProductsMockPage/>;
  if (integrateQr) return <QrCodesPage api={props.api} active={props.active}
    renderProducts={workspace=><ProductsWorkspace {...props} qrWorkspace={workspace}/>}/>;
  return <ProductsWorkspace {...props}/>;
}
function ProductsWorkspace({api,onOpenVersion,onOpenQr,active=true,qrWorkspace}:ProductsPageProps&{qrWorkspace?:ProductQrWorkspace}) {
  const [queryState, setQueryState] = useState<QueryState>('idle');
  const [queryError, setQueryError] = useState('');
  const [queriedFilters, setQueriedFilters] = useState<Record<string, string | number>>({ status: 'all' });
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [items, setItems] = useState<ProductView[]>([]);
  const root = useRef<HTMLElement>(null);
  const scroll = useRef({ table: 0, left: 0, workspace: 0 });
  const wasActive = useRef(active);
  const queryGeneration = useRef(0);
  const [cleanupId, setCleanupId] = useState<number | null>(null);
  const [allProducts, setAllProducts] = useState<ProductView[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number>();
  const [highlightedId, setHighlightedId] = useState<number>();
  const mainResized = useHasResizedTable(PRODUCTS_TABLE);
  const purposesResized = useHasResizedTable(PRODUCT_PURPOSES_TABLE);
  const layoutChanged = mainResized || purposesResized;
  const historyButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const closeEditor = () => { setEditorOpen(false); setCleanupId(null); };
  useModalFocus({ panel: drawer, open: editorOpen && active, onClose: closeEditor,
    returnFocus: () => opener.current?.isConnected ? opener.current : root.current?.querySelector('button.product-create') ?? null });
  const [brands, setBrands] = useState<DictionaryItemView[]>([]);
  const [sizes, setSizes] = useState<DictionaryItemView[]>([]);
  const [appearances, setAppearances] = useState<DictionaryItemView[]>([]);
  const [dictionaryError, setDictionaryError] = useState('');
  const dictionaryGeneration = useRef(0);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [brandFilter, setBrandFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [expanded,setExpanded] = useState<Set<number>>(new Set());
  const [purposeFilter,setPurposeFilter] = useState('');
  const [qrStatus,setQrStatus] = useState('');
  const [appliedQr,setAppliedQr] = useState({purpose:'',status:''});
  const setProductExpanded = (id:number, open:boolean) => setExpanded(current=>{
    const next = new Set(current);
    if(open)next.add(id);else next.delete(id);
    return next;
  });
  const visibleItems = !qrWorkspace || !appliedQr.purpose && !appliedQr.status ? items : items.filter(product =>
    qrWorkspace.purposes.some(purpose=>{
      if(appliedQr.purpose && String(purpose.id)!==appliedQr.purpose) return false;
      const codes = qrWorkspace.codes.filter(code=>(code.canonicalProductId??code.productId)===product.id&&code.purposeId===purpose.id);
      if(codes.length) return !appliedQr.status || codes.some(code=>code.status===appliedQr.status);
      const applicable = purpose.status==='active' && isQrPurposeApplicable(purpose,product.productCategory);
      return appliedQr.status==='inapplicable' ? !applicable : applicable && (!appliedQr.status || appliedQr.status==='unconfigured');
    }),
  );
  const [form, setForm] = useState(blank);
  const [historicalOpen, setHistoricalOpen] = useState(false);
  const [historicalLoading, setHistoricalLoading] = useState(false);
  const [historicalCandidates, setHistoricalCandidates] = useState<HistoricalProductCandidateView[]>([]);
  const [historicalError, setHistoricalError] = useState('');
  const historicalGeneration = useRef(0);
  const manualCandidate = useRef(false);
  const refreshCandidates = async () => {
    if (typeof api.listHistoricalProductCandidates !== 'function') return;
    const generation = ++historicalGeneration.current;
    setHistoricalLoading(true);
    setHistoricalError('');
    try {
      const candidates = await api.listHistoricalProductCandidates();
      if (generation === historicalGeneration.current) setHistoricalCandidates(candidates);
    } catch (reason) {
      if (generation === historicalGeneration.current) {
        setHistoricalError(reason instanceof Error ? reason.message : '历史产品候选加载失败');
      }
    } finally {
      if (generation === historicalGeneration.current) setHistoricalLoading(false);
    }
  };
  useEffect(() => {
    if (active) void refreshCandidates();
    else setHistoricalOpen(false);
    return () => { historicalGeneration.current++; };
  }, [active, api]);
  useEffect(() => {
    if (highlightedId === undefined) return;
    const timeout = window.setTimeout(() => setHighlightedId(undefined), 2400);
    return () => window.clearTimeout(timeout);
  }, [highlightedId]);
  const [qrCodes, setQrCodes] = useState<ProductQrCodeView[]>([]);

  const load = async (filters: Record<string, string | number> = { status: 'all' }) => {
    const generation = ++queryGeneration.current;
    setQueryState('loading'); setQueryError(''); setQueriedFilters(filters);
    try { const result = await api.listProducts(filters); if (generation === queryGeneration.current) { setItems(result); setQueryState('ready'); } }
    catch (reason) { if (generation === queryGeneration.current) { setQueryState('failed'); setQueryError(reason instanceof Error ? reason.message : '产品档案加载失败'); } }
  };
  const refreshProductQrCodes = async (productId: number) => {
    const listQrCodes = (api as Partial<PlannerApi>).listQrCodes;
    if (!listQrCodes) return;
    const result = await listQrCodes({ productId });
    setQrCodes((current) => [...current.filter((item) => item.productId !== productId), ...result.items]);
  };

  const [colors,setColors] = useState<DictionaryItemView[]>([]);
  const readDictionaries = () => Promise.all([
    api.listDictionaries('brand', false),
    api.listDictionaries('product_size', false),
    api.listDictionaries('appearance', false),
    api.listDictionaries('color', false),
  ]);
  const applyDictionaries = ([brandItems, sizeItems, appearanceItems, colorItems]: DictionaryItemView[][]) => {
    setColors(colorItems); setBrands(brandItems); setSizes(sizeItems); setAppearances(appearanceItems); setDictionaryError('');
  };
  const refreshDictionaries = async () => {
    const generation = ++dictionaryGeneration.current;
    try {
      const dictionaries = await readDictionaries();
      if (generation === dictionaryGeneration.current) applyDictionaries(dictionaries);
    } catch (reason) {
      if (generation === dictionaryGeneration.current) setDictionaryError(`编码字典加载失败：${reason instanceof Error ? reason.message : '请稍后重试'}`);
    }
  };
  const loadInitial = () => {
    const dictionaryRequest = ++dictionaryGeneration.current;
    const request = ++queryGeneration.current;
    setQueryState('loading'); setQueryError('');
    void Promise.all([
      api.listProducts({ status: 'all' }),
      readDictionaries(),
      typeof (api as Partial<PlannerApi>).listQrCodes === 'function' ? api.listQrCodes() : Promise.resolve({ items: [] as ProductQrCodeView[] }),
    ]).then(([products, dictionaries, qrCodeResult]) => {
      if (request !== queryGeneration.current) return;
      setItems(products); setAllProducts(products);
      if (dictionaryRequest === dictionaryGeneration.current) applyDictionaries(dictionaries);
      setQrCodes(qrCodeResult.items); setInitialLoaded(true); setQueryState('ready');
    }).catch((reason) => { if (request !== queryGeneration.current) return; setQueryState('failed'); setQueryError(reason instanceof Error ? reason.message : '产品档案加载失败'); });
  };
  useEffect(() => { loadInitial(); }, []);
  useEffect(() => {
    if (active && !wasActive.current) {
      void load(queriedFilters);
      void refreshDictionaries();
      if (typeof api.listQrCodes === 'function') void api.listQrCodes().then(result => setQrCodes(result.items)).catch(() => setError('资料状态刷新失败，请重新进入页面核对。'));
    }
    wasActive.current = active;
  }, [active]);
  useEffect(() => {
    if (!active || queryState !== 'ready') return;
    const frame = requestAnimationFrame(() => {
      const table = root.current?.querySelector('.table-wrap');
      if (table) { table.scrollTop = scroll.current.table; table.scrollLeft = scroll.current.left; }
      const workspace = root.current?.closest('.workspace');
      if (workspace) workspace.scrollTop = scroll.current.workspace;
    });
    return () => cancelAnimationFrame(frame);
  }, [active, queryState]);
  const openQr = (item: ProductView, purpose: typeof productQrPurposes[number]) => {
    const table = root.current?.querySelector('.table-wrap');
    scroll.current = { table: table?.scrollTop ?? 0, left: table?.scrollLeft ?? 0, workspace: root.current?.closest('.workspace')?.scrollTop ?? 0 };
    onOpenQr?.({ productId: item.id, sku: item.sku, model: item.model, productCategory: item.productCategory,
      purposeKey: purpose.key, purposeLabel: purpose.label, purposeEnglishName: purpose.englishName });
  };

  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const openCreate = (button: HTMLButtonElement, prefill?: Pick<typeof blank, 'sku' | 'productCategory'>) => {
    opener.current = button;
    manualCandidate.current = Boolean(prefill);
    setError(''); setEditingId(null); setForm({ ...blank, ...prefill }); setEditorOpen(true);
    void refreshDictionaries();
  };
  const openEdit = (item: ProductView, button: HTMLButtonElement) => {
    opener.current = button; setSelectedId(item.id); setError('');
    setCleanupId(null);
    setEditingId(item.id);
    setForm({ sku: item.sku ?? '', model: item.model, productCategory: item.productCategory, brandId: String(item.brandId),
      productSizeId: String(item.productSizeId), defaultAppearanceId: item.defaultAppearanceId ? String(item.defaultAppearanceId) : '',
      referenceProductId: item.referenceProductId ? String(item.referenceProductId) : '' });
    setEditorOpen(true);
    void refreshDictionaries();
  };
  const payload = () => ({ sku: form.sku, model: form.model, productCategory: form.productCategory, brandId: Number(form.brandId),
    productSizeId: Number(form.productSizeId), defaultAppearanceId: form.defaultAppearanceId ? Number(form.defaultAppearanceId) : null,
    referenceProductId: form.referenceProductId ? Number(form.referenceProductId) : null });
  const save = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    if (dictionaryError) return;
    try {
      const product = editingId ? await api.updateProduct(editingId, payload()) : await api.createProduct(payload());
      const replace = (current: ProductView[]) => editingId
        ? current.map((item) => item.id === editingId ? product : item)
        : [...current, product];
      setItems(replace); setAllProducts(replace); setEditorOpen(false);
      if (!editingId) {
        if (manualCandidate.current) {
          setHighlightedId(product.id);
          void load(queriedFilters);
          void refreshCandidates();
          qrWorkspace?.refresh();
        }
        try { await refreshProductQrCodes(product.id); }
        catch { setError('产品已保存，但二维码摘要暂时未能更新。'); }
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : '产品保存失败'); }
  };
  const deactivate = async (item: ProductView) => {
    try {
      const updated = await api.deactivateProduct(item.id);
      const replace = (current: ProductView[]) => current.map((entry) => entry.id === item.id ? updated : entry);
      setItems(replace); setAllProducts(replace);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '产品停用失败'); }
  };
  const activate = async (item: ProductView) => {
    try {
      const updated = await api.activateProduct(item.id);
      const replace = (current: ProductView[]) => current.map((entry) => entry.id === item.id ? updated : entry);
      setItems(replace); setAllProducts(replace);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '产品启用失败'); }
  };

  const cleanupComplete = (id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
    setAllProducts((current) => current.filter((item) => item.id !== id));
    setQrCodes((current) => current.filter((code) => code.productId !== id)); setCleanupId(null);
  };
  const openHistoricalCandidates = () => {
    setHistoricalOpen(true);
    void refreshCandidates();
    void refreshDictionaries();
  };
  const openManualCandidate = (candidate: HistoricalProductCandidateView) => {
    setHistoricalOpen(false);
    if (!historyButton.current) return;
    const categoryAgrees = historicalCandidates.every(item =>
      item.sku.toLowerCase() !== candidate.sku.toLowerCase() || item.productCategory === candidate.productCategory);
    openCreate(historyButton.current, { sku: candidate.sku, productCategory: categoryAgrees ? candidate.productCategory : '' });
  };
  const confirmHistoricalCandidate = async (candidate: HistoricalProductCandidateView,
    fields: Pick<ConfirmHistoricalProductCandidateView, 'brandId' | 'productSizeId' | 'defaultAppearanceId'>) => {
    const result = await api.confirmHistoricalProductCandidate({
      productCategory: candidate.productCategory, sku: candidate.sku, model: candidate.model, ...fields,
    });
    setAllProducts(current => [...current, result.product]);
    setHighlightedId(result.product.id);
    setHistoricalCandidates(current => current.filter(item => !sameCandidate(item, candidate)));
    void load(queriedFilters);
    void refreshCandidates();
    qrWorkspace?.refresh();
    void refreshProductQrCodes(result.product.id).catch(() => setError('产品已建立，但二维码摘要暂时未能更新。'));
    return result.linkedHistoricalCount;
  };
  const editingProduct = items.find(item => item.id === editingId) ?? allProducts.find(item => item.id === editingId);
  const historicalOption = (options: DictionaryItemView[], id: number | null | undefined, name: string | null | undefined) =>
    id && !options.some(item => item.id === id) ? <option value={id} disabled>{name ?? `字典项 ${id}`}（已停用或删除）</option> : null;
  const dictionaryFeedback = dictionaryError && <div className="error-banner" role="alert">{dictionaryError} <button className="text-button" type="button" onClick={() => void refreshDictionaries()}>重试加载字典</button></div>;
  const productEditor = <form id="product-editor-form" onSubmit={save}><div className="form-grid">
    <label><span>SKU</span><input aria-label="SKU" value={form.sku} onChange={(event) => set('sku', event.target.value)} required /></label>
    <label><span>型号</span><input aria-label="型号" value={form.model} onChange={(event) => set('model', event.target.value)} required /></label>
    <label><span>产品类别</span><input aria-label="产品类别" value={form.productCategory} onChange={(event) => set('productCategory', event.target.value)} required /></label>
    <label><span>品牌</span><select aria-label="品牌" value={form.brandId} onChange={(event) => set('brandId', event.target.value)} required><option value="">请选择</option>{historicalOption(brands, editingProduct?.brandId, editingProduct?.brandName)}{brands.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    <label><span>品类尺寸</span><select aria-label="品类尺寸" value={form.productSizeId} onChange={(event) => set('productSizeId', event.target.value)} required><option value="">请选择</option>{historicalOption(sizes, editingProduct?.productSizeId, editingProduct?.productSizeName)}{sizes.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    <label><span>默认外观</span><select aria-label="默认外观" value={form.defaultAppearanceId} onChange={(event) => set('defaultAppearanceId', event.target.value)}><option value="">不指定</option>{historicalOption(appearances, editingProduct?.defaultAppearanceId, editingProduct?.defaultAppearanceName)}{appearances.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    <label><span>参考来源型号</span><select aria-label="参考来源型号" value={form.referenceProductId} onChange={(event) => set('referenceProductId', event.target.value)}><option value="">不指定</option>{allProducts.filter((item) => item.id !== editingId && item.status === 'active').map((item) => <option value={item.id} key={item.id}>{item.brandName} · {item.model}</option>)}</select></label>
  </div></form>;

  const editorDrawer = editorOpen && active && createPortal(<div className="product-editor-backdrop" onClick={event => {
    if (event.target === event.currentTarget) closeEditor();
  }}>
    <aside className="product-editor-drawer" role="dialog" aria-modal="true" aria-labelledby="product-editor-title" tabIndex={-1} ref={drawer}>
      <header><h2 id="product-editor-title">{editingProduct ? `编辑产品 · ${editingProduct.model}` : '新建产品'}</h2>
        <button type="button" className="text-button" onClick={closeEditor}>关闭</button></header>
      <div className="product-editor-body">
        {error && <p className="error-banner" role="alert">{error}</p>}
        {dictionaryFeedback}
        {productEditor}
        {editingProduct && api.listAppearanceVersions && <ProductAppearancePanel key={editingProduct.id} editor api={api} product={editingProduct} appearances={appearances} colors={colors} onOpenVersion={onOpenVersion}/>}
    {editingProduct && <section className="product-maintenance" aria-label="产品状态与删除管理"><h2>产品管理</h2>
      <p>当前状态：{editingProduct.status === 'active' ? '启用中' : '已停用'}；删除前可分别选择占号及业务历史的处理方式，不删除实际文件。</p>
      <div className="row-actions"><button className="secondary-button" type="button" aria-label={`${editingProduct.status === 'active' ? '停用' : '启用'} ${editingProduct.model}`} onClick={() => void (editingProduct.status === 'active' ? deactivate(editingProduct) : activate(editingProduct))}>{editingProduct.status === 'active' ? '停用产品' : '重新启用产品'}</button>
      <button className="text-button danger" type="button" aria-label={`删除档案 ${editingProduct.model}`} onClick={() => setCleanupId(editingProduct.id)}>删除档案</button></div>
      {cleanupId === editingProduct.id && <ProductCleanupPanel key={editingProduct.id} api={api} productId={editingProduct.id} confirmLabel="确认删除档案" onCancel={() => setCleanupId(null)} onComplete={() => { cleanupComplete(editingProduct.id); setEditorOpen(false); }}/>}</section>}
      </div>
      <footer className="product-editor-footer">
        <button className="secondary-button" type="button" onClick={closeEditor}>取消</button>
        <button className="primary-button" form="product-editor-form" type="submit" disabled={Boolean(dictionaryError)}>{editingId ? '保存修改' : '保存产品'}</button>
      </footer>
    </aside>
  </div>, document.body);
  return <section ref={root} className={`page-surface page-enter products-integrated products-compact${qrWorkspace?' qr-manual-page products-with-qr':''}`}>
    <div className="page-sticky-controls">
    <PageHeader title="产品档案" description="产品档案是图号、BOM 与 PDF 记录共用的产品身份来源。">
      <div className="header-actions product-archive-actions">
        <button className="text-button table-layout-reset product-layout-reset" type="button"
          style={{ visibility: layoutChanged ? 'visible' : 'hidden' }}
          onClick={() => {
            resetTableLayouts(PRODUCTS_TABLE);
            resetTableLayouts(PRODUCT_PURPOSES_TABLE);
            historyButton.current?.focus();
          }}><RotateCcw size={14} aria-hidden="true"/>恢复默认表格布局</button>
        <button ref={historyButton} className="secondary-button historical-products-trigger" onClick={openHistoricalCandidates}
          type="button" aria-haspopup="dialog" aria-expanded={historicalOpen}>识别历史产品
          {historicalCandidates.length > 0 && <span className="historical-products-count">{historicalCandidates.length}</span>}
        </button>
        <button className="primary-button product-create" onClick={event => openCreate(event.currentTarget)} type="button">新建产品</button>
      </div>
    </PageHeader>
    <form className="filter-bar" onSubmit={(event) => { event.preventDefault(); setAppliedQr({purpose:purposeFilter,status:qrStatus}); scroll.current = { table: 0, left: 0, workspace: 0 }; void load({ search, status, ...(brandFilter ? { brandId: Number(brandFilter) } : {}), ...(categoryFilter ? { productCategory: categoryFilter } : {}) }); }}>
      <label><span>SKU / 型号</span><input aria-label="搜索产品" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label><span>品牌</span><select aria-label="筛选品牌" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}><option value="">全部</option>{brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label><span>产品类别</span><select aria-label="筛选产品类别" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">全部</option>{[...new Set(allProducts.map((item) => item.productCategory))].map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
      <label><span>产品状态</span><select aria-label="产品状态" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">全部</option><option value="active">启用中</option><option value="inactive">已停用</option></select></label>
      {qrWorkspace && <>
        <label><span>用途</span><select aria-label="筛选用途" value={purposeFilter} onChange={event=>setPurposeFilter(event.target.value)}>
          <option value="">全部</option>{qrWorkspace.purposes.map(purpose=><option key={purpose.id} value={purpose.id}>{purpose.displayName}</option>)}
        </select></label>
        <label><span>二维码状态</span><select aria-label="筛选二维码状态" value={qrStatus} onChange={event=>setQrStatus(event.target.value)}>
          <option value="">全部</option><option value="active">已启用</option><option value="inactive">已停用</option>
          <option value="unconfigured">未配置</option><option value="inapplicable">不适用</option>
        </select></label>
      </>}
      <button className="primary-button" type="submit">筛选</button>
      {qrWorkspace && <button className="secondary-button" type="button" onClick={()=>{
        setSearch('');setBrandFilter('');setCategoryFilter('');setStatus('all');setPurposeFilter('');setQrStatus('');
        setAppliedQr({purpose:'',status:''});
        scroll.current={table:0,left:0,workspace:0};
        void load();
      }}>重置</button>}
    </form>
    <div className="page-query-feedback"><QueryFeedback state={queryState} error={queryError} onRetry={() => initialLoaded ? void load(queriedFilters) : loadInitial()}/></div>
    </div>
    {!editorOpen && dictionaryFeedback}
    <HistoricalProductsDrawer open={historicalOpen && active} items={historicalCandidates} loading={historicalLoading}
      loadError={historicalError} dictionaries={[brands, sizes, appearances]} dictionaryError={dictionaryError}
      onClose={() => setHistoricalOpen(false)} onRetry={() => void refreshCandidates()}
      onRetryDictionaries={() => void refreshDictionaries()} onConfirm={confirmHistoricalCandidate} onManual={openManualCandidate}/>
    {!editorOpen && error && <p className="error-banner">{error}</p>}
    {visibleItems.length === 0 ? queryState !== 'ready' ? null : <EmptyState title={appliedQr.purpose || appliedQr.status || Object.entries(queriedFilters).some(([key,value]) => key === 'status' ? value !== 'all' : Boolean(value)) ? '没有符合筛选条件的产品' : '还没有产品档案'} description="先完成编码字典，再创建首个产品型号。" symbol="品" /> :
      <><DataTable tableId={PRODUCTS_TABLE} showLayoutTools={false} resetOnHeaderContextMenu={false} highlightedRowId={highlightedId} selectedRowId={selectedId} onRowClick={item => setSelectedId(item.id)} fillViewport virtualize virtualKey={JSON.stringify([queriedFilters,appliedQr])} items={visibleItems} renderExpandedRow={item=>expanded.has(item.id)?qrWorkspace?.details(item):null} columns={[
        { key: 'sku', label: 'SKU', width:210, minWidth:130, align:'center', render:item=>qrWorkspace ? <button type="button" className="text-button qr-expand product-sku-expand"
          aria-expanded={expanded.has(item.id)} aria-label={`${expanded.has(item.id)?'收起':'展开'} ${item.model} 的二维码用途`}
          onClick={()=>setProductExpanded(item.id,!expanded.has(item.id))}>
          <span className="product-sku-arrow" aria-hidden="true">{expanded.has(item.id)?<ChevronDown size={18}/>:<ChevronRight size={18}/>}</span>
          <strong title={item.sku??undefined}>{item.sku??'待补录'}</strong>
        </button> : <strong title={item.sku??undefined}>{item.sku??'待补录'}</strong> },
        { key: 'model', label: '型号', width:170, minWidth:130, align:'center', render: item => <span className="product-model" title={item.model}><span>{item.model.slice(0, -6)}</span><span>{item.model.slice(-6)}</span></span> },
        { key: 'brand', label: '品牌', width:130, minWidth:130, align:'center', render: item => item.brandName },
        { key: 'category', label: '产品类别', width:150, minWidth:130, align:'center', render: item => item.productCategory },
        { key: 'status', label: qrWorkspace?'产品状态':'状态', width:120, minWidth:120, align:'center', render: item => <span className={`status-text ${item.status}`}>{item.status === 'active' ? '启用中' : '已停用'}</span> },
        ...productQrPurposes.map(purpose => ({ key: purpose.key, label: purpose.label, width:130, minWidth:112, align:'center' as const, render: (item: ProductView) => {
          if(qrWorkspace) return qrWorkspace.purposeCell(item,purpose.key,()=>setProductExpanded(item.id,true));
          const records = qrCodes.filter(code => {
            const linked = code as ProductQrCodeView & { canonicalProductId?: number };
            return (linked.canonicalProductId ?? code.productId) === item.id && code.key === purpose.key;
          });
          const state = !records.length ? 'unconfigured' : records.some(code => code.status === 'active') ? 'active' : 'inactive';
          if(!records.length&&purpose.key==='recipe'&&!isQrPurposeApplicable({key:purpose.key,defaultForAll:false,productCategories:[]},item.productCategory))return <span className="muted-text">—</span>;
          const label = state === 'unconfigured' ? '未配置' : state === 'active' ? '已启用' : '已停用';
          return <button className={`text-button product-purpose-link product-purpose-${state}`} type="button" aria-label={`${purpose.label} · ${label}`} title={records.length > 1 ? `${records.length} 条记录，点击查看全部；${records.filter(code => code.status === 'active').length} 条已启用` : `管理 ${item.model} 的${purpose.label}`} onClick={() => openQr(item, purpose)} disabled={!onOpenQr}>{label}{records.length > 1 && <small> · {records.length} 条</small>}</button>;
        }})),
        { key: 'actions', label: '操作', width:qrWorkspace?154:100, minWidth:qrWorkspace?142:100, align:'center', locked:'end', render: item => <div className="row-actions"><button className="text-button" aria-label={`编辑 ${item.model}`} onClick={event => openEdit(item, event.currentTarget)} type="button">编辑</button>{qrWorkspace && <button type="button" className="text-button" disabled={!qrWorkspace.canAdd(item)} onClick={()=>qrWorkspace.add(item)}>新增用途</button>}</div> },
      ]} /></>}
    {editorDrawer}
  </section>;
}

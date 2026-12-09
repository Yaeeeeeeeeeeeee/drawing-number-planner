import {SuccessFeedback,useSuccessFeedback} from '../components/SuccessFeedback';
import { displayFileName } from '../format/pdf-file-name';
import {groupPdfFiles} from './pdf-list-groups';
import {scanExecutionLabel, scanExecutionProgress, useOwnedScanProgress, useScanProgress} from './useScanProgress';
import type { FileScanRunView } from '../../core/files/file-types';
import { CircleCheck, CircleAlert, Info, Columns2, LoaderCircle, ListChecks, Square, FolderInput, EyeOff, Undo2, Search, PanelRightOpen, RotateCcw, Trash2, FileText, FolderOpen, SlidersHorizontal, RefreshCw, X } from 'lucide-react';
import { isSourcePdfPath } from '../../core/files/material-directory-policy';
import type { AppearanceApi } from '../data/appearance-client';
import { plannerQueryCache, publishSuccessfulFileScan, queryKey, scanRunFromSummary, useSuccessfulFileScan } from '../data/query-cache';
import type { MaterialBatchDeletionPreview, PdfManagementApi, PdfManagementPreview, PdfManagementInput } from '../data/pdf-management-client';
import './files-management.css';
import './v4-files.css';
import { PdfClassificationDialog } from '../components/PdfClassificationDialog';
import {PdfBulkManagementDialog} from '../components/PdfBulkManagementDialog';
import { resetTableLayouts } from '../components/useTableLayout';
import { PdfProductBatchNavigation, type PdfNavigationScope, type PdfNavigationCounts } from '../components/PdfProductBatchNavigation';
import './drawing-library.css';
import { CopyButton } from '../components/CopyButton';
import { PageHeader } from '../components/PageHeader';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { materialBatchLabel } from '../../core/files/material-batch-label';

import { ModuleWorkspace } from '../components/ModuleWorkspace';
import { DataTable, type TableColumn } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import type { DrawingNavigationBatchView, FileIndexClearPreviewView, FileScanChangesView, MaterialBatchView, PdfFileView, PdfPresenceView, PdfScanSummaryView, PlannerApi, ProductView, WorkspaceSettingsView } from '../data/client';
import { openIndexedPdfLocation } from '../desktop-files';
import { createFilesMockApi, filesScenarios, initialFilesScenario, isFilesMockEnabled, type FilesScenario } from './files-mock';

const PdfReader = lazy(() => import('../components/PdfReader').then(module => ({default: module.PdfReader})));
const apiScopes = new WeakMap<object, number>();
let nextApiScope = 0;
function apiScope(api: object): number { let id = apiScopes.get(api); if (id === undefined) {id = ++nextApiScope; apiScopes.set(api, id);} return id; }
const initialFilters = { keyword: '', matchStatus: '', conversionType: '', presence: 'all', managementState: 'included', category:'', modelId:'', materialBatchId:'', modifiedFrom:'', modifiedTo:'' };
export interface DrawingPdfNavigationTarget { productId?: number; appearanceVersionId?: number; materialBatchId?: number; fullCode?: string; }
function targetScope(target?: DrawingPdfNavigationTarget | null): PdfNavigationScope {
  if (target?.materialBatchId) return {kind:'batch',productId:target.productId,batchId:target.materialBatchId};
  return target?.productId ? {kind:'product',productId:target.productId} : {kind:'all'};
}

function scanScopeLabel(scope:FileScanRunView['scope'],prefix='本次扫描范围'):string {
  return scope?.kind==='products'?`${prefix}：产品目录 · ${scope.productDirectories.join('、')}`:`${prefix}：整个资料库`;
}

function FileBatch({ item, batches }: { item: PdfFileView; batches: MaterialBatchView[] }) {
  const batch = batches.find(value => value.id === item.materialBatchId);
  const state=batch?.currentState;
  if(isSourcePdfPath(item.relativePath)) return <span className="muted-text">—</span>;
  return state?<span className={`pdf-tag ${state}`}>{{current:'当前批次',historical:'历史批次',indeterminate:'待确认',unbatched:'未归入批次'}[state]}</span>:<span className="muted-text">—</span>;
}

function manualFilters(values:typeof initialFilters) {
  const {category,modelId,materialBatchId,modifiedFrom,modifiedTo,...other}=values;
  return {...other,...(materialBatchId?{materialBatchId:Number(materialBatchId)}:{}),
    ...(modifiedFrom?{modifiedFrom:new Date(`${modifiedFrom}T00:00:00.000`).toISOString()}:{}),
    ...(modifiedTo?{modifiedTo:new Date(`${modifiedTo}T23:59:59.999`).toISOString()}:{}),
  };
}
function searchInput(values: typeof initialFilters, page: number, scope: PdfNavigationScope = {kind: 'all'}, pageSize = 100) {
  return { ...manualFilters(values), ...(values.modelId ? {filterProductId:Number(values.modelId)} : {}), ...(values.category ? {filterCategory:values.category} : {}), ...(values.keyword.trim() ? { keywordIn: 'file-name-or-code' as const } : {}), ...(scope.productId ? { productId: scope.productId } : {}),
    ...(scope.batchId ? values.materialBatchId?{navigationMaterialBatchId:scope.batchId}:{materialBatchId:scope.batchId} : {}),
    ...(scope.appearanceVersionId ? {appearanceVersionId:scope.appearanceVersionId} : {}),
    ...(scope.kind === 'source' ? {materialSource:'true'} : {}),
    ...(scope.kind === 'category' ? { productCategory: scope.category } : {}),
    ...(scope.kind === 'unassociated' ? { unassociatedProduct: 'true' } : {}), page, pageSize };
}

export function FilesPage({ api, initialTarget, active = true }: { api: PlannerApi; initialTarget?: DrawingPdfNavigationTarget | null; active?: boolean }) {
  const mock = isFilesMockEnabled();
  const [scenario, setScenario] = useState<FilesScenario>(initialFilesScenario);
  const mockApi = useMemo(() => createFilesMockApi(scenario), [scenario]);
  return <>
    {mock && <section className="info-banner files-preview" aria-label="PDF 开发预览"><span><strong>开发预览 Mock</strong> · 仅内存数据，扫描、清理、任务与定位均已隔离。移除 ?mock=files 退出。</span>
      <label>压力场景<select aria-label="PDF 压力场景" value={scenario} onChange={event => setScenario(event.target.value as FilesScenario)}>{Object.entries(filesScenarios).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></section>}
    <FilesWorkspace key={mock ? scenario : 'live'} api={mock ? mockApi : api} mock={mock} initialTarget={initialTarget} active={active} />
  </>;
}

function FilesWorkspace({ api, mock, initialTarget, active }: { api: PlannerApi & PdfManagementApi & AppearanceApi; mock: boolean; initialTarget?: DrawingPdfNavigationTarget | null; active: boolean }) {
  const classificationAvailable = !mock && Boolean(api.previewPdfClassification && api.applyPdfClassification);
  const cacheScope = apiScope(api);
  const localMutation = useRef(0);
  const locally = async <T,>(operation: () => Promise<T>): Promise<T> => {
    localMutation.current++;
    try { return await operation(); } finally { localMutation.current--; }
  };
  const pageSize = 100;
  const loadingMore = useRef(false);
  const [loadingAdditional, setLoadingAdditional] = useState(false);
  const exhaustedQuery = useRef<string|null>(null);
  const [loadMoreError,setLoadMoreError]=useState('');
  const currentQueryKey = useRef('');
  const [managementPreview, setManagementPreview] = useState<PdfManagementPreview | null>(null);
  const [bulkManagement,setBulkManagement]=useState<PdfManagementInput|null>(null);
  const [presenceFacts,setPresenceFacts]=useState<Record<number,{loading:boolean;fact?:PdfPresenceView;error?:string}>>({});
  const presenceRequest=useRef(0),scanInFlight=useRef(false);
  const [managementPhrase, setManagementPhrase] = useState('');
  const [managementBusy, setManagementBusy] = useState(false);
  const [batchDeletionError,setBatchDeletionError]=useState('');
  const [batchDeletion, setBatchDeletion] = useState<MaterialBatchDeletionPreview | null>(null);
  const [renameBatch, setRenameBatch] = useState<MaterialBatchView | null>(null);
  const [batchName, setBatchName] = useState('');
  const [classifying, setClassifying] = useState(false);
  const [detailsMode, setDetailsMode] = useState<'closed' | 'details' | 'root-setup'>('closed');
  const showScanDetails = detailsMode !== 'closed';
  const rootInputRef = useRef<HTMLInputElement>(null);
  const keywordRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (detailsMode === 'root-setup') rootInputRef.current?.focus();
  }, [detailsMode]);
  const [readerFile,setReaderFile]=useState<PdfFileView|null>(null);
  const [expandedPathId, setExpandedPathId] = useState<number | null>(null);
  const [pathCopyFailed, setPathCopyFailed] = useState(false);
  const [settings, setSettings] = useState<WorkspaceSettingsView>({ workspaceRoot: null, configured: false, available: false });
  const [rootInput, setRootInput] = useState(''); const [files, setFiles] = useState<PdfFileView[]>([]);
  const [products, setProducts] = useState<ProductView[]>([]);
  const [batches, setBatches] = useState<MaterialBatchView[]>([]);
  const [total, setTotal] = useState(0);
  const [navigationAnchor,setNavigationAnchor] = useState<HTMLSpanElement | null>(null);
  const [drawer,setDrawer]=useState<'filters'|'selection'|null>(null);
  const [filters, setFilters] = useState(() => initialTarget ? {...initialFilters, keyword: initialTarget.fullCode ?? ''} : initialFilters);
  const [navigationScope, setNavigationScope] = useState<PdfNavigationScope>(() => targetScope(initialTarget));
  const processedTarget = useRef(JSON.stringify(initialTarget));
  const latestSearch = useRef({ values: filters, scope: navigationScope, page: 1 });
  const [usageBatches, setUsageBatches] = useState<DrawingNavigationBatchView[]>([]);
  const [navigationCounts, setNavigationCounts] = useState<PdfNavigationCounts | null>(null);
  const [unmatchedCount, setUnmatchedCount] = useState<number | null>(null);
  const navigationRequest = useRef(0);
  const metadataRequest=useRef(0),settingsRoot=useRef('');const [metadataLoading,setMetadataLoading]=useState(false),[metadataErrors,setMetadataErrors]=useState<Record<string,string>>({}),[settingsLoaded,setSettingsLoaded]=useState(false);
  const metadataFailure=(key:string,reason:unknown)=>setMetadataErrors(previous=>({...previous,[key]:reason instanceof Error?reason.message:'读取失败'}));
  const metadataSuccess=(key:string)=>setMetadataErrors(previous=>{const next={...previous};delete next[key];return next;});
  const refreshMetadata=async()=>{
    const request=++metadataRequest.current;setMetadataLoading(true);
    const [nextSettings,productItems,batchItems,usage]=await Promise.allSettled([api.getWorkspaceSettings(),api.listProducts({status:'all'}),api.listMaterialBatches({}),api.getDrawingNavigation?.()]);
    if(request!==metadataRequest.current)return;
    if(nextSettings.status==='fulfilled'){setSettings(nextSettings.value);setSettingsLoaded(true);const root=nextSettings.value.workspaceRoot??'';const previousRoot=settingsRoot.current;setRootInput(current=>current===previousRoot?root:current);settingsRoot.current=root;metadataSuccess('资料库设置');}else metadataFailure('资料库设置',nextSettings.reason);
    if(productItems.status==='fulfilled'){setProducts(productItems.value);metadataSuccess('产品资料');}else metadataFailure('产品资料',productItems.reason);
    if(batchItems.status==='fulfilled'){setBatches(batchItems.value);metadataSuccess('资料批次');}else metadataFailure('资料批次',batchItems.reason);
    if(usage.status==='fulfilled'){setUsageBatches(usage.value?.batches??[]);metadataSuccess('图号导航');}else metadataFailure('图号导航',usage.reason);
    setMetadataLoading(false);
  };
  const refreshNavigation = async (values = filters) => {
    const request = ++navigationRequest.current;
    if (!api.getPdfFileNavigation) { setNavigationCounts(null); setUnmatchedCount(null); return; }
    const {keyword: _keyword, ...directoryFilters} = manualFilters(values);
    const unmatchedFilters = {...directoryFilters, matchStatus:'unmatched'};
    const [counts, unmatched] = await Promise.allSettled([
      plannerQueryCache.fetch(queryKey('pdf:counts', {cacheScope, values:directoryFilters}), () => api.getPdfFileNavigation!(directoryFilters)),
      plannerQueryCache.fetch(queryKey('pdf:counts', {cacheScope, values:unmatchedFilters}), () => api.getPdfFileNavigation!(unmatchedFilters)),
    ]);
    if (request !== navigationRequest.current) return;
    if(counts.status==='fulfilled'){setNavigationCounts(counts.value);metadataSuccess('目录统计');}else metadataFailure('目录统计',counts.reason);
    if(unmatched.status==='fulfilled'){setUnmatchedCount(unmatched.value.total);metadataSuccess('未匹配统计');}else metadataFailure('未匹配统计',unmatched.reason);
  };
  const [summary, setSummary] = useState<PdfScanSummaryView | null>(null);
  const [scanIncomplete,setScanIncomplete]=useState(false);
  const [latestScan,setLatestScan]=useState<FileScanRunView|null>(null);
  const latestScanRequest=useRef(0);
  const latestKnownScanId=useRef<number | null>(null);
  const currentScan:FileScanRunView|null=latestScan&&(!summary||latestScan.id>summary.scanId)?latestScan:summary?{...summary.comparison,id:summary.scanId,currentTotal:summary.currentTotal,completedAt:summary.scannedAt}:latestScan;
  const productScan=currentScan?.scope?.kind==='products';
  const currentSummary=summary?.scanId===currentScan?.id?summary:null;
  const changesRequest = useRef(0);
  const [scanChanges, setScanChanges] = useState<FileScanChangesView | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [requestedScan, setRequestedScan] = useState<'workspace' | 'product' | 'category' | null>(null);
  const scanning = requestedScan !== null;
  const [scanRetry, setScanRetry] = useState<{ productId?: number; category?: string } | null>(null);
  const [cancellingScan, setCancellingScan] = useState(false);
  const readOwnedScan = mock ? undefined : api.getPdfScanStatus;
  const ownedScan = useOwnedScanProgress(readOwnedScan, active, scanning);
  const scanProgress = useScanProgress(readOwnedScan ? undefined : api.listLocalTasks, active, scanning);
  const visibleExecution = ownedScan.status?.active ?? ownedScan.status?.recent;
  const taskActive = readOwnedScan ? Boolean(ownedScan.status?.active) : !!scanProgress.task&&['queued','running','finalizing'].includes(scanProgress.task.status);
  const scanUnavailable = saving || scanning || taskActive || !settings.configured || !settings.available
    || Boolean(readOwnedScan && !ownedScan.status);
  const [selectedFiles, setSelectedFiles] = useState<PdfFileView[]>([]);
  const selectedIds = selectedFiles.map(file => file.id);
  function setSelectedIds(change: number[] | ((previous: number[]) => number[])) {
    setSelectedFiles(previous => {
      const byId = new Map([...previous, ...files].map(file => [file.id, file]));
      const ids = typeof change === 'function' ? change(previous.map(file => file.id)) : change;
      return ids.flatMap(id => byId.get(id) ?? []);
    });
  }
  const [pendingCleanupIds, setPendingCleanupIds] = useState<number[] | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [indexClearPreview, setIndexClearPreview] = useState<FileIndexClearPreviewView | null>(null);
  const [indexClearConfirming, setIndexClearConfirming] = useState(false); const [indexClearPhrase, setIndexClearPhrase] = useState('');
  const [clearingIndex, setClearingIndex] = useState(false);
  const [loadingChanges, setLoadingChanges] = useState(false);
  const [error, setError] = useState('');
  const {feedback,setMessage} = useSuccessFeedback();
  const searchRequest = useRef(0);

  const refreshLatestScan=async()=>{
    if(!api.getLatestFileScan)return;const request=++latestScanRequest.current;
    try {
      const next = await api.getLatestFileScan();
      if (request !== latestScanRequest.current) return;
      if (mock) setLatestScan(next);
      else if (next) publishSuccessfulFileScan(api, next);
      metadataSuccess('最近扫描记录');
    }
    catch(reason){if(request===latestScanRequest.current)metadataFailure('最近扫描记录',reason);}
  };

  const loadChunks = async (values:typeof initialFilters, scope:PdfNavigationScope, through:number) => {
    const results=await Promise.all(Array.from({length:through},(_,index)=>{
      const input=searchInput(values,index+1,scope,pageSize);
      return plannerQueryCache.fetch(queryKey('pdf:list',{cacheScope,...input}),()=>api.searchPdfFiles(input));
    }));
    return {items:[...new Map(results.flatMap(result=>result.items).map(item=>[item.id,item])).values()],total:results.at(-1)?.total??0,page:through};
  };
  const search = async (values = latestSearch.current.values, requestedPage = 1, scope = latestSearch.current.scope, updateCounts = true) => {
    const key=queryKey('pdf:scope',{cacheScope,values,scope});
    currentQueryKey.current=key; loadingMore.current=false; setLoadingAdditional(false); exhaustedQuery.current=null; setLoadMoreError('');
    latestSearch.current = { values, scope, page: requestedPage };
    const request = ++searchRequest.current; setLoading(!plannerQueryCache.get(queryKey('pdf:list',{cacheScope,...searchInput(values,1,scope,pageSize)})));setError('');
    try {
      const result = await loadChunks(values,scope,requestedPage);
      if (request !== searchRequest.current) {
        if (updateCounts && latestSearch.current.values === values) void refreshNavigation(values);
        return;
      }
      setFiles(result.items); setSelectedFiles(current => { const latest = new Map(result.items.map(file => [file.id, file])); return current.map(file => latest.get(file.id) ?? file); }); setTotal(result.total); latestSearch.current.page=result.page;
      if (updateCounts) void refreshNavigation(values);
    } catch (reason) {if(request===searchRequest.current)setError(reason instanceof Error?reason.message:'PDF 文件加载失败');}
    finally {if(request===searchRequest.current)setLoading(false);}
  };
  const loadMore = async () => {
    if (loading||loadingMore.current||files.length>=total||exhaustedQuery.current===currentQueryKey.current) return;
    loadingMore.current=true;setLoadingAdditional(true);setLoadMoreError('');const request=searchRequest.current;const key=currentQueryKey.current;
    const latest=latestSearch.current;const next=latest.page+1;const input=searchInput(latest.values,next,latest.scope,pageSize);
    try {
      const result=await plannerQueryCache.fetch(queryKey('pdf:list',{cacheScope,...input}),()=>api.searchPdfFiles(input));
      if(request!==searchRequest.current||key!==currentQueryKey.current)return;
      const newIds=result.items.filter(item=>!files.some(existing=>existing.id===item.id));
      if(result.page!==next||newIds.length===0)exhaustedQuery.current=key;
      setFiles(current=>[...new Map([...current,...result.items].map(item=>[item.id,item])).values()]);
      setTotal(result.total);latestSearch.current.page=result.page;
    } catch(reason){if(request===searchRequest.current)setLoadMoreError(reason instanceof Error?reason.message:'更多文件加载失败');}
    finally{if(request===searchRequest.current){loadingMore.current=false;setLoadingAdditional(false);}}
  };

  useEffect(() => {
    if (!active) return;
    let live = true;
    loadingMore.current = false;
    setLoadingAdditional(false);
    const request = ++searchRequest.current; setLoading(true); setError('');
    void refreshNavigation();
    void refreshMetadata();
    if (mock) void refreshLatestScan();
    currentQueryKey.current=queryKey('pdf:scope',{cacheScope,values:latestSearch.current.values,scope:latestSearch.current.scope});
    void loadChunks(latestSearch.current.values,latestSearch.current.scope,latestSearch.current.page).then(result => {
      if (!live || request !== searchRequest.current) return;
      setFiles(result.items); setTotal(result.total);
    }).catch(reason => { if (live && request === searchRequest.current) setError(reason instanceof Error ? reason.message : 'PDF 文件中心加载失败'); })
      .finally(() => { if (live && request === searchRequest.current) setLoading(false); });
    return () => { live = false; searchRequest.current++; navigationRequest.current++; metadataRequest.current++; latestScanRequest.current++; };
  }, [api, active]);

  useSuccessfulFileScan(api, active && !mock, scan => {
    const current = latestSearch.current;
    latestKnownScanId.current = scan.id;
    setLatestScan(scan);
    changesRequest.current++;
    setScanChanges(null);
    setLoadingChanges(false);
    if (showChanges) void readScanChanges(scan.id);
    metadataSuccess('最近扫描记录');
    void search(current.values, current.page, current.scope);
    void refreshMetadata();
  });

  useEffect(() => {
    if (!active || processedTarget.current === JSON.stringify(initialTarget)) return;
    processedTarget.current = JSON.stringify(initialTarget);
    const scope = targetScope(initialTarget); const values = {...initialFilters, keyword:initialTarget?.fullCode ?? ''};
    setFilters(values); setNavigationScope(scope); resetListSelection(); void search(values, 1, scope);
  }, [initialTarget, active]);

  useEffect(() => {
    const refresh = () => { if (!active || localMutation.current > 0) return; plannerQueryCache.invalidate('pdf:'); void search(latestSearch.current.values, latestSearch.current.page, latestSearch.current.scope); };
    window.addEventListener('planner:data-changed', refresh);
    return () => window.removeEventListener('planner:data-changed', refresh);
  }, [api, pageSize, active]);

  const observePresence=async(id:number)=>{
    if(!api.getPdfFilePresence)return;const request=++presenceRequest.current;
    setPresenceFacts(current=>({...current,[id]:{...current[id],loading:true,error:undefined}}));
    try{const fact=await api.getPdfFilePresence(id);if(request===presenceRequest.current)setPresenceFacts(current=>({...current,[id]:{fact,loading:false}}));}
    catch(reason){if(request===presenceRequest.current)setPresenceFacts(current=>({...current,[id]:{...current[id],loading:false,error:reason instanceof Error?reason.message:'当前状态核实失败'}}));}
  };
  useEffect(()=>{if(expandedPathId!==null)void observePresence(expandedPathId);return()=>{presenceRequest.current++;};},[api,expandedPathId]);
  const hasProductScan = Boolean(api.packaging?.scanProduct);
  const currentCategory=navigationScope.kind==='category'?navigationScope.category:products.find(product=>product.id===navigationScope.productId)?.productCategory;
  const previewManagement = async (ids: number[], action: 'clear' | 'ignore' | 'restore') => {
    if (!api.previewPdfManagement) return;
    if(ids.length>500){setBulkManagement({ids:[...ids],action});return;}
    setManagementBusy(true); setError(''); setManagementPhrase('');
    try { setManagementPreview(await locally(() => api.previewPdfManagement!({ids, action}))); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '预览失败'); }
    finally { setManagementBusy(false); }
  };
  const applyManagement = async () => {
    if (!managementPreview || !api.applyPdfManagement) return;
    setManagementBusy(true); setError('');
    try { const result = await locally(() => api.applyPdfManagement!({ids:managementPreview.ids, action:managementPreview.action, fingerprint:managementPreview.fingerprint, confirmation:managementPhrase}));
      plannerQueryCache.invalidate('pdf:'); setManagementPreview(null); setSelectedIds([]);
      setMessage(`已处理 ${result.changed} 条 PDF，保留 ${result.blocked.length} 条受保护记录`);
      await Promise.all([search(latestSearch.current.values, latestSearch.current.page, latestSearch.current.scope),api.listMaterialBatches({}).then(setBatches)]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败'); }
    finally { setManagementBusy(false); }
  };
  const previewBatchDeletion = async (batch:MaterialBatchView) => {
    if (!api.previewMaterialBatchDeletion) return;
    setManagementBusy(true);setError('');setMessage('');
    try {setBatchDeletionError('');setBatchDeletion(await api.previewMaterialBatchDeletion(batch.id));}
    catch(reason){setError(reason instanceof Error?reason.message:'批次预检失败');}
    finally{setManagementBusy(false);}
  };
  const confirmBatchDeletion = async () => {
    if (!batchDeletion?.allowed || !api.deleteMaterialBatch) return;
    setManagementBusy(true);setError('');
    try {
      await locally(()=>api.deleteMaterialBatch!(batchDeletion.id,{fingerprint:batchDeletion.fingerprint,confirmation:'删除批次'}));
      plannerQueryCache.invalidate('pdf:');
      const current=latestSearch.current;
      const nextValues=current.values.materialBatchId===String(batchDeletion.id)?{...current.values,materialBatchId:''}:current.values;
      setFilters(values=>values.materialBatchId===String(batchDeletion.id)?{...values,materialBatchId:''}:values);
      const nextScope:PdfNavigationScope=current.scope.kind==='batch'&&current.scope.batchId===batchDeletion.id
        ? current.scope.productId?{kind:'product',productId:current.scope.productId}:{kind:'all'}:current.scope;
      setBatchDeletion(null);setNavigationScope(nextScope);
      if(nextScope!==current.scope)setSelectedIds([]);
      setMessage('已删除批次记录');
      setBatches(await api.listMaterialBatches({}));
      await search(nextValues,nextScope===current.scope?current.page:1,nextScope);await refreshNavigation(nextValues);
    } catch(reason){
      setBatchDeletionError(reason instanceof Error?reason.message:'删除批次失败');
      if(reason && typeof reason==='object' && 'code' in reason && reason.code==='PDF_PREVIEW_STALE' && api.previewMaterialBatchDeletion){
        setBatchDeletion({...batchDeletion,allowed:false});
        try {
          setBatchDeletion(await api.previewMaterialBatchDeletion(batchDeletion.id));
          setBatchDeletionError('批次已变化，已重新检查。请核对后再次确认。');
        } catch(previewError){setBatchDeletionError(previewError instanceof Error?previewError.message:'重新检查批次失败');}
      }
    }
    finally{setManagementBusy(false);}
  };
  const saveBatchName = async () => {
    if (!renameBatch || !api.renameMaterialBatch) return;
    setManagementBusy(true); setError('');
    try { await locally(() => api.renameMaterialBatch!(renameBatch.id, {displayName:batchName,revision:renameBatch.displayRevision}));
      plannerQueryCache.invalidate('pdf:'); setBatches(await api.listMaterialBatches({})); setRenameBatch(null);
      await search(latestSearch.current.values, latestSearch.current.page, latestSearch.current.scope);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '改名失败'); }
    finally { setManagementBusy(false); }
  };

  const saveRoot = async () => {
    if (!rootInput.trim()) return; setSaving(true); setError(''); setMessage('');
    try { const saved = await api.updateWorkspaceSettings(rootInput.trim()); setSettings(saved); setRootInput(saved.workspaceRoot ?? rootInput);
      setMessage('资料根目录已保存');
      if (detailsMode === 'root-setup') {
        setDetailsMode('closed');
        keywordRef.current?.focus();
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : '资料根目录保存失败'); }
    finally { setSaving(false); }
  };
  const scan = async (productId?:number,category?:string) => {
    if(scanInFlight.current)return;scanInFlight.current=true;
    setScanRetry(null);
    setRequestedScan(category ? 'category' : productId ? 'product' : 'workspace'); setError(''); setMessage('');setScanIncomplete(false);
    try {
      const result = await locally(() => category && api.packaging?.scanCategory
        ? api.packaging.scanCategory(category)
        : productId && api.packaging?.scanProduct ? api.packaging.scanProduct(productId) : api.scanPdfFiles());
      if (result.scanId >= (latestKnownScanId.current ?? 0) || mock) setSummary(result);
      publishSuccessfulFileScan(api, scanRunFromSummary(result));
      if (mock) {
        plannerQueryCache.invalidate('pdf:');
        const current = latestSearch.current;
        await Promise.all([search(current.values, current.page, current.scope), refreshMetadata()]);
      }
      setMessage(category ? '当前类别扫描完成' : productId ? '当前型号扫描完成' : '资料库扫描完成');
    }
    catch (reason) {
      setScanIncomplete(true);
      setError(`扫描未完成：${reason instanceof Error ? reason.message : '资料库扫描失败'}`);
      if (readOwnedScan) {
        setScanRetry({ productId, category });
        ownedScan.refresh();
      }
    } finally {
      setRequestedScan(null);
      scanInFlight.current = false;
    }
  };
  const cancelScan = async (taskId: string) => {
    setCancellingScan(true);
    try { await api.cancelLocalTask(taskId); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '扫描取消未受理'); }
    finally { ownedScan.refresh(); setCancellingScan(false); }
  };
  const readScanChanges = async (scanId: number) => {
    const request = ++changesRequest.current;
    setLoadingChanges(true);
    try {
      const changes = await api.getFileScanChanges(scanId);
      if (request === changesRequest.current) setScanChanges(changes);
    } catch (reason) {
      if (request === changesRequest.current) setError(reason instanceof Error ? reason.message : '扫描变化加载失败');
    } finally {
      if (request === changesRequest.current) setLoadingChanges(false);
    }
  };
  const viewChanges = () => {
    if (!currentScan) return;
    setShowChanges(!showChanges);
    if (!showChanges && scanChanges?.scan.id !== currentScan.id) void readScanChanges(currentScan.id);
  };
  const resetListSelection = () => {
    setSelectedIds([]);
    setExpandedPathId(null);
    setPathCopyFailed(false);
  };
  const applyFilters = (values: typeof initialFilters) => {
    if (values.modifiedFrom && values.modifiedTo && values.modifiedFrom > values.modifiedTo) {
      setError('文件变更日期的结束日期不能早于开始日期');
      return;
    }
    setExpandedPathId(null);
    setFiles([]);
    setFilters(values);
    void search(values, 1);
  };
  const submit = (event: FormEvent) => { event.preventDefault();applyFilters(filters); };
  const setFilter = (key: keyof typeof filters, value: string) => applyFilters({...filters,[key]:value});
  const managementAvailable = Boolean(api.previewPdfManagement) || classificationAvailable;
  const selectableFiles = managementAvailable ? files : files.filter(file => !file.isPresent);
  const selectAllLabel = managementAvailable ? '全选已加载文件' : '全选已加载缺失记录';
  const refreshList = () => {
    plannerQueryCache.invalidate('pdf:');
    const {values, page, scope} = latestSearch.current;
    void search(values, page, scope);
    void refreshMetadata();
  };
  const toggleDetail = (id:number) => { setPathCopyFailed(false); setExpandedPathId(current=>current===id?null:id); };
  const toggleSelection = (id: number) => setSelectedIds((current) => current.includes(id)
    ? current.filter((selected) => selected !== id) : [...current, id]);
  const requestCleanup = (ids: number[]) => {
    if (!ids.length) return;
    setError(''); setMessage(''); setPendingCleanupIds([...new Set(ids)]);
  };
  const confirmCleanup = async () => {
    if (!pendingCleanupIds) return;
    const ids = pendingCleanupIds; setCleaning(true); setError('');
    try {
      const result = await locally(() => api.cleanupPdfFiles(ids)); plannerQueryCache.invalidate('pdf:');
      setSelectedIds((current) => current.filter((id) => !ids.includes(id)));
      setPendingCleanupIds(null); setMessage(`已清理 ${result.cleaned} 条缺失 PDF 索引记录`);
      await search(latestSearch.current.values, latestSearch.current.page, latestSearch.current.scope);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'PDF 索引清理失败'); }
    finally { setCleaning(false); }
  };
  const requestIndexClear = async () => {
    setError(''); setMessage(''); setClearingIndex(true);
    try { setIndexClearPreview(await api.getFileIndexClearPreview()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '清空资料库索引信息加载失败'); }
    finally { setClearingIndex(false); }
  };
  const cancelIndexClear = () => { if (!clearingIndex) { setIndexClearPreview(null); setIndexClearConfirming(false); setIndexClearPhrase(''); } };
  const refreshAfterIndexClear = async (nextFilters: typeof filters) => {
    latestSearch.current = {values: nextFilters, scope: {kind:'all'}, page:1};
    const request = ++searchRequest.current; setLoading(true);
    try {
      const [result, batchItems] = await Promise.all([
        api.searchPdfFiles(searchInput(nextFilters, 1, {kind: 'all'}, pageSize)), api.listMaterialBatches({}),
      ]);
      if (request !== searchRequest.current) return;
      setFiles(result.items); setTotal(result.total); setBatches(batchItems);
    } catch (reason) {
      if (request === searchRequest.current) {
        const detail = reason instanceof Error ? reason.message : '请重新加载列表';
        setError(`索引已清空，但列表刷新失败：${detail}`);
      }
    } finally { if (request === searchRequest.current) setLoading(false); }
  };
  const confirmIndexClear = async () => {
    if (indexClearPhrase !== '清空资料库索引') return;
    setClearingIndex(true); setError('');
    try {
      plannerQueryCache.invalidate('pdf:');
      const result = await locally(() => api.clearFileIndex(indexClearPhrase)); plannerQueryCache.invalidate('pdf:');
      const nextFilters = { ...filters,materialBatchId:'' }; setNavigationScope({kind:'all'});
      setIndexClearPreview(null); setIndexClearConfirming(false); setIndexClearPhrase(''); setSelectedIds([]); setPendingCleanupIds(null);
      setExpandedPathId(null);
      setFilters(nextFilters);
      setFiles([]); setTotal(0); setBatches([]); setUsageBatches([]);
      changesRequest.current++; setLoadingChanges(false);
      setSummary(null);setLatestScan(null); ownedScan.refresh(); setScanChanges(null); setShowChanges(false);setScanIncomplete(false);
      setMessage(`已清空 ${result.pdfFiles} 条 PDF 索引、${result.qrCodeFiles} 条二维码索引、${result.materialBatches} 个资料批次、${result.scanChanges} 条扫描变化和 ${result.scanRuns} 次扫描记录`);
      await refreshAfterIndexClear(nextFilters); void refreshNavigation(nextFilters);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '清空资料库索引失败'); }
    finally { setClearingIndex(false); }
  };
  const openLocation = async (id: number) => {
    setError(''); setMessage('');
    if (mock) { setMessage('Mock：文件定位已隔离，不访问桌面或磁盘文件。'); return; }
    const result = await openIndexedPdfLocation(id);
    if (!result.ok) setError(result.error?.message ?? '打开文件位置失败');
  };

  const copyPath = async (file: PdfFileView) => {
    try {
      await navigator.clipboard.writeText(file.relativePath);
      setPathCopyFailed(false);
      setMessage('已复制');
    } catch {
      setMessage('');
      setPathCopyFailed(true);
      setExpandedPathId(file.id);
    }
  };
  const canOpenFile = (file: PdfFileView) => {
    const observed = presenceFacts[file.id]?.fact;
    return observed ? observed.status === 'present' || observed.status === 'index-stale' : file.isPresent;
  };
  const openPreview = (file: PdfFileView) => {
    if (!canOpenFile(file)) return;
    if (mock) setMessage('Mock：PDF 预览已隔离，不读取磁盘文件。');
    else setReaderFile(file);
  };
  const tableId = navigationScope.productId ? 'pdf-files-model' : 'pdf-files';
  const listRows = useMemo(() => groupPdfFiles(files).flatMap(group => group.files), [files]);
  const excludableIds=selectedFiles.filter(file=>!file.managementState||file.managementState==='included').map(file=>file.id);
  const restorableIds=selectedFiles.filter(file=>file.managementState==='ignored'||file.managementState==='needs_review').map(file=>file.id);
  const reorderCatalog = async (move: import('../../core/products/product-order').ProductOrderMove) => {
    try {
      await api.saveProductCatalogOrder!(move);
      setProducts(await api.listProducts({status:'all'}));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存产品排序失败');
      try { setProducts(await api.listProducts({status:'all'})); } catch { /* Keep the last visible order. */ }
    }
  };
  const navigation = ({collapseControl}: {collapseControl: ReactNode}) => <PdfProductBatchNavigation onReorder={!mock && api.saveProductCatalogOrder ? reorderCatalog : undefined} collapseControl={collapseControl} products={products} onDeleteBatch={api.previewMaterialBatchDeletion && api.deleteMaterialBatch ? batch=>void previewBatchDeletion(batch):undefined} onRenameBatch={api.renameMaterialBatch ? batch => {setRenameBatch(batch);setBatchName(batch.name);} : undefined} batches={batches} counts={navigationCounts} usageBatches={usageBatches} scope={navigationScope}
    onSelect={scope => { setNavigationScope(scope); setExpandedPathId(null); setPathCopyFailed(false); setError(''); setMessage('');
      const input = searchInput(latestSearch.current.values, 1, scope, pageSize);
      const cached = plannerQueryCache.get<Awaited<ReturnType<typeof api.searchPdfFiles>>>(queryKey('pdf:list',{cacheScope,...input}));
      setFiles(cached?.items ?? []); setTotal(cached?.total ?? 0);
      void search(latestSearch.current.values, 1, scope, false); }}
    filters={null} />;
  const batchOptions = (id:string) => batches.filter(batch => id && (navigationCounts?.batchProducts
    ? navigationCounts.batchProducts.some(pair=>pair.materialBatchId===batch.id && pair.productId===Number(id))
    : batch.productId===Number(id)));
  const filterPanel=<form className="filter-bar files-filter" onSubmit={submit}>
      <label><span>匹配状态</span><select aria-label="匹配状态" value={filters.matchStatus} onChange={(event) => setFilter('matchStatus', event.target.value)}>
        <option value="">全部</option><option value="matched">已匹配</option><option value="pending">待确认</option><option value="unmatched">未匹配</option><option value="conflict">冲突</option></select></label>
      <label><span>转曲类型</span><select aria-label="转曲类型" value={filters.conversionType} onChange={(event) => setFilter('conversionType', event.target.value)}>
        <option value="">全部</option><option value="source">转曲前</option><option value="outlined">转曲后</option></select></label>
      <label><span>存在状态</span><select aria-label="存在状态" value={filters.presence} onChange={(event) => setFilter('presence', event.target.value)}>
        <option value="present">当前存在</option><option value="missing">已缺失</option><option value="all">全部</option></select></label>
      <label><span>纳入范围</span><select aria-label="纳入范围" value={filters.managementState} onChange={event => setFilter('managementState', event.target.value)}><option value="included">正常纳入</option><option value="ignored">暂不纳入</option><option value="needs_review">内容变化待复核</option><option value="all">全部索引</option></select></label>
      <label><span>产品类目</span><select aria-label="产品类目" value={filters.category} onChange={event=>{
        const category = event.target.value;
        const keep = !category || products.some(p=>String(p.id)===filters.modelId && p.productCategory===category);
        applyFilters({...filters,category,modelId:keep?filters.modelId:'',materialBatchId:keep?filters.materialBatchId:''});
      }}><option value="">全部类目</option>{[...new Set(products.map(p=>p.productCategory).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></label>
      <label><span>产品型号</span><select aria-label="产品型号" value={filters.modelId} onChange={event=>{
        const modelId = event.target.value;
        applyFilters({...filters,modelId,materialBatchId:batchOptions(modelId).some(b=>String(b.id)===filters.materialBatchId)?filters.materialBatchId:''});
      }}><option value="">全部型号</option>{products.filter(p=>!filters.category||p.productCategory===filters.category).map(p=><option key={p.id} value={p.id}>{p.model}</option>)}</select></label>
      <label><span>资料批次</span><select aria-label="资料批次筛选" value={filters.materialBatchId} onChange={event=>setFilter('materialBatchId',event.target.value)}><option value="">全部批次</option>{batchOptions(filters.modelId).map(batch=><option key={batch.id} value={batch.id}>{batch.model?`${batch.model} · `:''}{batch.displayName??materialBatchLabel(batch.name)}</option>)}</select></label>
      <label><span>文件变更日期从</span><input type="date" aria-label="文件变更日期从" max={filters.modifiedTo||undefined} value={filters.modifiedFrom} onChange={event=>setFilter('modifiedFrom',event.target.value)}/></label>
      <label><span>文件变更日期至</span><input type="date" aria-label="文件变更日期至" min={filters.modifiedFrom||undefined} value={filters.modifiedTo} onChange={event=>setFilter('modifiedTo',event.target.value)}/></label>
      <button className="secondary-button files-clear-filters" type="button" onClick={() => applyFilters({...initialFilters, keyword: filters.keyword})}><RotateCcw size={15} aria-hidden="true" /> 清除筛选</button>
    </form>;
  const scanFailed = ownedScan.error || scanProgress.error || visibleExecution?.status==='failed' || scanProgress.task?.status==='failed';
  const scanLabel = scanFailed ? '扫描异常' : taskActive||scanning ? '扫描进行中' : visibleExecution ? scanExecutionLabel(visibleExecution) : scanProgress.task?.status==='completed'?'扫描已完成':'扫描状态';
  if(readerFile) return <Suspense fallback={<p role="status">正在加载阅读器…</p>}><PdfReader file={readerFile} onClose={()=>setReaderFile(null)}/></Suspense>;
  return <section className="page-surface page-enter files-page">
    <div className="page-sticky-controls"><PageHeader title="PDF 文件中心" description="按产品与资料批次管理 PDF 文件。">
      <span className="record-count" title="按所选导航和列表筛选统计">当前列表：{total} 条索引</span>
    </PageHeader>
    <div className="files-scan-toolbar">
      <span className="files-navigation-anchor" ref={setNavigationAnchor}/>
      <FolderOpen size={16}/><b className="pdf-library-name">{settings.workspaceRoot?.split(/[\\/]/).filter(Boolean).at(-1) || '资料库'}</b>
      <span className="files-root-path" title={settings.workspaceRoot ?? ''}>{settings.workspaceRoot ?? '尚未设置资料根目录'}</span>
      <span title="按目录筛选条件统计">目录索引 {navigationCounts?.total ?? '—'}</span>
      <span title="按目录筛选条件统计">目录未匹配 {unmatchedCount ?? '—'}</span>
      <button type="button" className="secondary-button files-tool-icon" popoverTarget="pdf-scan-status" aria-label={scanLabel} title={scanLabel}>
        {scanFailed?<CircleAlert className="pdf-scan-error" size={18}/>:taskActive||scanning?<LoaderCircle size={18}/>:<CircleCheck size={18}/>}
      </button>
      <div id="pdf-scan-status" popover="auto" className="pdf-scan-popover">
        {!visibleExecution && !scanProgress.task && !scanning && !scanFailed && <p>暂无扫描任务</p>}
    {ownedScan.error && <p role="alert">扫描状态未知：{ownedScan.error} <button type="button" onClick={ownedScan.refresh}>重试</button></p>}
    {visibleExecution && <section className="scan-comparison" role="status" aria-label="扫描任务进度">
      <strong>{scanExecutionLabel(visibleExecution)}</strong>
      <span>范围：{visibleExecution.scope.kind === 'workspace' ? '整个资料库' : visibleExecution.scope.productDirectories.join('、')
        || (visibleExecution.category ?? (visibleExecution.productId ? `型号 #${visibleExecution.productId}` : '正在检查目录'))}</span>
      <span>开始：{new Date(visibleExecution.startedAt).toLocaleString()}</span>
      {ownedScan.status?.active && <span>{scanExecutionProgress(visibleExecution)}</span>}
      {visibleExecution.status === 'running' && visibleExecution.taskId &&
        <button type="button" disabled={cancellingScan} onClick={() => void cancelScan(visibleExecution.taskId!)}>取消扫描</button>}
      {visibleExecution.status === 'failed' && <span>{visibleExecution.error} · 上次成功索引保留</span>}
      {visibleExecution.result && <span>扫描记录 #{visibleExecution.result.scanId} · 新增 {visibleExecution.result.comparison.added} · 更新 {visibleExecution.result.comparison.changed} · 未变化 {visibleExecution.result.comparison.unchanged} · 移动 {visibleExecution.result.comparison.moved}</span>}
    </section>}
    {scanProgress.error && <p role="alert">扫描状态获取失败：{scanProgress.error} <button type="button" onClick={scanProgress.refresh}>重试</button></p>}
    {scanProgress.task && (!scanning || taskActive) && <section className="scan-comparison" role="status" aria-label="扫描任务进度">
      <strong>{({workspace_scan:'资料库',product_scan:'当前型号',category_scan:'当前类别'} as Record<string,string>)[scanProgress.task.kind]}扫描：{({queued:'等待开始',running:'进行中',finalizing:'写入结果',completed:'已完成',failed:'失败',cancelled:'已取消'} as Record<string,string>)[scanProgress.task.status]}</strong>
      <span>{({preparing:'准备目录',traversing:'遍历文件',reading:'读取信息',comparing:'准备比对索引',writing:'比对并写入结果',finalizing:'比对并写入结果'} as Record<string,string>)[scanProgress.task.progress.phase]??scanProgress.task.progress.message}</span>
      {taskActive && <span>已处理 {scanProgress.task.progress.processed}{scanProgress.task.progress.total!==null?` / ${scanProgress.task.progress.total}${scanProgress.task.progress.total>0?`（${Math.floor(scanProgress.task.progress.processed/scanProgress.task.progress.total*100)}%）`:''}`:''}</span>}
      {scanProgress.task.status==='completed' && !!(scanProgress.task.result as PdfScanSummaryView|undefined)?.comparison && <span>新增 {(scanProgress.task.result as PdfScanSummaryView).comparison.added} · 更新 {(scanProgress.task.result as PdfScanSummaryView).comparison.changed} · 未变化 {(scanProgress.task.result as PdfScanSummaryView).comparison.unchanged} · 移动 {(scanProgress.task.result as PdfScanSummaryView).comparison.moved} · 跳过数量未统计 · 失败/不可访问 0</span>}
      {scanProgress.task.status==='failed' && <span>{scanProgress.task.error?.message??'扫描失败'}；文件失败及不可访问数量未确定，上次索引保留。</span>}
    </section>}
    {mock && scanning && <section className="scan-comparison" role="status"><span>正在模拟扫描 · 仅处理内存样例，不读取文件</span><button type="button" className="secondary-button" onClick={() => void api.listLocalTasks().then(tasks => { const task = tasks.find(item => item.status === 'running'); if (task) return api.cancelLocalTask(task.id); }).catch(reason => setError(String(reason)))}>取消模拟扫描</button></section>}

      </div>
      <button className="secondary-button files-tool-icon" type="button" title="详细信息" aria-label="详细信息" aria-expanded={showScanDetails} onClick={() => setDetailsMode(showScanDetails ? 'closed' : 'details')}><Info size={17}/></button>
      <button className="secondary-button files-tool-icon" type="button" title="恢复默认表格布局" aria-label="恢复默认表格布局" onClick={() => {resetTableLayouts('pdf-files'); resetTableLayouts('pdf-files-model'); window.dispatchEvent(new Event('module-workspace:reset-layout'));}}><Columns2 size={17}/></button>
      <div className="files-scan-actions" role="group" aria-label="扫描范围">
        {hasProductScan && <button className={navigationScope.productId ? 'primary-button' : 'secondary-button'} type="button" disabled={scanUnavailable || !navigationScope.productId} title={products.find(product => product.id === navigationScope.productId)?.model} onClick={() => void scan(navigationScope.productId)}>{requestedScan === 'product' ? '正在扫描所选型号…' : '扫描当前型号'}</button>}
        {api.packaging?.scanCategory && <button className={navigationScope.productId && hasProductScan ? 'secondary-button' : 'primary-button'} type="button" disabled={scanUnavailable || !currentCategory} title={currentCategory} onClick={() => void scan(undefined, currentCategory)}>{requestedScan === 'category' ? '正在扫描所选类别…' : '扫描当前类别'}</button>}
        <button className="secondary-button" type="button" disabled={scanUnavailable} onClick={() => void scan()}>{requestedScan === 'workspace' ? (readOwnedScan && !taskActive ? '正在请求扫描…' : '扫描中…') : '扫描资料库'}</button>
      </div>
    </div></div>
    <details className="files-scan-details" open={showScanDetails}>
    <section className="workspace-strip" aria-label="资料根目录设置">
      <label><span>资料根目录</span><input ref={rootInputRef} aria-label="资料根目录" value={rootInput} disabled={saving || scanning}
        placeholder="请输入本机资料库目录" onChange={(event) => { setRootInput(event.target.value); setMessage(''); setError(''); }} /></label>
      <button className="secondary-button" type="button" disabled={saving || scanning || !rootInput.trim()} onClick={() => void saveRoot()}>{saving ? '保存中…' : '保存根目录'}</button>
    </section>
    {currentSummary?.lifecycle && <details><summary>生命周期扫描诊断 · #{currentSummary.scanId}</summary>
      <p>发现批次 {currentSummary.lifecycle.discovered} · 已识别 {currentSummary.lifecycle.recognized} · 产品归属明确 {currentSummary.lifecycle.productResolved} · 路径已登记 {currentSummary.lifecycle.registered}</p>
      <p>有效定稿 {currentSummary.lifecycle.outlined} · 外观已确认 {currentSummary.lifecycle.appearanceConfirmed} · 外观待确认 {currentSummary.lifecycle.appearancePending}</p>
      <p>新增快照 {currentSummary.lifecycle.newSnapshots} · 新增基线 {currentSummary.lifecycle.newBaselines} · 新增时间轴事件 {currentSummary.lifecycle.newEvents}</p>
      {currentSummary.lifecycle.emptyCandidates?.map(batch => <p key={batch.id}>{batch.path} <button type="button" className="secondary-button" disabled={scanning || !api.confirmEmptyBatch} onClick={async()=>{
        if (!api.confirmEmptyBatch || !window.confirm(`确认「${batch.path}」已结案且确实为空？重新扫描核实后，系统可停用上一批次的物料。`)) return;
        try {
          const result = await api.confirmEmptyBatch(currentSummary.scanId,batch.id);
          setSummary(result);
          publishSuccessfulFileScan(api,scanRunFromSummary(result));
        } catch (reason) { setError(reason instanceof Error ? reason.message : '空批次确认失败'); }
      }}>确认空批次已结案</button></p>)}
      {Object.entries(currentSummary.lifecycle.reasons).map(([reason,count])=><p key={reason}>{reason} · {count}</p>)}
    </details>}
    {currentScan && <>
      <section className="scan-summary" aria-label="当前资料库状态"><strong>{scanIncomplete?'上次完成扫描统计':productScan?'产品范围索引统计':'当前索引统计'}</strong><span>{currentScan.currentTotal} {productScan?'个所选产品范围 PDF 索引':mock ? '个索引文件（PDF / 二维码）' : '个本次扫描 PDF 索引'}</span><span className="files-stat-scope">{scanScopeLabel(currentScan.scope)}</span>
        {currentSummary&&<>
        <span className="files-stat-scope">PDF：{currentSummary.total} 个{productScan?'所选产品范围扫描文件':'本次扫描文件'}</span>
        <span>{currentSummary.matched} 已匹配</span><span>{currentSummary.pending} 待确认</span>
        <span>{currentSummary.historicalRegistered} 个历史图号已登记</span><span>{currentSummary.unmatched} 未匹配</span>
        <span>{currentSummary.conflict} 冲突</span><span>{currentSummary.source} 转曲前</span><span>{currentSummary.outlined} 转曲后</span></>}</section>
      <section className="scan-comparison" aria-label="与上一次扫描相比"><div><strong>{productScan?'本次产品范围变化（PDF）':mock ? '本次扫描变化（PDF / 二维码）' : '本次扫描变化（PDF）'}</strong>
        <span>{currentScan.added} 新增</span><span>{currentScan.missing} 确认缺失</span>
        <span>{currentScan.moved} 路径变化</span><span>{currentScan.changed} 内容变化</span>
        <span>{currentScan.unchanged} 无变化</span>{currentSummary&&<span>0 扫描失败</span>}</div>
        <button className="text-button" type="button" disabled={loadingChanges} aria-expanded={showChanges}
          aria-controls="scan-change-details" onClick={() => void viewChanges()}>{loadingChanges ? '加载变化中…' : showChanges ? '收起本次变化' : '查看本次变化'}</button></section>
      {showChanges && scanChanges?.scan.id === currentScan.id && <section id="scan-change-details" className="scan-change-details" aria-label="本次扫描变化详情">
        <p className="files-stat-scope">{scanScopeLabel((scanChanges.scan as FileScanRunView).scope??currentScan.scope,'变化范围')}</p>
        {([['新增', scanChanges.changes.added], ['删除/缺失', scanChanges.changes.missing], ['变化', scanChanges.changes.changed]] as const)
          .map(([label, items]) => <div className="scan-change-group" key={label}><strong>{label}</strong>
            {items.length ? <ul>{items.map((item) => <li key={`${label}-${item.id}`}><span>{item.indexKind === 'qr' ? '二维码' : 'PDF'} · {displayFileName(item.fileName)}</span><small className="mono">{item.relativePath}{item.previousRelativePath ? ` ← ${item.previousRelativePath}` : ''}</small></li>)}</ul>
              : <p className="muted-text">无</p>}</div>)}
      </section>}
    </>}

    </details>
    {metadataLoading&&<p role="status">加载 PDF 辅助资料…</p>}{Object.keys(metadataErrors).length>0&&<p role="alert" className="error-banner">PDF 辅助资料加载失败：{Object.entries(metadataErrors).map(([name,reason])=>`${name}：${reason}`).join("；")}<button type="button" onClick={()=>{void refreshMetadata();void refreshNavigation(latestSearch.current.values);void refreshLatestScan();}}>重试 PDF 辅助资料</button></p>}
    {error && <p className="error-banner" role="alert">{error}<button type="button" onClick={()=>void search()}>重新加载 PDF</button></p>}<SuccessFeedback feedback={feedback} dismiss={()=>setMessage('')}/>
    {scanIncomplete&&<p className="files-stat-scope" role="status">本次扫描未完成；新增、变化、确认缺失和失败文件数尚未确定。</p>}
    {scanRetry && <button type="button" disabled={scanUnavailable} onClick={() => void scan(scanRetry.productId, scanRetry.category)}>按原范围重试</button>}
    <ModuleWorkspace navigationAnchor={navigationAnchor} fileWorkspace resizable hideLayoutReset navigation={navigation} detailLabel="" onCloseDetail={() => {}}>
    <div className="pdf-command-row">
      <div className="pdf-search-field" role="search" aria-label="搜索当前 PDF 列表">
        <Search size={17} aria-hidden="true"/>
        <input ref={keywordRef} type="search" aria-label="文件关键词" placeholder="搜索文件名 / 图号" maxLength={500} value={filters.keyword} onChange={event => setFilter('keyword', event.target.value)} />
        {filters.keyword && <button type="button" aria-label="清除搜索" title="清除搜索" onClick={() => setFilter('keyword', '')}><X size={16}/></button>}
      </div>
      <button className="secondary-button files-tool-icon" title="筛选" aria-label="筛选" aria-expanded={drawer==='filters'} onClick={()=>setDrawer(drawer==='filters'?null:'filters')}><SlidersHorizontal size={18}/></button>
      <button className="secondary-button files-tool-icon" title="刷新列表" aria-label="刷新列表" disabled={loading} onClick={refreshList}><RefreshCw size={18}/></button>
    </div>
    <section className="file-cleanup-toolbar files-management-toolbar" aria-label="PDF 索引管理">
      <div className="files-selection-actions" role="group" aria-label="文件选择与归纳">
        <button aria-label={selectAllLabel} title={selectAllLabel} className="files-management-icon secondary-button" disabled={managementBusy || loading || cleaning || !selectableFiles.length} onClick={() => setSelectedIds(current => [...new Set([...current,...selectableFiles.map(file => file.id)])])}><ListChecks size={18} strokeWidth={1.8} aria-hidden="true" /></button>

        <button className="files-management-icon secondary-button" title="清空全部选择" aria-label="清空全部选择" disabled={!selectedIds.length || managementBusy} onClick={()=>setSelectedIds([])}><Square size={18}/></button>
        <span className="files-selection-count">已选 {selectedIds.length} 条</span><button aria-label="查看已选文件" title="查看已选文件" className="files-management-icon secondary-button" aria-expanded={drawer==='selection'} disabled={!selectedIds.length} onClick={()=>setDrawer('selection')}><PanelRightOpen size={18}/></button>
      </div>
      <div className="files-record-actions" role="group" aria-label="文件纳入与记录">
        <button aria-label="人工归纳" title="人工归纳" className="files-management-icon secondary-button" disabled={!classificationAvailable || managementBusy || !selectedIds.length} onClick={()=>setClassifying(true)}><FolderInput size={18} strokeWidth={1.8} aria-hidden="true" /></button>
        <button aria-label="排除所选文件" title="排除所选文件" className="files-management-icon secondary-button" disabled={!api.previewPdfManagement || managementBusy || !excludableIds.length} onClick={()=>void previewManagement(excludableIds,'ignore')}><EyeOff size={18} strokeWidth={1.8} aria-hidden="true" /></button>
        <button aria-label="恢复所选文件" title="恢复所选文件" className="files-management-icon secondary-button" disabled={!api.previewPdfManagement || managementBusy || !restorableIds.length} onClick={()=>void previewManagement(restorableIds,'restore')}><Undo2 size={18} strokeWidth={1.8} aria-hidden="true" /></button>
        <button aria-label="移除文件记录" title="移除文件记录" className="files-management-icon secondary-button files-remove-record" disabled={managementBusy || cleaning || !selectedIds.length || (managementAvailable && !api.previewPdfManagement)} onClick={()=>managementAvailable ? void previewManagement(selectedIds,'clear') : requestCleanup(selectedIds)}><Trash2 size={18} strokeWidth={1.8} aria-hidden="true" /></button>
      </div>
    </section>
    {drawer && <aside className="files-filter-overlay" aria-label={drawer==='filters'?'PDF 筛选':'已选文件'} onKeyDown={event=>{if(event.key==='Escape')setDrawer(null);}}>
      <header className="files-filter-heading"><h2>{drawer==='filters'?'文件筛选':`已选文件（${selectedIds.length}）`}</h2>
        <button className="secondary-button files-tool-icon" aria-label={drawer==='filters'?'切换到已选文件':'切换到文件筛选'} title={drawer==='filters'?'切换到已选文件':'切换到文件筛选'} onClick={()=>setDrawer(drawer==='filters'?'selection':'filters')}>{drawer==='filters'?<PanelRightOpen size={18}/>:<SlidersHorizontal size={18}/>}</button>
        <button className="secondary-button files-tool-icon" aria-label="关闭" title="关闭" onClick={()=>setDrawer(null)}><X size={18}/></button>
      </header>
      {drawer==='filters'?<>
        {filterPanel}
      </>:<>
        <ul className="pdf-selected-list">{selectedFiles.map(file=><li key={file.id}>
          <FileText size={17}/><span title={file.relativePath}><strong>{displayFileName(file.fileName)}</strong></span>
          <button className="files-tool-icon secondary-button" aria-label={`取消选择 ${file.fileName}`} title="取消选择此文件" disabled={managementBusy} onClick={()=>toggleSelection(file.id)}><X size={16}/></button>
        </li>)}</ul>
      </>}
    </aside>}
    {classifying && <PdfClassificationDialog api={{previewPdfClassification:input=>api.previewPdfClassification!(input),applyPdfClassification:input=>locally(()=>api.applyPdfClassification!(input))}} ids={selectedIds} products={products} batches={batches} onClose={()=>setClassifying(false)} onSaved={async (updated,conflictCount=0,progress)=>{
      plannerQueryCache.invalidate(); if(progress&&!progress.complete)setSelectedIds(current=>current.filter(id=>!progress.completedIds.includes(id)));else{setClassifying(false);setSelectedIds([]);} setMessage(`已归纳 ${updated} 条 PDF${conflictCount?`；${conflictCount} 条图号关联冲突保留原归属`:``}`);
      const resources=await Promise.allSettled([api.listProducts({status:'all'}),api.listMaterialBatches({}),api.getDrawingNavigation?.()]);
      const [productItems,batchItems,usage]=resources;
      if(productItems.status==='fulfilled')setProducts(productItems.value);
      if(batchItems.status==='fulfilled')setBatches(batchItems.value);
      if(usage.status==='fulfilled')setUsageBatches(usage.value?.batches??[]);
      await search(latestSearch.current.values,latestSearch.current.page,latestSearch.current.scope); await refreshNavigation(latestSearch.current.values);
      const failures=resources.flatMap(result=>result.status==='rejected'?[result.reason instanceof Error?result.reason.message:'目录刷新失败']:[]);
      if(failures.length)setError(`归纳已保存；${failures.join('；')}。可重新进入页面重试目录加载。`);
    }}/>}
    {bulkManagement&&<PdfBulkManagementDialog api={{previewPdfManagement:input=>locally(()=>api.previewPdfManagement!(input)),applyPdfManagement:input=>locally(()=>api.applyPdfManagement!(input))}} {...bulkManagement} onClose={()=>setBulkManagement(null)} onApplied={async result=>{
      plannerQueryCache.invalidate('pdf:');setSelectedIds(current=>current.filter(id=>!result.completedIds.includes(id)));
      setMessage(`已处理 ${result.changed} 条 PDF，保留 ${result.blocked} 条受保护记录`);
      await Promise.all([search(latestSearch.current.values,latestSearch.current.page,latestSearch.current.scope),refreshMetadata()]);
    }}/>}
    {managementPreview && <section className="file-cleanup-confirmation" role="dialog" aria-label="PDF 管理预览">
      <strong>{managementPreview.confirmation} · 可处理 {managementPreview.allowed} 条，保留 {managementPreview.blocked} 条</strong>
      <p>原始 PDF、二维码、批次身份、历史图号和既有业务引用保持保留。恢复纳入只更改纳入决定。</p>
      <ul>{managementPreview.entries.map(entry => <li key={entry.id}>{entry.relativePath}：{entry.reason ?? '可处理'}</li>)}</ul>
      <label>输入“{managementPreview.confirmation}”<input aria-label="PDF 管理确认短语" value={managementPhrase} onChange={event => setManagementPhrase(event.target.value)} /></label>
      <button className="secondary-button" disabled={managementBusy} onClick={() => setManagementPreview(null)}>取消</button>
      <button className="primary-button" disabled={managementBusy || managementPhrase !== managementPreview.confirmation || !managementPreview.allowed} onClick={() => void applyManagement()}>确认处理</button>
    </section>}
    {batchDeletion && <section className="file-cleanup-confirmation" role="dialog" aria-label="删除批次">
      <strong>删除批次“{batchDeletion.name}”</strong>
      <p>仅删除内部批次记录。磁盘文件和文件夹保持保留；目录内 PDF 再次被扫描时，会重新建立批次记录。</p>
      {batchDeletionError && <p role="alert">{batchDeletionError}</p>}
      {batchDeletion.reason && <p role="alert">{batchDeletion.reason}</p>}
      <button className="secondary-button" disabled={managementBusy} onClick={()=>setBatchDeletion(null)}>取消</button>
      <button className="secondary-button danger" disabled={managementBusy||!batchDeletion.allowed} onClick={()=>void confirmBatchDeletion()}>确认删除批次</button>
    </section>}
    {renameBatch && <section className="file-cleanup-confirmation" role="dialog" aria-label="批次显示名称">
      <strong>修改批次显示名称</strong><p title={renameBatch.relativePath}>{renameBatch.relativePath}</p>
      <input aria-label="批次显示名称" maxLength={200} value={batchName} onChange={event => setBatchName(event.target.value)} />
      <button className="secondary-button" disabled={managementBusy} onClick={() => setRenameBatch(null)}>取消</button>
      <button className="primary-button" disabled={managementBusy || !batchName.trim()} onClick={() => void saveBatchName()}>保存显示名称</button>
    </section>}
    {pendingCleanupIds && <section className="file-cleanup-confirmation" role="dialog" aria-label="确认清理 PDF 索引记录">
      <strong>请再次确认清理 {pendingCleanupIds.length} 条缺失 PDF 索引记录</strong>
      <p>此操作只清理数据库索引记录，不会删除磁盘文件，也不会释放历史图号。</p>
      <div><button className="secondary-button" type="button" disabled={cleaning} onClick={() => setPendingCleanupIds(null)}>取消</button>
        <button className="primary-button" type="button" disabled={cleaning} onClick={() => void confirmCleanup()}>{cleaning ? '清理中…' : '确认清理索引记录'}</button></div>
    </section>}
    {indexClearPreview && !indexClearConfirming && <section className="file-cleanup-confirmation" role="dialog" aria-label="确认清空资料库索引">
      <strong>清空资料库索引</strong>
      <p>资料根目录：{indexClearPreview.workspaceRoot ?? '未配置'}</p>
      <ul><li>PDF 索引：{indexClearPreview.counts.pdfFiles}</li><li>二维码索引：{indexClearPreview.counts.qrCodeFiles}</li><li>资料批次：{indexClearPreview.counts.materialBatches}</li>
        <li>扫描变化：{indexClearPreview.counts.scanChanges}</li><li>扫描记录：{indexClearPreview.counts.scanRuns}</li></ul>
      <p>不会删除 {indexClearPreview.workspaceRoot ?? '当前资料根目录'} 中的任何实际文件。</p>
      <div><button className="secondary-button" type="button" disabled={clearingIndex} onClick={cancelIndexClear}>取消</button>
        <button className="primary-button" type="button" disabled={clearingIndex} onClick={() => setIndexClearConfirming(true)}>继续</button></div>
    </section>}
    {indexClearPreview && indexClearConfirming && <section className="file-cleanup-confirmation" role="dialog" aria-label="最终确认清空资料库索引">
      <strong>请输入“清空资料库索引”以继续</strong>
      <p>不会删除 {indexClearPreview.workspaceRoot ?? '当前资料根目录'} 中的任何实际文件，也不会释放历史图号。</p>
      <label><span>确认短语</span><input aria-label="确认短语" value={indexClearPhrase} disabled={clearingIndex}
        onChange={(event) => setIndexClearPhrase(event.target.value)} /></label>
      <div><button className="secondary-button" type="button" disabled={clearingIndex} onClick={cancelIndexClear}>取消</button>
        <button className="primary-button" type="button" disabled={clearingIndex || indexClearPhrase !== '清空资料库索引'}
          onClick={() => void confirmIndexClear()}>{clearingIndex ? '清空中…' : '确认清空资料库索引'}</button></div>
    </section>}
    {!loading && !error && !metadataLoading && !Object.keys(metadataErrors).length && settingsLoaded && files.length === 0 && <EmptyState symbol="P" title={settings.configured ? navigationScope.kind!=='all'||Object.keys(initialFilters).some(key=>latestSearch.current.values[key as keyof typeof initialFilters]!==initialFilters[key as keyof typeof initialFilters])?'没有符合条件的 PDF':'暂无 PDF 文件索引' : '请先设置资料根目录'}
      description={settings.configured ? '调整筛选条件，或重新扫描资料库。' : '设置后扫描，PDF 索引将显示在这里。'}>
      {!settings.configured && <button className="primary-button" type="button" onClick={() => {
        setDetailsMode('root-setup');
        if (detailsMode === 'root-setup') rootInputRef.current?.focus();
      }}>设置资料根目录</button>}
    </EmptyState>}
    {(files.length > 0 || loading) &&
      <DataTable key={tableId} tableId={tableId} showLayoutTools={false} virtualize virtualKey={queryKey('pdf:scope',{cacheScope,values:latestSearch.current.values,scope:latestSearch.current.scope})} onEndReached={() => {if(loading)return false;void loadMore();return true;}} items={listRows} onRowClick={item=>toggleDetail(item.id)} onRowDoubleClick={item=>openPreview(item)} selectedRowId={expandedPathId??undefined}
        renderExpandedRow={item => expandedPathId === item.id
        ? <div id={`file-path-${item.id}`}><p><strong>文件详情：</strong>{displayFileName(item.fileName)} · 图号：{item.fullCode??'未关联'} · 产品：{item.model??'未关联'} · 批次：{item.materialBatchName??'未归入批次'}</p><div className="files-path-row">
          <span className="files-path-full">{item.relativePath}</span>

        </div>{pathCopyFailed && <p role="status">复制不可用，请选中完整路径复制</p>}{api.getPdfFilePresence&&<div className="files-live-presence">
          {presenceFacts[item.id]?.loading&&<p role="status">正在核实当前文件状态…</p>}
          {presenceFacts[item.id]?.fact && presenceFacts[item.id].fact?.status !== 'present' &&<p role="status" title={`上次扫描：${presenceFacts[item.id].fact!.scannedAt}；当前核实：${presenceFacts[item.id].fact!.checkedAt}`}>当前核实：{presenceFacts[item.id].fact!.message}</p>}
          {presenceFacts[item.id]?.error&&<p role="alert">{presenceFacts[item.id].error}<button type="button" onClick={()=>void observePresence(item.id)}>重试核实</button></p>}
        </div>}</div> : null} columns={([
        { key: 'select', label: '选择', width: 48, minWidth: 48, locked: 'start', render: (item) => <input type="checkbox"
          aria-label={`选择 ${item.fileName}`} checked={selectedIds.includes(item.id)} disabled={cleaning || (!api.previewPdfManagement && !classificationAvailable && item.isPresent)}
          onChange={() => toggleSelection(item.id)} /> },
        { key: 'name', label: '文件名', fill: true, width: 250, minWidth: 150, align: 'left', render: (item) => <div className="files-name-row" data-table-no-clamp>
          <button id={`file-path-toggle-${item.id}`} type="button" className="text-button file-primary files-name-clamp" title={displayFileName(item.fileName)}
            aria-label={`查看 ${item.fileName} 的完整相对路径`} aria-expanded={expandedPathId === item.id} aria-controls={`file-path-${item.id}`}
            onClick={() => toggleDetail(item.id)}
            onDoubleClick={event => {event.stopPropagation(); openPreview(item);}}>{displayFileName(item.fileName)}</button>
          <small className="files-file-subtitle" title={item.displayName || item.relativePath}>{item.displayName || item.relativePath}</small>
        </div> },
        { key: 'batch', label: '资料批次', width: 150, minWidth: 110, align:'center', render: (item) => isSourcePdfPath(item.relativePath) ? <span className="files-source-label">未转曲源文件</span> : <span title={`${item.materialBatchName ?? '未归入批次'} · ID ${item.materialBatchId ?? '—'} · ${batches.find(batch => batch.id === item.materialBatchId)?.relativePath ?? item.relativePath}`} className="files-batch-code">{item.materialBatchName ? (batches.find(batch => batch.id === item.materialBatchId)?.displayName ?? materialBatchLabel(item.materialBatchName)) : '未归入批次'}</span> },
        { key: 'batchStatus', label: '批次状态',width:86,minWidth:80,align:'center', render: (item) => <FileBatch item={item} batches={batches} /> },
        { key: 'product', label: '产品',width:150,minWidth:110,align:'left', render: (item) => item.productId ? <span className="file-product"><strong title={`${item.productCategory} · ${item.model}`}>{item.productCategory} · {item.model}</strong><small>SKU：{item.sku ?? '待补录'}</small></span> : <span className="muted-text">待关联</span> },
        { key: 'drawing', label: '匹配图号',width:190,minWidth:160,align:'left', render: (item) => item.fullCode || item.historicalFullCode ? <span className="file-match matched">
          <span className="code-cell" title={item.fullCode ?? item.historicalFullCode ?? undefined}>{item.fullCode ?? item.historicalFullCode}</span>
          {item.classificationWarning && <span className="file-warning">{item.classificationWarning === 'conversion-conflict'
            ? '目录与文件名的转曲标记冲突' : item.classificationWarning}</span>}
        </span>
          : item.matchStatus === 'pending' ? <span className="file-match pending">
            <span className="code-cell">{item.detectedCodes.join(' / ')}</span>
            {item.classificationWarning && <small className="files-match-reason">{item.classificationWarning}</small>}
          </span>
            : <span className="muted-text">—</span> },
        { key: 'matchStatus', label: '匹配状态',width:92,minWidth:88,align:'center', render: item => <span title={item.classificationWarning ?? undefined} className={`pdf-tag ${item.matchStatus}`}>
          {{matched:'已匹配',pending:'待确认',conflict:'多图号冲突',unmatched:'未匹配'}[item.matchStatus]}</span> },
        { key: 'conversion', label: '类型',width:78,minWidth:72,align:'center', render: (item) => <span className={`pdf-tag ${item.conversionType}`}>{item.conversionType === 'outlined' ? '转曲后' : '转曲前'}</span> },
        { key: 'presence', label: '文件状态',width:120,minWidth:112,align:'center', render: (item) => <span title={`上次扫描：${item.scannedAt??'时间未记录'}`} className={`presence-label ${item.isPresent ? 'present' : 'missing'}`}>{item.managementState === 'ignored' ? '暂不纳入' : item.managementState === 'needs_review' ? '待复核' : item.isPresent ? '存在' : '缺失'}</span> },
        { key: 'actions', label: '操作', width: 124, minWidth: 124, locked: 'end', render: item => <div className="file-row-actions">
          <button className="text-button files-action-icon" type="button" disabled={!canOpenFile(item)} aria-label={`预览 ${item.fileName}`} title="预览 PDF" onClick={() => openPreview(item)}><FileText size={16} aria-hidden="true" /></button>
          <CopyButton label="复制路径" className="files-action-icon" aria-label={`复制 ${item.fileName} 的完整相对路径`} onClick={() => void copyPath(item)} />
          <button className="text-button files-action-icon" type="button" disabled={!canOpenFile(item)} aria-label={`打开 ${item.fileName} 的位置`} title="打开文件夹" onClick={() => void openLocation(item.id)}><FolderOpen size={16} aria-hidden="true" /></button>
        </div> },
      ] satisfies TableColumn<PdfFileView>[])
        .filter(column => column.key !== 'product' || !navigationScope.productId)} />}
    <footer className="files-load-summary" aria-label="当前列表加载进度" role="status">
      {loading ? '正在加载 PDF 文件索引…' : `已加载 ${files.length} / ${total} 条`}
      {loadingAdditional && <span> · 正在加载更多…</span>}
      {loadMoreError && <span role="alert"> · {loadMoreError} <button className="text-button" onClick={() => void loadMore()}>重试加载</button></span>}
    </footer>
    </ModuleWorkspace>
    {!api.previewPdfManagement && <details className="files-index-maintenance"><summary>索引维护</summary><section className="file-cleanup-toolbar" aria-label="资料库索引清空">
      <div><strong>清空资料库索引</strong><p>仅清除无业务引用的 PDF 索引；存在关联时阻止全量清除。二维码、批次和扫描历史保留。</p></div>
      <button className="text-button danger" type="button" disabled={scanning || clearingIndex || !settings.configured} onClick={() => void requestIndexClear()}>清空资料库索引</button>
    </section></details>}
  </section>;
}

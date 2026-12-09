import { businessBatchRank } from '../../core/files/batch-business-order';
import type {DrawingObservedFileRequest,DrawingObservedSection} from '../../core/files/drawing-file-observation';
import {DrawingForceRelease} from './DrawingForceRelease';
import {groupDrawingFileSections} from './drawing-file-selection';
import {drawingCategoryStyle,drawingStatusPresentation,upgradeDrawingColumnLayout} from './drawing-library-presentation';
import './drawing-library.css';
import './v41-drawings.css';
import {plannerQueryCache,queryKey,useSuccessfulFileScan} from '../data/query-cache';
import type {DrawingAssociationPreviewView,DrawingAssociationResult} from '../data/drawing-appearance-client';
import { ProductCatalogNavigation, type CatalogNavigationScope, type CatalogNavigationCounts } from '../components/ProductCatalogNavigation';
import { Copy, FileText, Layers, Settings, Trash2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { materialBatchLabel } from '../../core/files/material-batch-label';

import type {
  DictionaryItemView,
  DrawingDetailView,
  DrawingDeletionPreviewView,
  DrawingFileView,
  DrawingView,
  DrawingNavigationBatchView, ProductView,
  MaterialBatchView,
  PdfFileView,
  PlannerApi,
} from '../data/client';
import { ModuleWorkspace } from '../components/ModuleWorkspace';
import { DataTable, type TableColumn } from '../components/DataTable';
import {resetTableLayouts} from '../components/useTableLayout';
import './v4-drawings.css';
import { QueryFeedback, type QueryState } from '../components/QueryFeedback';
import { EmptyState } from '../components/EmptyState';
import { displayFileName } from '../format/pdf-file-name';
import { DrawingBatchDeletion } from '../components/DrawingBatchDeletion';
import { openIndexedPdfLocation, openDrawingFileLocation } from '../desktop-files';
import { createDrawingLibraryMockApi, isDrawingLibraryMockEnabled } from './drawing-library-mock';

const cacheApiIds = new WeakMap<object,number>();
let nextCacheApiId=1;
const hiddenColumnsPreference = 'planner:drawings:hidden-columns';
const drawingColumns = [
  ['select', '选择'], ['code', '完整图号'], ['category', '主类别 / 项目'], ['origin', '来源'],
  ['product', '关联产品'], ['color', '颜色'], ['status', '业务状态'], ['versionStatus', '版本状态'],
  ['judgmentStatus', '判断状态'], ['actions', '操作'],
] as const;
type DrawingColumnKey = typeof drawingColumns[number][0];
function readHiddenColumns(): DrawingColumnKey[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(hiddenColumnsPreference) ?? 'null');
    return Array.isArray(saved) ? drawingColumns.map(([key]) => key).filter(key => saved.includes(key)) : [];
  } catch {
    return [];
  }
}
const drawingLayoutIds = ['drawing-library', 'drawing-library:product', 'drawing-library:origin', 'drawing-library:product:origin'];
const emptyFilters = { drawingNumber: '', model: '', keyword: '', sku: '', productCategory: '', sourcePresence: 'all', outlinedPresence: 'all', brandId: '', appearanceId: '', mainCategoryId: '', projectItemId: '', colorId: '', materialBatchId: '', batchStatus: '', status: '', deletionState: 'normal', exactDrawingNumber: false };

export interface DrawingPdfNavigationTarget { productId?: number; materialBatchId?: number; fullCode: string; }
export function DrawingLibraryPage({ api: realApi, active = true, onNavigatePdf, onNavigateBom, onNavigatePlanning, registerLeaveGuard,navigationTarget }: { navigationTarget?:{productId:number;appearanceVersionId?:number;revision?:number;drawingIds?:number[];fullCodes?:string[];initialDrawingId?:number}; api: PlannerApi; active?: boolean; onNavigatePlanning?(): void; registerLeaveGuard?(guard:(() => boolean) | null): void; onNavigateBom?(target: {productId:number;bomVersionId:number}): void; onNavigatePdf?(target: DrawingPdfNavigationTarget): void }) {
  useEffect(upgradeDrawingColumnLayout,[]);
  const mockMode = isDrawingLibraryMockEnabled();
  const api = useMemo(() => mockMode ? createDrawingLibraryMockApi() : realApi, [mockMode, realApi]);
  const cacheApiId=useMemo(()=>{let id=cacheApiIds.get(api);if(!id){id=nextCacheApiId++;cacheApiIds.set(api,id);}return id;},[api]);
  const disclosureButtons = useRef(new Map<number, HTMLButtonElement>());
  const detailRequest = useRef(0);
  const detailRefresh = useRef(0);
  const pdfRequest = useRef(0);
  const listRequest = useRef(0);
  const maintainingRef = useRef(false);
  useEffect(() => () => { detailRequest.current++; }, []);
  const [navigationAnchor,setNavigationAnchor] = useState<HTMLSpanElement | null>(null);
  const [scope, setScope] = useState<CatalogNavigationScope>({kind:'all'});
  const [navigationCounts, setNavigationCounts] = useState<CatalogNavigationCounts | null>(null);
  const countsRequest = useRef(0);
  const catalogRequest=useRef(0);
  const [catalogError,setCatalogError]=useState('');
  const [associationResult,setAssociationResult]=useState<DrawingAssociationResult|null>(null);
  const [repairPreview,setRepairPreview]=useState<DrawingAssociationPreviewView|null>(null);
  const diagnosis = useRef<{ scope: { signedIds?: number[] }; request: number } | null>(null);
  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [diagnosisError, setDiagnosisError] = useState('');
  const closeDiagnosis = () => {
    diagnosis.current = null;
    setRepairPreview(null);
    setDiagnosisLoading(false);
    setDiagnosisError('');
  };
  const refreshDiagnosis = async () => {
    const current = diagnosis.current;
    if (!current || !api.previewDrawingAssociations) return;
    const request = ++current.request;
    setDiagnosisLoading(true);
    try {
      const next = await api.previewDrawingAssociations(current.scope);
      if (diagnosis.current === current && request === current.request) { setRepairPreview(next); setDiagnosisError(''); }
    } catch (reason) {
      if (diagnosis.current === current && request === current.request) {
        setDiagnosisError(reason instanceof Error ? reason.message : '关联诊断读取失败');
      }
    } finally {
      if (diagnosis.current === current && request === current.request) setDiagnosisLoading(false);
    }
  };
  useEffect(() => () => { if (diagnosis.current) diagnosis.current.request++; }, [api]);
  const [associationProduct,setAssociationProduct]=useState('');
  const [associationVersion,setAssociationVersion] = useState('');
  const [associationVersions,setAssociationVersions] = useState<Array<{id:number;label:string}>>([]);
  const [loadedAssociationProduct,setLoadedAssociationProduct] = useState('');
  const [associationReason,setAssociationReason]=useState('');
  const [products, setProducts] = useState<ProductView[]>([]);
  const [navigationBatches, setNavigationBatches] = useState<DrawingNavigationBatchView[]>([]);
  const [mainCategories,setMainCategories]=useState<NonNullable<CatalogNavigationCounts['mainCategories']>>([]);
  const loadingMore=useRef<number|null>(null),exhausted=useRef(false);
  const [loadMoreError,setLoadMoreError]=useState('');
  const [editing, setEditing] = useState(false);
  const [staged, setStaged] = useState<Array<{pdfId:number;type:'source'|'outlined'}>>([]);
  useEffect(() => { if (!active) { detailRequest.current++; pdfRequest.current++; setSelected(null); setEditing(false); setStaged([]); setMaintaining(false); } }, [active]);
  const [filters, setFilters] = useState(emptyFilters);
  const [options, setOptions] = useState<Record<string, DictionaryItemView[]>>({});
  const [items, setItems] = useState<DrawingView[]>([]); const [total, setTotal] = useState(0);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [hiddenColumns, setHiddenColumns] = useState(readHiddenColumns);
  const availableColumns = drawingColumns.filter(([key]) => key !== 'product' || !scope.productId);
  const [columnSettingsOpen, setColumnSettingsOpen] = useState(false);
  const columnSettingsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    try { localStorage.setItem(hiddenColumnsPreference, JSON.stringify(hiddenColumns)); }
    catch { /* Storage can be unavailable. */ }
  }, [hiddenColumns]);
  const closeColumnSettings = () => {
    setColumnSettingsOpen(false);
    columnSettingsButton.current?.focus();
  };
  const resetLayout = () => {
    drawingLayoutIds.forEach(resetTableLayouts);
    window.dispatchEvent(new Event('module-workspace:reset-layout'));
    setHiddenColumns([]);
    closeColumnSettings();
  };
  const [page, setPage] = useState(1); const pageSize=50;
  useEffect(() => { setCheckedIds([]); }, [scope]);
  const [productCategories, setProductCategories] = useState<string[]>([]);
  const [materialBatchOptions, setMaterialBatchOptions] = useState<MaterialBatchView[]>([]);
  const [navigationFocus,setNavigationFocus]=useState<Array<{id:number;fullCode?:string}>>([]);
  const [selected, setSelected] = useState<DrawingDetailView | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setAssociationVersion('');
    setAssociationVersions([]);
    setLoadedAssociationProduct('');
    if (editing && associationProduct && api.listAppearanceVersions) {
      api.listAppearanceVersions(Number(associationProduct)).then(list => {
        if (!current) return;
        const versions = list.items.filter(item => item.status !== 'draft');
        setAssociationVersions(versions);
        const savedId = selected?.appearanceVersionId;
        if (String(selected?.productId) === associationProduct && savedId != null) {
          if (!versions.some(version => version.id === savedId)) {
            setError('已关联的外观版本暂不可用，请核对产品档案');
            return;
          }
          setAssociationVersion(String(savedId));
        }
        setLoadedAssociationProduct(associationProduct);
      }).catch(error => { if (current) setError(String(error)); });
    }
    return () => { current = false; };
  }, [api, editing, associationProduct, selected?.productId, selected?.appearanceVersionId]);

  const [queryState, setQueryState] = useState<QueryState>('idle');
  const [queryError, setQueryError] = useState('');
  const [queriedValues, setQueriedValues] = useState<Record<string, string | number | boolean>>(emptyFilters);
  const [pdfCandidates, setPdfCandidates] = useState<PdfFileView[]>([]); const [pdfKeyword, setPdfKeyword] = useState('');
  const [selectedPdfId, setSelectedPdfId] = useState(''); const [maintaining, setMaintainingState] = useState(false);
  const setMaintaining = (value: boolean) => { maintainingRef.current = value; setMaintainingState(value); };
  useEffect(() => { registerLeaveGuard?.(() => !maintainingRef.current && (!staged.length || window.confirm('有未保存的图号文件关联，确认放弃？'))); return () => registerLeaveGuard?.(null); }, [registerLeaveGuard, staged, maintaining]);
  const [moreFilters, setMoreFilters] = useState(false);
  const [deletionPreview, setDeletionPreview] = useState<DrawingDeletionPreviewView | null>(null);
  const [deletionMode, setDeletionMode] = useState<'retain_occupied' | 'release'>('retain_occupied');
  const [deletionReason, setDeletionReason] = useState('');
  const [deletionConfirmation, setDeletionConfirmation] = useState('');
  const appliedQuery = useRef<{values: Record<string, string | number | boolean>; page: number; pageSize: number; scope: CatalogNavigationScope}>({values:emptyFilters,page:1,pageSize,scope:{kind:'all'}});
  const scopeFilters = (selectedScope: CatalogNavigationScope, values: Record<string, string | number | boolean>) => ({
    appearanceVersionId: selectedScope.appearanceVersionId ?? '', productId: selectedScope.productId ?? '', usageBatchId: selectedScope.batchId ?? '',
    associationState: selectedScope.kind === 'unassociated' ? 'unassociated' : '',
    ...(selectedScope.kind === 'category' ? { navigationProductCategory: selectedScope.category ?? '' } : {}),
    ...(selectedScope.kind === 'recycle' ? { deletionState: ['deleted-retained', 'deleted-released'].includes(String(values.deletionState)) ? values.deletionState : 'deleted' } : {}),
  });
  const buildQuery=(values:Record<string,string|number|boolean>,selectedScope:CatalogNavigationScope,requestedPage:number,requestedPageSize:number)=>({...values,...scopeFilters(selectedScope,values),sort:'project-volume',brandId:values.brandId?Number(values.brandId):'',appearanceId:values.appearanceId?Number(values.appearanceId):'',mainCategoryId:selectedScope.mainCategoryId??(values.mainCategoryId?Number(values.mainCategoryId):''),projectItemId:values.projectItemId?Number(values.projectItemId):'',colorId:values.colorId?Number(values.colorId):'',materialBatchId:values.materialBatchId?Number(values.materialBatchId):'',page:requestedPage,pageSize:requestedPageSize});
  const search = async (values: Record<string, string | number | boolean> = filters, requestedPage = page, requestedPageSize = pageSize, selectedScope = scope, preserveRows = false) => {
    appliedQuery.current = {values, page:requestedPage, pageSize:requestedPageSize, scope:selectedScope};
    const request = ++listRequest.current;exhausted.current=false;setLoadMoreError('');
    setLoading(true); if (!preserveRows && !items.length) { setQueryState('loading'); setError(''); } setQueryError(''); setQueriedValues(values);
    const countsEpoch = ++countsRequest.current;

    void (api.getDrawingNavigationCounts ? plannerQueryCache.fetch(queryKey('drawing:counts',{api:cacheApiId,...values}),()=>api.getDrawingNavigationCounts!(values)) : Promise.resolve(null))
      .then(result => { if (countsEpoch === countsRequest.current) setNavigationCounts(result); })
      .catch(() => { if (countsEpoch === countsRequest.current) setNavigationCounts(null); });
    try {
      const fetchPage=(number:number)=>{const query=buildQuery(values,selectedScope,number,requestedPageSize);return plannerQueryCache.fetch(queryKey('drawing:list',{api:cacheApiId,...query}),()=>api.searchDrawings(query));};
      const result=await fetchPage(1);
      if(request!==listRequest.current)return;
      const lastPage=Math.max(1,Math.ceil(result.total/requestedPageSize));
      const target=Math.min(requestedPage,lastPage);const merged=new Map(result.items.map(item=>[item.id,item]));let loaded=1;
      for(let number=2;number<=target;number++){
        const next=await fetchPage(number);if(request!==listRequest.current)return;
        const previous=merged.size;next.items.forEach(item=>merged.set(item.id,item));loaded=number;
        if(merged.size===previous){exhausted.current=true;break;}
      }
      setItems([...merged.values()]);setTotal(result.total);setPage(loaded);appliedQuery.current={values,page:loaded,pageSize:requestedPageSize,scope:selectedScope};setQueryState('ready');
    }
    catch (reason) { if (request !== listRequest.current) return; setQueryState('failed'); setQueryError(reason instanceof Error ? reason.message : '图号检索失败'); }
    finally { if (request === listRequest.current) setLoading(false); }
  };
  const loadMore = async () => {
    const epoch=listRequest.current;if(loading||loadingMore.current===epoch||exhausted.current||items.length>=total)return;
    loadingMore.current=epoch;setLoadMoreError('');const current=appliedQuery.current,nextPage=current.page+1;
    try{const query=buildQuery(current.values,current.scope,nextPage,current.pageSize);
      const result=await plannerQueryCache.fetch(queryKey('drawing:list',{api:cacheApiId,...query}),()=>api.searchDrawings(query));
      if(epoch!==listRequest.current)return;
      const newRows=result.items.filter(item=>!items.some(old=>old.id===item.id));
      if((result.page!==undefined&&result.page!==nextPage)||!newRows.length)exhausted.current=true;
      setItems(previous=>[...new Map([...previous,...result.items].map(item=>[item.id,item])).values()]);setTotal(result.total);setPage(nextPage);appliedQuery.current={...current,page:nextPage};
    }catch(reason){if(epoch===listRequest.current)setLoadMoreError(reason instanceof Error?reason.message:'加载更多图号失败');}
    finally{if(loadingMore.current===epoch)loadingMore.current=null;}
  };
  const refreshCatalog = async () => {
    const request=++catalogRequest.current;
    const results=await Promise.allSettled([
      api.listProducts?.({status:'all'})??Promise.resolve([]),
      api.listMaterialBatches?.()??Promise.resolve([]),
      api.getDrawingNavigation?.()??Promise.resolve({batches:[]}),
    ]);
    if(request!==catalogRequest.current)return;
    const [productResult,batchResult,navigationResult]=results;
    if(productResult.status==='fulfilled'){
      setProducts(productResult.value);
      setProductCategories([...new Set(productResult.value.map(product=>product.productCategory).filter(Boolean))].sort());
    }
    if(batchResult.status==='fulfilled')setMaterialBatchOptions(batchResult.value);
    if(navigationResult.status==='fulfilled'){setNavigationBatches(navigationResult.value.batches);setMainCategories('mainCategories' in navigationResult.value?navigationResult.value.mainCategories??[]:[]);}
    const labels=['产品目录','资料批次','图号使用关系'];
    setCatalogError(results.flatMap((result,index)=>result.status==='rejected'?[`${labels[index]}加载失败：${result.reason instanceof Error?result.reason.message:'请重试'}`]:[]).join('；'));
  };
  const refreshCurrentQuery = async (invalidate = true) => {
    if (invalidate) plannerQueryCache.invalidate('drawing:');
    const current = appliedQuery.current;
    await Promise.all([search(current.values,current.page,current.pageSize,current.scope,true),refreshCatalog()]);
  };
  useEffect(() => {
    if(!active)return;
    const current=appliedQuery.current;
    void search(current.values,current.page,current.pageSize,current.scope,true);void refreshCatalog();
    let live=true;
    const types=['brand','appearance','main_category','project_item','color'];
    void Promise.allSettled(types.map(type=>api.listDictionaries(type,false))).then(results=>{
      if(!live)return;
      setOptions(current=>({...current,...Object.fromEntries(results.flatMap((result,index)=>result.status==='fulfilled'?[[types[index],result.value]]:[]))}));
      const failed=results.filter(result=>result.status==='rejected');
      const firstFailure=failed[0];
      if(firstFailure?.status==='rejected')setError(firstFailure.reason instanceof Error?firstFailure.reason.message:'筛选项加载失败');
    });
    return()=>{live=false;catalogRequest.current++;countsRequest.current++;listRequest.current++;};
  }, [active,api]);
  useEffect(()=>{const changed=()=>{if(active)void refreshCurrentQuery();};window.addEventListener('planner:data-changed',changed);return()=>window.removeEventListener('planner:data-changed',changed);},[api,active]);
  const set = (key: keyof typeof filters, value: string | boolean) => setFilters((current) => ({ ...current, [key]: value,
    ...(key === 'mainCategoryId' ? { projectItemId: '' } : {}),
  }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setCheckedIds([]);setPage(1); void search(filters, 1, pageSize);
  };
  const loadPdfCandidates = async (keyword = '') => {
    if (!api.searchPdfFiles) return;
    const request = ++pdfRequest.current, detail = detailRequest.current;
    try {
      const result = await api.searchPdfFiles({ keyword, presence: 'present', page: 1, pageSize: 100 });
      if (request !== pdfRequest.current || detail !== detailRequest.current) return;
      setPdfCandidates(result.items); setSelectedPdfId(String(result.items[0]?.id ?? ''));
    } catch (reason) { if (request === pdfRequest.current && detail === detailRequest.current) throw reason; }
  };
  const openDetail = async (item: Pick<DrawingView,'id'>) => {
    if (maintainingRef.current) return;
    // A pending record load must not leave the previous record editable under its new epoch.
    setSelected(null); setEditing(false); setStaged([]);
    const request = ++detailRequest.current;
    pdfRequest.current++;
    try {
      setError(''); const detail = await api.getDrawing(item.id);
      if (request !== detailRequest.current) return;
      setEditing(false); setStaged([]); setMaintaining(false); setSelected(detail); setAssociationProduct(detail.productId?String(detail.productId):'');setAssociationReason('');setPdfKeyword(''); setSelectedPdfId('');
      setDeletionPreview(null); setDeletionMode('retain_occupied'); setDeletionReason(''); setDeletionConfirmation('');
      setPdfCandidates([]);
      if (!detail.readOnly && api.searchPdfFiles) {
        const candidateRequest = ++pdfRequest.current;
        const result = await api.searchPdfFiles({ keyword: '', presence: 'present', page: 1, pageSize: 100 });
        if (request === detailRequest.current && candidateRequest === pdfRequest.current) { setPdfCandidates(result.items); setSelectedPdfId(String(result.items[0]?.id ?? '')); }
      }
    } catch (reason) { if (request === detailRequest.current) setError(reason instanceof Error ? reason.message : '详情加载失败'); }
  };
  const refreshDetail = async (id: number) => {
    const epoch = detailRequest.current, request = ++detailRefresh.current;
    const detail = await api.getDrawing(id);
    if (epoch !== detailRequest.current || request !== detailRefresh.current) return;
    setSelected(current => current?.id === id ? detail : current);
  };
  useSuccessfulFileScan(api, active && !mockMode, () => {
    void refreshCurrentQuery(false);
    void refreshDiagnosis();
    if (selected && !maintainingRef.current) {
      const epoch = detailRequest.current;
      void refreshDetail(selected.id).catch(reason => {
        if (detailRequest.current === epoch) setError(reason instanceof Error ? reason.message : '图号详情刷新失败');
      });
    }
  });
  const refreshMutationResult = async (id: number, epoch: number) => {
    try { await refreshDetail(id); }
    finally { if (epoch === detailRequest.current) await refreshCurrentQuery(); }
  };
  const changeStatus = async (target: 'active' | 'voided') => {
    if (!selected || maintainingRef.current) return;
    const confirmed = window.confirm(target === 'active'
      ? '确认将该图号变更为正式使用？此操作会记录业务状态。'
      : '确认停用该图号？停用期间号码继续占用，可恢复使用。');
    if (!confirmed) return;
    const request = detailRequest.current;
    setMaintaining(true); setError('');
    try { if (target === 'active') await api.activateDrawing(selected.id); else await api.voidDrawing(selected.id); if (request !== detailRequest.current) return; await refreshMutationResult(selected.id, request); }
    catch (reason) { if (request !== detailRequest.current) return; setError(reason instanceof Error ? reason.message : '业务状态更新失败'); }
    finally { if (request === detailRequest.current) setMaintaining(false); }
  };
  const changeHistoricalStatus = async (target: 'active' | 'inactive') => {
    if (!selected || maintainingRef.current) return;
    const confirmed = window.confirm(target === 'active'
      ? '确认启用该历史图号？启用不会改变文件完整性，也不会释放或重新占用号码。'
      : '确认停用该历史图号？停用不释放号码，也不会改变文件完整性。');
    if (!confirmed) return;
    const request = detailRequest.current;
    setMaintaining(true); setError('');
    try {
      if (target === 'active') await api.activateHistoricalDrawing(selected.id);
      else await api.deactivateHistoricalDrawing(selected.id);
      if (request !== detailRequest.current) return; await refreshMutationResult(selected.id, request);
    } catch (reason) { if (request !== detailRequest.current) return; setError(reason instanceof Error ? reason.message : '历史图号状态更新失败'); }
    finally { if (request === detailRequest.current) setMaintaining(false); }
  };
  const beginDrawingDeletion = async (mode: 'retain_occupied'|'release' = 'retain_occupied') => {
    if (!selected || maintainingRef.current) return;
    const request = detailRequest.current;
    setMaintaining(true); setError('');
    try {
      const preview = await api.getDrawingDeletionPreview(selected.id);
      if (request !== detailRequest.current) return;
      setDeletionPreview(preview); setDeletionMode(selected.deletedAt?'release':mode);
    }
    catch (reason) { if (request === detailRequest.current) setError(reason instanceof Error ? reason.message : '删除引用检查失败'); }
    finally { if (request === detailRequest.current) setMaintaining(false); }
  };
  const confirmDrawingDeletion = async () => {
    if (!selected || !deletionPreview || maintainingRef.current) return;
    if (!deletionPreview.deletable) { setError(deletionPreview.blockers.map((item) => item.message).join('；')); return; }
    if (deletionMode === 'release' && deletionPreview.releaseEligible === false) {setError((deletionPreview.releaseBlockers??[]).map(item=>item.message).join('；'));return;}
    if (deletionMode === 'release' && deletionConfirmation.trim() !== selected.fullCode) {
      setError('彻底释放前，请完整输入当前图号进行确认'); return;
    }
    const warning = deletionMode === 'release'
      ? `确认彻底删除并释放 ${selected.fullCode}？释放后该号码未来可能被重新规划使用。`
      : `确认删除 ${selected.fullCode} 的正常记录并继续保留占号？`;
    if (!window.confirm(warning)) return;
    const request = detailRequest.current;
    setMaintaining(true); setError('');
    try {
      const result = await api.deleteDrawing(selected.id, { mode: deletionMode, confirmedCode: selected.fullCode,
        ...(deletionReason.trim() ? { reason: deletionReason.trim() } : {}) });
      if (request !== detailRequest.current) return;
      window.alert(result.outcome === 'deleted_retained'
        ? '已删除图号记录，该号码继续保留占用。'
        : '已彻底删除图号，该号码已释放，可重新规划使用。');
      setSelected(null); setDeletionPreview(null); await search(filters, 1, pageSize);
    } catch (reason) { if (request !== detailRequest.current) return; setError(reason instanceof Error ? reason.message : '删除图号失败'); }
    finally { if (request === detailRequest.current) setMaintaining(false); }
  };
  const restoreDrawing = async () => {
    if (!selected || maintainingRef.current || !window.confirm(`确认恢复图号 ${selected.fullCode}？`)) return;
    const request = detailRequest.current;
    setMaintaining(true); setError('');
    try { await api.restoreDrawing(selected.id); if (request !== detailRequest.current) return; setSelected(null); await search(filters, 1, pageSize); }
    catch (reason) { if (request !== detailRequest.current) return; setError(reason instanceof Error ? reason.message : '恢复图号失败'); }
    finally { if (request === detailRequest.current) setMaintaining(false); }
  };
  const associatePdf = async (conversionType: 'source' | 'outlined') => {
    if (!selected || !selectedPdfId || maintainingRef.current) return;
    const pdfId = Number(selectedPdfId);
    if (staged.some(item => item.pdfId === pdfId && item.type !== conversionType) ||
      (conversionType === 'source' ? selected.outlinedFiles : selected.sourceFiles).some(file => file.pdfIndexId === pdfId)) {
      setError('同一个 PDF 不能同时关联为源文件和转曲后文件'); return;
    }
    setError(''); setStaged(current => [...current.filter(item => !(item.pdfId === pdfId && item.type === conversionType)), {pdfId,type:conversionType}]);
  };
  const saveAssociations = async () => {
    if (!selected || maintainingRef.current) return;
    const epoch = detailRequest.current, id = selected.id;
    setMaintaining(true); setError('');
    const failed: typeof staged = []; let succeeded = 0;
    for (const item of staged) {
      if (epoch !== detailRequest.current) return;
      try { await api.associateDrawingPdf(id,item.pdfId,item.type); succeeded++; }
      catch { failed.push(item); }
    }
    if (epoch !== detailRequest.current) return;
    setStaged(failed);
    try { await refreshDetail(id); } catch { if (epoch === detailRequest.current) setError('关联请求已执行，但详情刷新失败，请重新打开核对。'); }
    if (epoch !== detailRequest.current) return;
    if (succeeded) await refreshCurrentQuery();
    if (epoch !== detailRequest.current) return;
    if (failed.length) setError(`已保存 ${succeeded} 项，${failed.length} 项失败；再次保存仅重试失败项。`);
    else setEditing(false);
    setMaintaining(false);
  };
  const navigateScope = (nextScope: CatalogNavigationScope) => {
    if (maintainingRef.current) return;
    detailRequest.current++; pdfRequest.current++; setSelected(null); setEditing(false); setStaged([]);
    setNavigationFocus([]);setScope(nextScope); setCheckedIds([]); setPage(1); void search(appliedQuery.current.values,1,pageSize,nextScope);
  };
  useEffect(()=>{
    if(!navigationTarget||!active)return;
    const nextScope:CatalogNavigationScope={kind:'product',productId:navigationTarget.productId};
    detailRequest.current++;pdfRequest.current++;setSelected(null);setEditing(false);setStaged([]);
    setScope(nextScope);setCheckedIds([]);setFilters(emptyFilters);setPage(1);
    // Navigation must not inherit a previous model/category/text filter or cached pre-reservation list.
    plannerQueryCache.invalidate('drawing:');
    void search(emptyFilters,1,pageSize,nextScope);
    const focus=(navigationTarget.drawingIds??[]).map((id,index)=>({id,fullCode:navigationTarget.fullCodes?.[index]}));
    setNavigationFocus(focus);
    const initialId=navigationTarget.initialDrawingId??focus[0]?.id;
    // Signed IDs carry the formal/historical identity; never locate a different record by code text.
    if(initialId!==undefined)void openDetail({id:initialId});
  },[navigationTarget,active]);
  const clearFilters = () => { plannerQueryCache.invalidate('drawing:');setFilters(emptyFilters); setCheckedIds([]); setPage(1); void search(emptyFilters,1,pageSize); };
  const hasQueryFilters = Object.entries(queriedValues).some(([key,value]) => value !== emptyFilters[key as keyof typeof emptyFilters]);
  const filteredEmpty = queryState === 'ready' && items.length === 0 && (hasQueryFilters || scope.kind !== 'all');
  const recycledOnly = !filteredEmpty && (navigationCounts?.recycle ?? 0) > 0;
  const scopeProduct = products.find(product => product.id === scope.productId);
  const scopeBatch = navigationBatches.find(batch => batch.id === scope.batchId);
  const scopeTitle = scope.kind==='main-category'?`${scopeProduct?.model??'产品'} / ${mainCategories.find(item=>item.productId===scope.productId&&item.mainCategoryId===scope.mainCategoryId)?.name??'主类别'}`:scope.kind === 'all' ? '全部图号' : scope.kind === 'category' ? scope.category : scope.kind === 'unassociated' ? '未关联图号' : scope.kind === 'recycle' ? '回收站' : scope.kind === 'appearance' ? scopeProduct?.model??'产品图号' : scope.kind === 'batch' ? `${scopeProduct?.model ?? ''} / ${scopeBatch ? materialBatchLabel(scopeBatch.name) : '资料批次'}` : scopeProduct?.model ?? '产品图号';
  const catalogBatches = [...new Map([...materialBatchOptions, ...navigationBatches].map(batch => [batch.id, batch])).values()];
  const openLocation = async (id: number | DrawingObservedFileRequest) => {
    if (mockMode) { setError('Mock 预览不支持磁盘操作'); return; }
    const epoch = detailRequest.current; setError(''); const result = await (typeof id==='number'?openIndexedPdfLocation(id):openDrawingFileLocation(id));
    if (epoch !== detailRequest.current) return;
    if (!result.ok) setError(result.error?.message ?? '打开文件位置失败');
  };
  const dictionarySelect = (label: string, key: 'brandId' | 'appearanceId' | 'mainCategoryId' | 'projectItemId' | 'colorId', type: string) => {
    const items = type === 'project_item' && filters.mainCategoryId
      ? (options[type] ?? []).filter((item) => item.parentId === Number(filters.mainCategoryId)) : options[type] ?? [];
    return <label><span>{label}</span><select aria-label={label} value={filters[key]} onChange={(event) => set(key, event.target.value)}><option value="">全部</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>;
  };
  const associationEditor = !mockMode && editing && selected && api.correctDrawingAssociation && <section className="drawing-association-editor" aria-label="产品关联修正"><h3>产品关联修正</h3>
      <select aria-label="关联产品型号" value={associationProduct} onChange={event=>setAssociationProduct(event.target.value)}><option value="">请选择产品</option>{products.map(p=><option key={p.id} value={p.id}>{p.sku} · {p.model} · {p.productCategory} · ID {p.id}</option>)}</select>
      {api.listAppearanceVersions && <label>关联外观版本<select value={associationVersion} onChange={event=>setAssociationVersion(event.target.value)}>
        <option value="">仅确认产品归属</option>
        {associationVersions.map(version=><option key={version.id} value={version.id}>{version.label}</option>)}
      </select></label>}
      <input aria-label="关联修正原因" value={associationReason} onChange={event=>setAssociationReason(event.target.value)} placeholder="核对依据与修正原因" />
      <button type="button" disabled={maintaining||!associationProduct||!associationReason.trim()||Boolean(api.listAppearanceVersions && loadedAssociationProduct!==associationProduct)} onClick={()=>{setMaintaining(true);void api.correctDrawingAssociation!({signedId:selected.id,productId:Number(associationProduct),appearanceVersionId:associationVersion?Number(associationVersion):null,reason:associationReason,confirmed:true}).then(async(result)=>{setAssociationResult(result);await refreshDetail(selected.id);await refreshCurrentQuery();setEditing(false);}).catch(reason=>setError(reason instanceof Error?reason.message:'关联修正失败')).finally(()=>setMaintaining(false));}}>确认修正关联</button></section>;
  const forceReleaseAction = selected && !mockMode && (!selected.deletedAt || selected.deletionMode === 'retain_occupied') ? <DrawingForceRelease key={selected.id} api={api} signedId={selected.id} disabled={maintaining} onError={setError} onReleased={async()=>{setSelected(null);setDeletionPreview(null);await refreshCurrentQuery();}}/> : null;
  const detailPanel = selected ? <DrawingDetailPanel forceReleaseAction={forceReleaseAction} key={`${selected.id}-${detailRequest.current}`} associationEditor={associationEditor} onNavigateBom={onNavigateBom} onReplacement={id => {if (!staged.length || window.confirm("有未保存的图号文件关联，确认放弃？")) void openDetail({id});}} selected={selected} contextBatchId={scope.batchId} contextProductId={scope.productId} editing={editing} onManage={() => {setEditing(true); setError('');}} onCancelManage={() => {setEditing(false); setStaged([]); setDeletionPreview(null); setError('');}} onSave={() => void saveAssociations()} staged={staged} onNavigatePdf={onNavigatePdf ? () => onNavigatePdf({fullCode:selected.fullCode,...((scope.productId ?? selected.productId) != null ? {productId:scope.productId ?? selected.productId!} : {}),...(scope.batchId ? {materialBatchId:scope.batchId} : {})}) : undefined} errorMessage={error} previewOnly={mockMode} maintaining={maintaining || mockMode}
        pdfKeyword={pdfKeyword} setPdfKeyword={setPdfKeyword} pdfCandidates={pdfCandidates} selectedPdfId={selectedPdfId}
        setSelectedPdfId={setSelectedPdfId} onClose={() => { if (maintainingRef.current) return; detailRequest.current++; setSelected(null); disclosureButtons.current.get(selected.id)?.focus(); }} onStatus={changeStatus} onOpen={openLocation}
        onSearchPdf={(keyword) => loadPdfCandidates(keyword)} onAssociate={associatePdf} onHistoricalStatus={changeHistoricalStatus}
        onBeginDelete={beginDrawingDeletion} deletionPreview={deletionPreview}
        deletionMode={deletionMode} setDeletionMode={setDeletionMode} deletionReason={deletionReason}
        setDeletionReason={setDeletionReason} deletionConfirmation={deletionConfirmation}
        setDeletionConfirmation={setDeletionConfirmation} onConfirmDelete={confirmDrawingDeletion}
        onCancelDelete={() => setDeletionPreview(null)} onRestore={restoreDrawing} onError={setError} /> : null;

  const selectableIds = items.filter(item => !item.deletedAt).map(item => item.id);
  const selectedIds = selectableIds.filter(id => checkedIds.includes(id));
  const selectedCount = selectedIds.length;
  const actionScope = selectedCount ? `已选 ${selectedCount} 项` : '全库';
  const drawingActions = <div className="drawing-library-tools">{!mockMode && (api.classifyDrawingAssociations || api.previewDrawingAssociations) && <small>{selectedCount ? "操作仅针对勾选的图号" : "操作范围为全库，包含当前筛选以外的图号"}</small>}{!mockMode && api.classifyDrawingAssociations && <button className="secondary-button" type="button" disabled={maintaining} onClick={()=>{
      if(maintainingRef.current)return;
      setMaintaining(true);setError('');setAssociationResult(null);
      void api.classifyDrawingAssociations!({...(selectedCount ? {signedIds:selectedIds} : {})})
        .then(async result=>{setAssociationResult(result);closeDiagnosis();if(selected)await refreshMutationResult(selected.id,detailRequest.current);else await refreshCurrentQuery();})
        .catch(reason=>setError(reason instanceof Error?reason.message:'自动归类失败，未保存，请重试'))
        .finally(()=>setMaintaining(false));
    }}>{maintaining?`正在归类（${actionScope}）…`:`自动归类（${actionScope}）`}</button>}
    {!mockMode && api.previewDrawingAssociations && <button className="secondary-button" type="button" disabled={maintaining} onClick={() => { diagnosis.current = { scope: selectedCount ? { signedIds: selectedIds } : {}, request: 0 }; void refreshDiagnosis(); }}>诊断图号关联（{actionScope}）</button>}</div>;
  return <section className="page-surface page-enter drawing-library-page">
    <PageHeader title="图号库" description="">{drawingActions}</PageHeader>
    {mockMode && <p className="info-banner preview-only-banner">开发预览 Mock：维护及磁盘操作已禁用，仅展示内存样例。关闭方式：移除 URL 中的 <code>?mock=drawing-library</code>。</p>}
    {error && !selected && <p className="error-banner" role="alert">{error}</p>}
    {catalogError&&<div className="error-banner" role="alert">{catalogError} <button type="button" className="text-button" onClick={()=>void refreshCatalog()}>重试产品目录</button></div>}

    {diagnosisError && <p role="alert" className="error-banner">{diagnosisError}</p>}
    {repairPreview && <section className="drawing-association-preview" aria-label="关联诊断预览"><h3>关联诊断预览</h3>{repairPreview.summary && <p>历史图号已关联 {repairPreview.summary.historicalAssociated} / {repairPreview.summary.historicalTotal} · 正式图号已关联 {repairPreview.summary.plannedAssociated} / {repairPreview.summary.plannedTotal} · 待确认 {repairPreview.summary.ready} · 歧义 {repairPreview.summary.ambiguous} · 冲突 {repairPreview.summary.conflicts}</p>}<div className="drawing-association-records">{repairPreview.records.map(row=><p key={row.signedId}>{row.fullCode} · {{associated:'已确认',ready:'唯一候选，可直接归类','missing-product':'缺少产品依据','missing-version':'缺少关联依据',ambiguous:'候选有歧义',conflict:'依据冲突'}[row.state]} · {row.evidence.join('；')} · {row.targets.map(target=>products.find(product=>product.id===target.productId)?.model??`产品 #${target.productId}`).join('；')}</p>)}</div>
      <button type="button" disabled={maintaining||diagnosisLoading||Boolean(diagnosisError)||!repairPreview.records.some(row=>row.state==='ready')} onClick={()=>{if(maintainingRef.current)return;setMaintaining(true);const targets=repairPreview.records.filter(row=>row.state==='ready').flatMap(row=>row.targets);void api.confirmDrawingAssociations?.({targets,fingerprint:repairPreview.fingerprint,reason:'核验诊断证据后批量确认',confirmed:true}).then(async(result)=>{setAssociationResult(result);closeDiagnosis();await refreshCurrentQuery();}).catch(reason=>setError(reason.message)).finally(()=>setMaintaining(false));}}>人工确认候选关联</button><button type="button" onClick={closeDiagnosis}>关闭预览</button></section>}
    {associationResult && <p role="status" className="drawing-association-result">已更新 {associationResult.updated} 条关联{associationResult.before && associationResult.after && <> · 历史已关联 {associationResult.before.historicalAssociated} → {associationResult.after.historicalAssociated} / {associationResult.after.historicalTotal} · 正式已关联 {associationResult.before.plannedAssociated} → {associationResult.after.plannedAssociated} / {associationResult.after.plannedTotal}</>}<button className="text-button" type="button" aria-label="关闭关联结果" onClick={()=>setAssociationResult(null)}>关闭</button></p>}
    <ModuleWorkspace navigationAnchor={navigationAnchor} drawingWorkspace resizable hideLayoutReset navigation={({ collapseControl }) => <ProductCatalogNavigation products={products} batches={catalogBatches} usageBatches={navigationBatches} counts={navigationCounts} scope={scope} onSelect={navigateScope} mode="drawings" mainCategories={mainCategories} collapseControl={collapseControl} />} detail={detailPanel} detailLabel="图号详情" detailIdentity={selected?.id} onCloseDetail={() => {if(maintainingRef.current) return; detailRequest.current++; pdfRequest.current++; setSelected(null);}}>
    <header className="drawing-list-heading"><span className="drawing-navigation-anchor" ref={setNavigationAnchor}/><h2 className="drawing-scope-title">{scopeTitle}</h2><span>{total} 个图号</span><div className="drawing-column-settings" onKeyDown={event => {
      if (columnSettingsOpen && event.key === 'Escape') {
        event.stopPropagation();
        closeColumnSettings();
      }
    }}>
      <button ref={columnSettingsButton} className="text-button" type="button" aria-expanded={columnSettingsOpen} aria-controls="drawing-column-settings" onClick={() => setColumnSettingsOpen(open => !open)}><Settings size={16} aria-hidden="true" />列设置</button>
      {columnSettingsOpen && <div id="drawing-column-settings" className="drawing-column-settings-panel">
        {availableColumns.map(([key, label]) => <label key={key}><input type="checkbox" checked={!hiddenColumns.includes(key)}
          onChange={event => {
            const visible = event.target.checked;
            setHiddenColumns(current => visible ? current.filter(column => column !== key) : [...current, key]);
          }} />显示{label}列</label>)}
        <button className="text-button" type="button" onClick={resetLayout}>恢复默认表格布局</button>
      </div>}
    </div>
    <div className="drawing-extra-search" onKeyDown={event=>{if(event.key==='Escape')setMoreFilters(false);}}>
      <button className="text-button" type="button" aria-expanded={moreFilters} aria-controls="drawing-extra-search-fields" onClick={()=>setMoreFilters(value=>!value)}>
        {moreFilters?'收起筛选':'更多筛选'}
      </button>
      {moreFilters && <div id="drawing-extra-search-fields" className="drawing-advanced-filters">      <label className="check-field"><input aria-label="精确图号" type="checkbox" checked={filters.exactDrawingNumber} onChange={(event) => set('exactDrawingNumber', event.target.checked)} /><span>精确图号</span></label>
      <label><span>完整图号</span><input aria-label="完整图号" value={filters.drawingNumber} onChange={(event) => set('drawingNumber', event.target.value)} /></label>
      <label><span>型号</span><input aria-label="型号" value={filters.model} onChange={(event) => set('model', event.target.value)} /></label>
      <label><span>SKU</span><input aria-label="SKU" value={filters.sku} onChange={(event) => set('sku', event.target.value)} /></label>
<label><span>产品类别</span><select aria-label="产品类别" value={filters.productCategory} onChange={(event) => set('productCategory', event.target.value)}><option value="">全部</option>{productCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
        {dictionarySelect('品牌', 'brandId', 'brand')}{dictionarySelect('项目明细', 'projectItemId', 'project_item')}{dictionarySelect('外观', 'appearanceId', 'appearance')}

        <label><span>删除状态</span><select aria-label="删除状态" value={filters.deletionState} onChange={(event) => set('deletionState', event.target.value)}><option value="normal">正常图号</option><option value="deleted-retained">已删除 / 保留占号</option><option value="deleted-released">已删除 / 已释放</option><option value="all">全部</option></select></label>
        <label><span>源文件</span><select aria-label="源文件" value={filters.sourcePresence} onChange={(event) => set('sourcePresence', event.target.value)}><option value="all">全部</option><option value="present">已有</option><option value="missing">缺失</option></select></label>
        <label><span>转曲后文件</span><select aria-label="转曲后文件" value={filters.outlinedPresence} onChange={(event) => set('outlinedPresence', event.target.value)}><option value="all">全部</option><option value="present">已有</option><option value="missing">缺失</option></select></label></div>}
    </div></header>
    {navigationFocus.length>0&&<section className="drawing-list-heading" aria-label="本次图号定位" style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}><strong>本次图号 · {navigationFocus.length}</strong>{navigationFocus.map(item=><button key={item.id} type="button" className="text-button" aria-label={`定位图号 ${item.fullCode??item.id}`} aria-pressed={selected?.id===item.id} onClick={()=>void openDetail(item)}>{item.fullCode??`图号记录 ${item.id}`}</button>)}</section>}
    <form className="filter-bar filter-grid drawing-search-bar" onSubmit={submit}>
      <label><span>关键词</span><input aria-label="关键词" placeholder="搜索图号/部件名" value={filters.keyword} onChange={(event) => set('keyword', event.target.value)} /></label>
      {dictionarySelect('主类别', 'mainCategoryId', 'main_category')}
      <label><span>状态</span><select aria-label="状态" value={filters.status} onChange={event => set('status',event.target.value)}><option value="">全部</option><option value="reserved">待启动</option><option value="active">已启用</option><option value="inactive">已停用</option></select></label>
      {((options.color?.length ?? 0) > 0 || filters.colorId) && dictionarySelect('颜色', 'colorId', 'color')}
      <label><span>批次状态</span><select aria-label="批次状态" value={filters.batchStatus} onChange={event => set('batchStatus',event.target.value)}>
        <option value="">全部</option><option value="current">当前批次</option><option value="historical">历史批次</option>
      </select></label>
      <button className="primary-button drawing-query-action" type="submit" disabled={loading}>{loading ? '查询中…' : '查询'}</button>
      {!filteredEmpty && <button className="secondary-button drawing-query-action" type="button" onClick={clearFilters} disabled={loading}>清除筛选</button>}

    </form>
    <div className="batch-toolbar">
      {mockMode ? selectedCount > 0 && <section className="drawing-batch-delete" aria-label="批量删除图号"><button className="text-button danger" type="button" disabled title="Mock 仅用于只读预览">批量删除（已选 {selectedCount} 项）</button></section>
        : <DrawingBatchDeletion ids={selectedIds} api={api} onComplete={async () => { setCheckedIds([]); setSelected(null); await refreshCurrentQuery(); }} />}
    </div>
    {loading && items.length>0 && <p className="muted-text" role="status">正在加载所选范围，表格保留上次结果…</p>}
    {queryError && items.length>0 && <p className="error-banner" role="alert">{queryError} · 当前显示上次成功结果</p>}
    {queryState !== 'ready' && items.length===0 ? <QueryFeedback state={queryState} error={queryError} onRetry={() => void search(queriedValues, page, pageSize)}/> : items.length === 0 ? <EmptyState
      title={filteredEmpty ? '没有符合查询条件的图号' : recycledOnly ? '暂无使用中的图号记录' : '图号库尚无记录'}
      description={filteredEmpty ? (hasQueryFilters ? '清除筛选后重新查看当前范围。' : '当前范围内没有图号，可返回全部图号。') : recycledOnly ? '已删除的图号可在回收站查看。' : '在图号规划中创建第一条图号。'}>
      {filteredEmpty
        ? <button type="button" className="secondary-button" onClick={hasQueryFilters ? clearFilters : () => {setFilters(emptyFilters); navigateScope({kind:'all'});}}>清除筛选</button>
        : recycledOnly ? <button type="button" className="secondary-button" onClick={() => navigateScope({kind:'recycle'})}>查看回收站</button>
        : onNavigatePlanning && <button type="button" className="primary-button" onClick={onNavigatePlanning}>前往图号规划</button>}
    </EmptyState> :
      availableColumns.every(([key]) => hiddenColumns.includes(key)) ? <EmptyState title="未显示任何列" description="可在列设置中重新显示所需列。" /> :
      <DataTable showLayoutTools={false} tableId={`drawing-library${scope.productId ? ':product' : ''}`} virtualize virtualKey={queryKey('drawing:scope',{values:queriedValues,scope})} onEndReached={()=>{if(loading)return false;void loadMore();return true;}} items={items} onRowClick={(item) => void openDetail(item)} columns={([
        { key: 'select', label: '选择',width:48,minWidth:48,locked:'start',align:'center',
          header: <input type="checkbox" aria-label="全选已加载" title="全选已加载图号" disabled={!selectableIds.length}
            ref={input => { if (input) input.indeterminate = selectedCount > 0 && selectedCount < selectableIds.length; }}
            checked={selectableIds.length > 0 && selectedCount === selectableIds.length}
            onChange={event => setCheckedIds(event.target.checked ? selectableIds : [])} />,
          render: (item) => <input type="checkbox" aria-label={`选择图号 ${item.fullCode}`} disabled={Boolean(item.deletedAt)} checked={checkedIds.includes(item.id)}
          onClick={(event) => event.stopPropagation()} onChange={(event) => setCheckedIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /> },
        { key: 'code', label: '完整图号',width:240,minWidth:190,align:'left', render: (item) => <span className="drawing-code-inline"><button className="link-button" type="button"
          ref={(node) => { if (node) disclosureButtons.current.set(item.id, node); else disclosureButtons.current.delete(item.id); }}
          aria-expanded={selected?.id === item.id} aria-controls={`drawing-detail-${item.id}`}>{item.fullCode}</button><CopyDrawingCode code={item.fullCode} /></span> },
        { key: 'category', label: '主类别 / 项目',width:210,minWidth:140,align:'center', render: (item) => <><span className="drawing-category-project" title={`${item.mainCategoryName} / ${item.projectItemName}`}><span className="drawing-category-badge" style={drawingCategoryStyle(item)}>{item.mainCategoryName}</span><span className="drawing-category-divider" aria-hidden="true">/</span><span className="drawing-project-name">{item.projectItemName}</span></span>{item.dictionaryMappingStatus === 'unmapped' && <small className="mapping-warning">字典待映射</small>}</> },
        { key: 'origin', label: '来源',width:100,minWidth:90,align:'center', render: (item) => <span className="drawing-origin-cell">{item.origin === 'planned' ? '正式规划' : '历史扫描'}</span> },
        ...(scope.productId ? [] : [{key:'product',label:'关联产品',width:120,minWidth:100,align:'center',render:item=>item.productId?item.model:'待关联'}] satisfies TableColumn<DrawingView>[]),
        {key:'color',label:'颜色',width:100,minWidth:85,align:'center',render:item=>item.colorName?.trim()||'未识别'},
        { key: 'status', label: '业务状态',width:130,minWidth:100,align:'center', render: (item) => <DrawingStatusBadge drawing={item} /> },
        { key:'versionStatus', insertAfter:'status', label:'版本状态', width:120,minWidth:100,align:'center', render:item=><DrawingVersionBadge state={item.versionStatus}/> },
        { key:'judgmentStatus', insertAfter:'versionStatus', label:'判断状态', width:102,minWidth:88,align:'center', render:item=><span className="drawing-judgment-badge" data-state={item.judgmentStatus ?? 'undetermined'} title={item.pendingReason}>{judgmentLabels[item.judgmentStatus ?? 'undetermined']}</span> },
        {key:'actions',label:'操作',width:125,minWidth:110,align:'center',locked:'end',render:item => <button className="text-button" type="button" onClick={event => {event.stopPropagation(); void openDetail(item);}}>查看 / 管理</button>},

      ] satisfies TableColumn<DrawingView>[]).map(column => ({ ...column, hidden: hiddenColumns.includes(column.key as DrawingColumnKey) }))} />}
    {loadMoreError&&<p role="alert">{loadMoreError}<button type="button" className="text-button" onClick={()=>void loadMore()}>重试加载更多</button></p>}
    </ModuleWorkspace>
  </section>;
}


const versionLabels = {current:'当前使用',replaced:'已被替代',cancelled:'已取消使用'} as const;
const judgmentLabels = {normal:'正常',undetermined:'待判定','confirmation-required':'待确认'} as const;
const eventDescriptions = {
  baseline:'该批次首次确认使用本图号。',appeared:'该批次首次确认使用本图号。',continued:'该批次继续使用本图号。',
  restored:'该批次重新使用本图号。',replaced:'该批次改用另一图号。',cancelled:'该批次确认不再使用本图号。',
  historical:'该批次的资料已补录。',
} as const;
const lifecycleLabels = {baseline:'首次投入使用',continued:'继续沿用',appeared:'首次投入使用',cancelled:'已取消使用',restored:'重新投入使用',replaced:'被替代',historical:'历史批次补录'} as const;

function DrawingVersionBadge({ state }: { state?: DrawingView['versionStatus'] }) {
  return <span className="drawing-version-badge" data-state={state ?? undefined}>{state ? versionLabels[state] : '—'}</span>;
}

function drawingTimeline(drawing: DrawingDetailView) {
  type Event = NonNullable<DrawingDetailView['lifecycle']>['events'][number];
  type Fact = NonNullable<DrawingDetailView['batchFacts']>[number];
  const nodes = new Map<string,{id:number; name:string; businessDate:string|null; sequenceNumber:number|null; fact?:Fact; event?:Event}>();
  const key = (id:number) => `fact:${id}`;
  for (const fact of drawing.batchFacts ?? []) nodes.set(key(fact.id),{...fact,fact});
  for (const event of drawing.lifecycle?.events ?? []) {
    if (event.kind === 'pending' || event.kind === 'historical') continue;
    const identity = event.materialBatchId == null ? `event:${event.batchId}` : key(event.materialBatchId);
    const node = nodes.get(identity);
    if (node) node.event = event;
    else nodes.set(identity,{id:event.batchId,name:event.batchName,sequenceNumber:event.sequenceNumber,businessDate:event.businessDate,event});
  }
  const timeline = [...nodes.values()];
  const rank = businessBatchRank(timeline);
  if (rank) timeline.sort((a,b)=>rank(b)-rank(a));
  const usage = timeline.filter(node => node.fact ? !node.fact.productConflict && !node.fact.orderUncertain
    : node.event && ['baseline','appeared','continued','restored'].includes(node.event.kind));
  return {timeline,first:rank ? usage.at(-1) : undefined,recent:rank ? usage[0] : undefined};
}

function DrawingLifecycleTimeline({ drawing, onOpen, onReplacement, previewOnly }: {
  drawing: DrawingDetailView; onOpen(id:number):Promise<void>; onReplacement(id:number):void; previewOnly:boolean;
}) {
  const {timeline} = drawingTimeline(drawing);
  const lifecycle = drawing.lifecycle;
  const manualEvents = lifecycle?.systemEvents ?? [];
  return <section className="drawing-detail-group"><h3>03 批次使用记录</h3>
    {timeline.length || manualEvents.length ? <ol className="drawing-closeout-timeline" aria-label="批次生命周期" role="list">
      {timeline.map(node => {
        const event = node.event;
        const current = lifecycle?.state === 'current' && event && lifecycle.latest?.batchId === event.batchId;
        const replacement = event?.replacementId && event.replacementOrigin
          ? event.replacementId * (event.replacementOrigin === 'historical' ? -1 : 1) : null;
        const files = node.fact?.files ?? [];
        const uncertain = Boolean(node.fact?.productConflict || node.fact?.orderUncertain || event?.kind === 'pending');
        return <li key={node.fact ? `fact:${node.fact.id}` : `event:${node.id}`} data-tone={uncertain ? 'uncertain' : current ? 'current' : event?.kind==='replaced' ? 'replaced' : 'history'}>
          {node.businessDate && <time className="drawing-timeline-date" dateTime={node.businessDate}>{node.businessDate}</time>}
          <strong className="drawing-timeline-batch">{node.name}</strong>
          <div className="drawing-timeline-message">
            <strong>{event && event.kind !== 'pending' ? lifecycleLabels[event.kind] : '已识别定稿'}{current && '（当前批次）'}</strong>
            {event && event.kind !== 'pending' && <p className="muted-text">{eventDescriptions[event.kind]}</p>}
            {node.fact?.productConflict && <p>批次与图号的产品归属不一致</p>}
            {node.fact?.orderUncertain && <p>批次业务顺序待核对</p>}
          </div>
          {event?.kind==='replaced' && replacement && replacement !== drawing.id && event.replacementCode &&
            <button type="button" className={`text-button drawing-replacement-link${files.length ? '' : ' drawing-timeline-action'}`} onClick={()=>onReplacement(replacement)}>查看 {event.replacementCode}</button>}
          {files.length > 0 && <details className="drawing-timeline-files">
            <summary>查看定稿 PDF（{files.length}）</summary>
            <ul>{files.map(file=><li key={file.pdfIndexId}><span title={file.relativePath}>{displayFileName(file.fileName)}</span>
              <button type="button" className="text-button" disabled={previewOnly} onClick={()=>void onOpen(file.pdfIndexId)}>打开位置</button></li>)}</ul>
          </details>}
        </li>;
      })}
      {manualEvents.slice().reverse().map(event => <li key={`manual:${event.id}`} data-tone="history">
        <div className="drawing-timeline-date"><DrawingLifecycleTime value={event.recordedAt}/></div>
        <div className="drawing-timeline-message"><strong>人工业务状态变更</strong><p>{drawingStatusPresentation({status:event.newStatus as DrawingView['status'],deletedAt:null,deletionMode:null}).label}</p></div>
      </li>)}
    </ol> : <p className="drawing-empty-detail muted-text">暂无可展示的 03 定稿索引</p>}
  </section>;
}

function DrawingLifecycleTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString('zh-CN', { hour12: false })}</time>;
}

function DrawingStatusBadge({ drawing }: { drawing: DrawingView }) {
  const { state, label } = drawingStatusPresentation(drawing);
  return <span className="status-text drawing-business-badge" data-state={state}
    title={state === 'reserved' ? '仅占号，未正式使用' : undefined}>{label}</span>;
}

function DrawingDetailPanel({associationEditor, onNavigateBom, onReplacement, selected, contextBatchId, contextProductId, editing, onManage, onCancelManage, onSave, staged, onNavigatePdf, errorMessage, previewOnly = false, maintaining, pdfKeyword, setPdfKeyword, pdfCandidates, selectedPdfId,
  setSelectedPdfId, onClose, onStatus, onOpen, onSearchPdf, onAssociate, onHistoricalStatus,
  forceReleaseAction, onBeginDelete, deletionPreview, deletionMode, setDeletionMode, deletionReason, setDeletionReason,
  deletionConfirmation, setDeletionConfirmation, onConfirmDelete, onCancelDelete, onRestore, onError }: {
  onReplacement(id:number):void; onNavigateBom?(target:{productId:number;bomVersionId:number}):void; associationEditor?: import('react').ReactNode; contextBatchId?: number; contextProductId?: number; editing: boolean; onManage(): void; onCancelManage(): void; onSave(): void; staged: Array<{pdfId:number;type:'source'|'outlined'}>; onNavigatePdf?(): void;
  selected: DrawingDetailView; errorMessage: string; previewOnly?: boolean; maintaining: boolean; pdfKeyword: string; setPdfKeyword(value: string): void;
  pdfCandidates: PdfFileView[]; selectedPdfId: string; setSelectedPdfId(value: string): void; onClose(): void;
  onStatus(target: 'active' | 'voided'): Promise<void>; onOpen(id: number | DrawingObservedFileRequest): Promise<void>;
  onSearchPdf(keyword: string): Promise<void>; onAssociate(type: 'source' | 'outlined'): Promise<void>;
  onHistoricalStatus(target: 'active' | 'inactive'): Promise<void>;
  forceReleaseAction?: React.ReactNode;
  onBeginDelete(mode?:'retain_occupied'|'release'): Promise<void>; deletionPreview: DrawingDeletionPreviewView | null;
  deletionMode: 'retain_occupied' | 'release'; setDeletionMode(value: 'retain_occupied' | 'release'): void;
  deletionReason: string; setDeletionReason(value: string): void;
  deletionConfirmation: string; setDeletionConfirmation(value: string): void;
  onConfirmDelete(): Promise<void>; onCancelDelete(): void; onRestore(): Promise<void>;
  onError(message: string): void;
}) {

  const { state, label } = drawingStatusPresentation(selected);
  const {first,recent} = drawingTimeline(selected);
  const judgment = selected.judgmentStatus ?? selected.lifecycle?.judgmentStatus ?? 'undetermined';
  const [requestedStatus,setStatusDraft] = useState<string|null>(null);
  const statusDraft = requestedStatus ?? state;
  const canChangeStatus = !previewOnly && !maintaining && ['reserved', 'active', 'inactive'].includes(state);
  async function saveStatus() {
    if (!canChangeStatus || statusDraft === state || (statusDraft !== 'active' && statusDraft !== 'inactive')) return;
    if (selected.origin === 'historical') await onHistoricalStatus(statusDraft);
    else await onStatus(statusDraft === 'active' ? 'active' : 'voided');
    setStatusDraft(null);
  }
  return <aside id={`drawing-detail-${selected.id}`} className="drawing-maintenance workspace-drawing-detail panel-enter" aria-label="图号详情"
    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <header className="drawing-detail-header">
      <div className="drawing-code-inline"><h2 title={selected.fullCode}>{selected.fullCode}</h2><CopyDrawingCode key={selected.fullCode} code={selected.fullCode} /></div>
      <button className="panel-close drawing-close-icon" aria-label="关闭图号详情" disabled={maintaining} onClick={onClose} type="button"><X size={18} strokeWidth={1.8}/></button>
      {[selected.model,selected.productCategory,selected.mainCategoryName].filter(Boolean).length > 0 &&
        <p className="detail-name">{[selected.model,selected.productCategory,selected.mainCategoryName].filter(Boolean).join(' / ')}</p>}
    </header>
    <dl className="drawing-detail-overview">
      <div><dt>业务状态</dt><dd><DrawingStatusBadge drawing={selected}/></dd></div>
      <div><dt>版本状态</dt><dd><DrawingVersionBadge state={selected.versionStatus ?? selected.lifecycle?.state}/></dd></div>
      {([['首次使用批次',first],['最近使用批次',recent]] as const).map(([heading,batch]) => (
        <div key={heading}><dt>{heading}</dt><dd>{batch?.name ?? '—'}
          {batch?.businessDate && <time dateTime={batch.businessDate}>{batch.businessDate}</time>}</dd></div>
      ))}
    </dl>
    {judgment !== 'normal' && <p className="drawing-judgment-note"><strong>{judgmentLabels[judgment]}</strong>
      <span>{selected.pendingReason ?? selected.lifecycle?.pendingReason ?? '尚无可判定的结案批次证据'}</span></p>}
    {errorMessage && <p className="error-banner" role="alert">{errorMessage}</p>}
    <section className="drawing-detail-group"><h3>01 基础信息</h3><dl className="drawing-detail-attributes">
      <div><dt>SKU</dt><dd>{selected.sku ?? '待补录'}</dd></div><div><dt>型号</dt><dd>{selected.model || '待关联'}</dd></div>
      <div><dt>品牌</dt><dd>{selected.brandName || '未记录'}</dd></div><div><dt>产品类别</dt><dd>{selected.productCategory || '未记录'}</dd></div>
      {selected.v3Evidence?.code && <div><dt>图号编码外观</dt><dd>{selected.v3Evidence.code.appearanceCode} 号</dd></div>}
      {selected.appearanceVersionId != null && <div><dt>已关联外观版本</dt><dd>{selected.appearanceVersionLabel ?? `#${selected.appearanceVersionId}`}</dd></div>}
      <div><dt>主类别</dt><dd>{selected.mainCategoryName || '未记录'}</dd></div><div><dt>项目明细</dt><dd>{selected.projectItemName || '未记录'}</dd></div>
      <div><dt>来源</dt><dd>{selected.origin==='planned'?'正式规划':'历史扫描'}{selected.dictionaryMappingStatus==='unmapped' && ' · 字典待映射'}</dd></div>
      {selected.displayName && ![selected.fullCode,selected.model].includes(selected.displayName) && <div><dt>名称</dt><dd>{selected.displayName}</dd></div>}
    </dl></section>
    <section className="drawing-detail-group"><h3>02 文件信息</h3><CurrentOutlinedFiles contextProductId={contextProductId} contextBatchId={contextBatchId} key={`${selected.origin}-${selected.id}`} selected={selected} onOpen={onOpen} previewOnly={previewOnly} />    {editing && !selected.readOnly && !selected.deletedAt && <section className="drawing-detail-section pdf-association" aria-label="文件维护 / 索引维护"><h3>文件维护<span>关联现有 PDF 索引</span></h3>
      <div className="pdf-search"><input aria-label="搜索现有 PDF" value={pdfKeyword} onChange={(event) => setPdfKeyword(event.target.value)} placeholder="文件名或相对路径" />
        <button className="secondary-button" onClick={() => void onSearchPdf(pdfKeyword).catch((reason) => onError(reason instanceof Error ? reason.message : 'PDF 搜索失败'))} type="button">搜索 PDF</button></div>
      <label><span>现有 PDF 索引</span><select aria-label="现有 PDF 索引" value={selectedPdfId} onChange={(event) => setSelectedPdfId(event.target.value)}><option value="">请选择当前存在的 PDF</option>
        {pdfCandidates.map((file) => <option key={file.id} value={file.id}>{displayFileName(file.fileName)} · {file.relativePath}</option>)}</select></label>
      <div className="drawing-actions"><button className="secondary-button" disabled={!selectedPdfId || maintaining} onClick={() => void onAssociate('source')} type="button">关联为源文件</button>
        <button className="secondary-button" disabled={!selectedPdfId || maintaining} onClick={() => void onAssociate('outlined')} type="button">关联为转曲后文件</button></div>
      {staged.length > 0 && <ul aria-label="待保存 PDF 关联">{staged.map(item => <li key={`${item.pdfId}-${item.type}`}>{displayFileName(pdfCandidates.find(file => file.id === item.pdfId)?.fileName ?? `PDF #${item.pdfId}`)} · {item.type === 'source' ? '源文件' : '转曲后文件'} · 待保存</li>)}</ul>}
</section>}</section>
    <DrawingLifecycleTimeline drawing={selected} onOpen={onOpen} onReplacement={onReplacement} previewOnly={previewOnly}/>
    <section className="drawing-detail-group"><h3>04 BOM关联</h3><dl className="drawing-business-summary">
      <div><dt>首次 BOM</dt><dd>{selected.firstBom ? <button className="text-button" type="button" disabled={!onNavigateBom||previewOnly||maintaining||!selected.firstBom.productId} onClick={()=>{if(selected.firstBom&&onNavigateBom)onNavigateBom({productId:selected.firstBom.productId,bomVersionId:selected.firstBom.id});}}>{selected.firstBom.model} · {selected.firstBom.businessDate??'未记录日期'}</button> : '未进入 BOM'}</dd></div>
    </dl></section>
    <section className="drawing-detail-group"><h3>05 状态与操作</h3>
      <div className="drawing-business-status"><label><span>业务状态</span><select aria-label="图号业务状态"
        disabled={!canChangeStatus} value={statusDraft} onChange={event=>setStatusDraft(event.target.value)}>
        {state !== 'active' && state !== 'inactive' && <option value={state} disabled>{label}</option>}
        {state !== 'deleted' && state !== 'historical' && state !== 'unknown' && <>
          <option value="active">已启用</option><option value="inactive">已停用</option>
        </>}
      </select></label><button type="button" className="primary-button" disabled={!canChangeStatus || statusDraft===state}
        onClick={()=>void saveStatus()}>保存</button></div>{associationEditor}
    <div className="drawing-detail-toolbar">{editing ? <><button className="primary-button" disabled={maintaining} onClick={onSave} type="button">保存并返回详情</button><button className="secondary-button" disabled={maintaining} onClick={onCancelManage} type="button">取消编辑</button></> : <button className="secondary-button" disabled={previewOnly} onClick={onManage} type="button"><Layers size={16} aria-hidden="true"/>改变产品所属</button>}{onNavigatePdf && <button className="secondary-button" type="button" onClick={onNavigatePdf}><FileText size={16} aria-hidden="true"/>查看 PDF 文件</button>}</div>    {<section className={`drawing-detail-section danger-zone${!selected.deletedAt && !deletionPreview ? ' danger-compact' : ''}`}>
      {forceReleaseAction}
      {selected.deletedAt ? <><p>删除方式：{selected.deletionMode === 'release' ? '彻底删除并释放图号' : '删除记录并保留占号'}</p>
        {selected.deletedReason && <p className="muted-text">原因：{selected.deletedReason}</p>}
        <button className="secondary-button" disabled={maintaining} onClick={() => void onRestore()} type="button">恢复记录</button>
        {selected.deletionMode === 'retain_occupied' && !deletionPreview && <button className="text-button danger" disabled={maintaining} onClick={() => void onBeginDelete()} type="button">检查引用并释放占号</button>}</> : null}
      {(!selected.deletedAt || selected.deletionMode === 'retain_occupied') && (!deletionPreview ? !selected.deletedAt && <>
          <button className="text-button danger" disabled={maintaining} onClick={() => void onBeginDelete('retain_occupied')} type="button"><Trash2 size={15} aria-hidden="true"/>删除图号（保留占号）</button><button className="text-button danger" disabled={maintaining} onClick={()=>void onBeginDelete('release')} type="button">取消占号并删除</button></>
          : <div className="drawing-delete-panel">
            <p>{deletionPreview.origin === 'planned' ? '正式规划' : '历史扫描'}</p>
            <DeletionReferenceSummary preview={deletionPreview} />
            {deletionMode==='release'&&deletionPreview.releaseEligible===false ? <><div role="alert" className="error-banner">{(deletionPreview.releaseBlockers??[]).map(item=><p key={item.kind}>{item.message}</p>)}</div>{deletionPreview.deletable&&<button type="button" className="text-button" onClick={()=>setDeletionMode('retain_occupied')}>改为删除图号（保留占号）</button>}<button type="button" className="secondary-button" onClick={onCancelDelete}>取消</button></> : deletionPreview.blockers.length > 0 ? <div className="error-banner">{deletionPreview.blockers.map((item) => <p key={item.kind}>{item.message}</p>)}</div>
              : <>{!selected.deletedAt && <label className="choice-row"><input type="radio" name="drawing-delete-mode" checked={deletionMode === 'retain_occupied'}
                onChange={() => setDeletionMode('retain_occupied')} />删除记录并保留占号</label>}
                <label className="choice-row"><input type="radio" name="drawing-delete-mode" checked={deletionMode === 'release'}
                  onChange={() => setDeletionMode('release')} />彻底删除并释放图号</label>
                <label><span>删除原因（可选）</span><input value={deletionReason} onChange={(event) => setDeletionReason(event.target.value)} /></label>
                {deletionMode === 'release' && <label><span>输入完整图号确认释放</span><input aria-label="输入完整图号确认释放"
                  value={deletionConfirmation} onChange={(event) => setDeletionConfirmation(event.target.value)} /></label>}
                {deletionMode === 'release' && <p className="error-banner">释放后，该号码未来可能被重新规划使用。</p>}
                <div className="drawing-actions"><button className="text-button danger" disabled={maintaining}
                  onClick={() => void onConfirmDelete()} type="button">确认删除</button>
                  <button className="secondary-button" disabled={maintaining} onClick={onCancelDelete} type="button">取消</button></div></>}
          </div>)}
    </section>}
    </section>
  </aside>;
}

function DeletionReferenceSummary({ preview }: { preview: DrawingDeletionPreviewView }) {
  const labels: Array<[string, string]> = [
    ['presentPdf', '当前 PDF'], ['missingPdf', '缺失 PDF'], ['currentBom', '当前 BOM'], ['historicalBom', '历史 BOM'],
    ['deletedBom', '已删除 BOM 保留明细'], ['bomSnapshots', 'BOM 纠错快照'], ['currentMaterial', '当前资料'], ['historicalMaterial', '历史批次'], ['lineage', '图号关系'], ['outboundSnapshot', '历史外发'],
  ];
  return <ul className="deletion-reference-list">{labels.map(([key, label]) => <li key={key}>{label}：{preview.references[key] ?? 0}</li>)}</ul>;
}

function CurrentOutlinedFiles({ selected, onOpen, previewOnly = false }: { selected: DrawingDetailView; contextBatchId?: number; contextProductId?: number; previewOnly?: boolean; onOpen(id: number | DrawingObservedFileRequest): Promise<void> }) {
  const sections=groupDrawingFileSections(selected);
  return <><FileSection title="转曲前文件" selection={sections.source} selected={selected} onOpen={onOpen} previewOnly={previewOnly}/><FileSection title="转曲后文件" selection={sections.outlined} selected={selected} onOpen={onOpen} previewOnly={previewOnly}/></>;
}
function FileSection({title,selection,selected,onOpen,previewOnly=false}:{title:string;selection:DrawingObservedSection;selected:DrawingDetailView;previewOnly?:boolean;onOpen(id:number|DrawingObservedFileRequest):Promise<void>}) {
  const labels:Record<DrawingObservedSection['state'],string>={present:'存在',missing:'已缺失',unindexed:'未建索引',unconfigured:'未配置',unavailable:'无法核验'};
  return <section className="drawing-detail-section drawing-file-section"><h3>{title}<span className={`drawing-file-presence ${selection.state}`}>{labels[selection.state]}</span></h3>
    {selection.state!=='present'&&<p className="muted-text">{selection.message}</p>}
    {!!selection.entries.length&&<ul>{selection.entries.map(entry=>{
      const file=entry.files[0],canOpen=entry.state==='present'&&file?.isPresent;
      const label=entry.usageState==='current'?'当前批次':entry.usageState==='historical'?'历史批次':'待核实';
      return <li key={entry.key} className={`drawing-file-row drawing-batch-file-row ${entry.state}`} data-usage-state={entry.usageState}>
        <span className="drawing-file-identity"><span className="drawing-file-batch">{materialBatchLabel(entry.batchName)}{entry.batchId!==null||title==='转曲后文件'?<small className={`drawing-batch-usage ${entry.usageState}`}>{label}</small>:null}</span>
          {entry.state==='present'?<><strong className="drawing-file-name" title={file?.fileName}>{file ? displayFileName(file.fileName) : null}</strong>{file&&!file.indexed&&<small className="drawing-index-note">存在，未建索引</small>}{entry.files.length>1&&<small>共 {entry.files.length} 份相同内容</small>}</>:<span className="drawing-file-conflict">{entry.message??'文件无法核验'}</span>}
        </span>
        {canOpen&&<button className="text-button" type="button" disabled={previewOnly} title={previewOnly?'Mock 不支持磁盘操作':undefined} aria-label={`打开${title} ${file.fileName} 的位置`} onClick={()=>void onOpen(file.pdfIndexId??{kind:'drawing-file',origin:selected.origin,recordId:Math.abs(selected.id),relativePath:file.relativePath})}>打开位置</button>}
      </li>;
    })}</ul>}
  </section>;
}

function CopyDrawingCode({ code }: { code: string }) {
  const [error, setError] = useState('');
  return <span className="drawing-copy-control" onClick={event => event.stopPropagation()}>
    <button aria-label="复制完整图号" title="复制完整图号" type="button" className="copy-icon-button" onClick={() => {
      void (async () => { try { await navigator.clipboard.writeText(code); setError(''); }
        catch { setError('复制不可用，请选中完整图号复制'); } })();
    }}><Copy size={18} strokeWidth={1.8} aria-hidden="true" /></button>
    {error && <span role="alert" className="drawing-copy-error">{error}</span>}
  </span>;
}

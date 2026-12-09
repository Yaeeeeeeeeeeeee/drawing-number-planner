import { displayFileName } from '../format/pdf-file-name';
import { useEffect, useRef, useState } from 'react';
import { ActionToast } from '../components/ActionToast';
import { PageHeader } from '../components/PageHeader';
import { DataTable } from '../components/DataTable';
import type { PlannerApi } from '../data/client';
import type { PackagingCatalog, PackagingTemplate, TemplateRule } from '../../core/packaging/packaging-types';
import { ConfigEditor, RuleEditor, TemplateEditor, type PackagingLookups } from './packaging/PackagingEditors';
import './packaging/packaging.css';
import './packaging/packaging-catalog.css';
import { dimensionLabel, templateRanges } from './packaging/packaging-dimensions';

const emptyCatalog:PackagingCatalog={templates:[],dimensions:[],rules:[],configs:[]};
const emptyLookups:PackagingLookups={products:[],projects:[],mains:[],brands:[]};
export function PackagingTemplatesPage({api,active=true}:{api:PlannerApi;active?:boolean}) {
  const [catalog,setCatalog]=useState(emptyCatalog);const [lookups,setLookups]=useState(emptyLookups);const [tab,setTab]=useState<'templates'|'rules'|'config'>('templates');
  const [loading,setLoading]=useState(true);const [loadError,setLoadError]=useState('');const [search,setSearch]=useState('');const [project,setProject]=useState('');const [status,setStatus]=useState('all');
  const [templateEditor,setTemplateEditor]=useState<PackagingTemplate|null|false>(false);const [ruleEditor,setRuleEditor]=useState<TemplateRule|null|false>(false);
  const [feedback,setFeedback]=useState<{id:number;message:string;error?:boolean}|null>(null);const [busy,setBusy]=useState(false);
  const [toast,setToast]=useState<{message:string;sequence:number}>({message:'',sequence:0});
  const notify=(message:string)=>setToast(previous=>({message,sequence:previous.sequence+1}));
  const [configProject,setConfigProject]=useState(0);
  const [verifiedRead,setVerifiedRead]=useState<boolean>();
  const [fileStatus,setFileStatus]=useState<Record<number,string>>({});
  const [hasData,setHasData]=useState(false);const loadRequest=useRef(0);
  const packaging=api.packaging;
  const [automation,setAutomation]=useState<{available:boolean;message:string;blocked?:boolean}|null>(null);
  useEffect(()=>{
    if(!active)return;
    let current=true;
    setVerifiedRead(undefined);
    if(packaging?.getAutomation)void packaging.getAutomation().then(result=>{if(current)setAutomation(result);})
      .catch(reason=>{if(current)setAutomation({available:false,message:reason instanceof Error?reason.message:'本机自动化状态读取失败'});});
    return()=>{current=false;};
  },[active,packaging]);
  const load=async(throwOnError=false)=>{
    const request=++loadRequest.current;
    if(!packaging){setLoadError('当前服务尚未提供包材模板接口，请使用配套版本的本地服务。');setLoading(false);return;}
    if(!hasData)setLoading(true);setLoadError('');try{
      const results=await Promise.allSettled([packaging.getCatalog(),api.listProducts({status:'all'}),api.listDictionaries('project_item'),api.listDictionaries('main_category'),api.listDictionaries('brand')]);
      if(request!==loadRequest.current)return;
      const [next,products,projects,mains,brands]=results;
      if(next.status==='fulfilled'){setCatalog(next.value);setHasData(true); if(packaging.templateStatus) void Promise.all(next.value.templates.map(async t=>{try {const result=await packaging.templateStatus(t.id);return [t.id,result.available?'可读取':result.message??'原始文件不可读取'] as const;}catch {return [t.id,'状态检查失败'] as const;}})).then(entries=>{if(request===loadRequest.current)setFileStatus(Object.fromEntries(entries));});}
      setLookups(previous=>({products:products.status==='fulfilled'?products.value:previous.products,projects:projects.status==='fulfilled'?projects.value:previous.projects,mains:mains.status==='fulfilled'?mains.value:previous.mains,brands:brands.status==='fulfilled'?brands.value:previous.brands}));
      const failures=results.flatMap((result,index)=>result.status==='rejected'?[`${['模板与规则','产品','项目','类别','品牌'][index]}：${result.reason instanceof Error?result.reason.message:'读取失败'}`]:[]);
      if(failures.length)throw new Error(failures.join('；'));
    }catch(e){if(request===loadRequest.current){setLoadError(e instanceof Error?e.message:'包材资料加载失败');if(throwOnError)throw e;}}finally{if(request===loadRequest.current)setLoading(false);}
  };
  const reload=()=>load(true);
  useEffect(()=>{if(active)void load();return()=>{loadRequest.current++;};},[api,packaging,active]);
  const visible=(item:{name:string;status:string;projectItemId?:number})=>(!search||item.name.toLowerCase().includes(search.toLowerCase()))&&(status==='all'||status===item.status)&&(!project||item.projectItemId===Number(project));
  const visibleTemplates = catalog.templates.filter(visible);
  const visibleRules = catalog.rules.filter(r=>visible({...r,projectItemId:catalog.templates.find(t=>t.id===r.templateId)?.projectItemId}));
  const projectName=(id:number)=>lookups.projects.find(p=>p.id===id)?.name??`项目 #${id}`;
  return <section className="page-surface page-enter packaging-page packaging-catalog"><PageHeader title="包材模板" description="AIT 模板、匹配规则与项目生成设置"/>
    {loading&&<p role="status">加载包材资料…</p>}{loadError&&<div className="pkg-error" role="alert">{loadError}<button type="button" onClick={()=>void load()}>重新加载</button></div>}
    {hasData&&packaging&&<>
      <div className="pkg-catalog-status">
        <span className="pkg-illustrator-badge" data-verified={verifiedRead===true&&!automation?.blocked} title={automation?.message}>
          Illustrator · {automation?.blocked?'无法确认':verifiedRead===true?'本次读取可用':verifiedRead===false||automation?.available===false?'无法确认':'未检测'}
        </span>
        {automation?.blocked&&<button type="button" disabled={busy} onClick={async()=>{
          setBusy(true);setVerifiedRead(undefined);
          try{setAutomation(await packaging.reconcileAutomation());}
          catch(reason){setAutomation({...automation,message:reason instanceof Error?reason.message:'检查失败'});}
          finally{setBusy(false);}
        }}>检查上次本机操作是否已结束</button>}
      </div>
      <div role="tablist" aria-label="包材资料分类" className="pkg-tabs">{[['templates','AIT 模板管理'],['rules','模板匹配规则'],['config','项目生成设置']].map(([key,label])=><button type="button" role="tab" id={`pkg-tab-${key}`} aria-controls={`pkg-panel-${key}`} aria-selected={tab===key} key={key} onClick={()=>{setTab(key as typeof tab);if(key!=='config')setConfigProject(0);}}>{label}</button>)}</div>
      <div className="pkg-filters" hidden={tab==='config'}><label>搜索<input value={search} placeholder="按名称搜索" onChange={event=>setSearch(event.target.value)}/></label><label>项目明细<select value={project} onChange={event=>setProject(event.target.value)}><option value="">全部项目</option>{lookups.projects.map(p=><option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label><label>状态<select value={status} onChange={event=>setStatus(event.target.value)}><option value="all">全部状态</option><option value="active">启用</option><option value="inactive">停用</option></select></label><button type="button" disabled={busy} onClick={async()=>{setBusy(true);setFeedback(null);try{await reload();}catch(e){setLoadError(e instanceof Error?e.message:'刷新失败');}finally{setBusy(false);}}}>刷新资料</button></div>
      <section role="tabpanel" id="pkg-panel-templates" aria-labelledby="pkg-tab-templates" hidden={tab!=='templates'}><div className="pkg-section-heading"><span className="pkg-muted">共 {visibleTemplates.length} 个模板</span><button type="button" className="primary-button" onClick={()=>setTemplateEditor(null)}>新增 AIT 模板</button></div>
        {templateEditor!==false&&<TemplateEditor key={templateEditor?.id??'new-template'} api={packaging} initial={templateEditor??undefined} catalog={catalog} lookups={lookups}
          open={active&&tab==='templates'} onInspected={setVerifiedRead} onOpenConfig={id=>{setConfigProject(id);setTab('config');}}
          onSaved={async saved=>{
            if(templateEditor===null){setSearch('');setProject('');setStatus('all');}
            setCatalog(previous=>({...previous,templates:previous.templates.some(t=>t.id===saved.id)?previous.templates.map(t=>t.id===saved.id?saved:t):[...previous.templates,saved]}));
            notify('AIT 模板已保存');
            setTemplateEditor(false);
            await load();
          }} onCancel={()=>setTemplateEditor(false)}/>}
        <DataTable tableId="packaging-templates" items={visibleTemplates} columns={[
          {key:'name',label:'模板 / 原始文件',width:220,render:t=><><strong>{t.name}</strong><small title={t.fileName}>{displayFileName(t.fileName)}</small></>},
          {key:'project',label:'资料类别 / 项目',width:180,render:t=><>{lookups.mains.find(m=>m.id===t.mainCategoryId)?.name}<small>{projectName(t.projectItemId)}</small></>},
          {key:'products',label:'适用范围',width:220,render:t=><>{t.brandIds.length?t.brandIds.map(id=>lookups.brands.find(b=>b.id===id)?.name??`品牌 #${id}`).join('、'):'全部品牌'}<small>{t.productIds.length?t.productIds.map(id=>lookups.products.find(p=>p.id===id)?.model??`产品 #${id}`).join('、'):'全部型号'}</small></>},
          {key:'range',label:'尺寸范围',width:240,render:t=><>{templateRanges(catalog,t).map((range,index)=><small key={index}>{range}</small>)}</>},{key:'fileStatus',label:'原始文件状态',width:150,render:t=>fileStatus[t.id]??'待检查'},{key:'status',label:'状态',width:85,render:t=>t.status==='active'?'启用':'停用'},
          {key:'actions',label:'操作',width:190,render:t=><div><div className="pkg-actions"><button type="button" disabled={busy} onClick={()=>setTemplateEditor(t)}>编辑 / 替换 AIT</button><button type="button" disabled={busy} onClick={async()=>{setBusy(true);setFeedback(null);try{const result=await packaging.inspectTemplate(t.id);setVerifiedRead(result.documentRead===true);const issues=result.issues??[];const errors=issues.filter(i=>i.severity==='error');setFeedback({id:t.id,error:errors.length>0,message:`${errors.length?'检查未通过':'本机模板检查完成'}。${issues.map(i=>i.message).join('；')} 对象：${result.fields.map(f=>`${f.objectName} ${f.matches} 个${f.editable?'可编辑':'不可编辑'}`).join('、')}。字体仅检查声明及打开后可观察到的字体，仍需人工核对原始字体。`});}catch(e){setVerifiedRead(false);setFeedback({id:t.id,error:true,message:e instanceof Error?e.message:'检查失败'});}finally{setBusy(false);}}}>本机检查</button></div>{feedback?.id===t.id&&<small role={feedback.error?'alert':'status'} className={feedback.error?'pkg-error':''}>{feedback.message}</small>}</div>},
        ]}/>{catalog.templates.length>0&&!visibleTemplates.length&&<p className="pkg-empty">没有符合筛选条件的 AIT 模板。</p>}{!catalog.templates.length&&<p className="pkg-empty">暂无 AIT 模板。选择 AIT 原始文件，配置完整图号识别与匹配范围。</p>}
      </section>
      <section role="tabpanel" id="pkg-panel-rules" aria-labelledby="pkg-tab-rules" hidden={tab!=='rules'}><div className="pkg-section-heading"><span className="pkg-muted">共 {visibleRules.length} 条规则</span><button type="button" onClick={()=>setRuleEditor(null)}>新增匹配规则</button></div>
        {ruleEditor!==false&&<RuleEditor key={ruleEditor?.id??'new-rule'} api={packaging} initial={ruleEditor??undefined} catalog={catalog} onSaved={async saved=>{
          setCatalog(previous=>({...previous,rules:previous.rules.some(rule=>rule.id===saved.id)?previous.rules.map(rule=>rule.id===saved.id?saved:rule):[...previous.rules,saved]}));
          setRuleEditor(false);
          notify('模板匹配规则已保存');
          await load();
        }} onCancel={()=>setRuleEditor(false)}/>}
        <DataTable tableId="packaging-rules" items={visibleRules} columns={[
          {key:'name',label:'规则名称',width:170,render:r=>r.name},{key:'template',label:'目标模板',width:170,render:r=>catalog.templates.find(t=>t.id===r.templateId)?.name??`模板 #${r.templateId}`},
          {key:'conditions',label:'尺寸条件',width:280,render:r=>r.conditions.map(c=>`${dimensionLabel(catalog.configs.find(config=>config.projectItemId===catalog.templates.find(t=>t.id===r.templateId)?.projectItemId)?.parameters??[],c.key)} ${{lt:'<',lte:'≤',gt:'>',gte:'≥',eq:'=',between:'介于'}[c.operator]} ${c.value}${c.operator==='between'?` 至 ${c.max}`:''}`).join('；')||'固定模板（无尺寸条件）'},
          {key:'swap',label:'长宽互换',width:100,render:r=>r.allowLengthWidthSwap?'允许':'不允许'},{key:'status',label:'状态',width:85,render:r=>r.status==='active'?'启用':'停用'},{key:'actions',label:'操作',width:85,render:r=><button type="button" onClick={()=>setRuleEditor(r)}>编辑规则</button>},
        ]}/>{catalog.rules.length>0&&!visibleRules.length&&<p className="pkg-empty">没有符合筛选条件的匹配规则。</p>}{!catalog.rules.length&&<p className="pkg-empty">暂无匹配规则。多个模板符合条件时由用户明确选择。</p>}
      </section>
      <section role="tabpanel" id="pkg-panel-config" aria-labelledby="pkg-tab-config" hidden={tab!=='config'}><div className="pkg-section-heading"><span className="pkg-muted">已配置 {catalog.configs.length} 个项目</span></div>{templateEditor!==false&&<button type="button" className="secondary-button" onClick={()=>{setConfigProject(0);setTab('templates');}}>返回模板编辑</button>}
        <ConfigEditor api={packaging} catalog={catalog} projects={lookups.projects} requestedProjectId={configProject}
          onSaved={async saved=>{
            setCatalog(previous=>({...previous,configs:[...previous.configs.filter(config=>config.projectItemId!==saved.projectItemId),saved]}));
            await load();
          }}/></section>
      <ActionToast key={toast.sequence} message={toast.message}/>
    </>}
  </section>;
}

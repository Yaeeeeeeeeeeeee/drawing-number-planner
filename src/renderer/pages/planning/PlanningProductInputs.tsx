import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {PlanningDraftInput,WhiteDrawingBase} from '../../../core/planning/planning-types';
import {ProductLinePicker} from '../../components/ProductLinePicker';
import type {DictionaryItemView,ProductView} from '../../data/client';
import type {PackagingApi} from '../../data/packaging-client';
import {BatchProjectActions} from './BatchProjectActions';
import {isConfiguredProject,newPlanningGroup,newPlanningProject,planningWhiteKey,whiteColorName,type DraftGroup,type DraftProject} from './planning-workspace-state';

interface ProductsProps {
  draft:PlanningDraftInput;
  products:ProductView[];
  appearances:DictionaryItemView[];
  disabled:boolean;
  onChange(next:PlanningDraftInput):void;
  onSelect(id:number):void;
}

function modelName(product:ProductView|undefined,id:number) {
  return product?.model??`产品 ${id}`;
}

function dictionaryOptions(items:DictionaryItemView[]) {
  return items.map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>);
}

function productRequirements(product:ProductView|undefined,appearanceId:number|undefined) {
  if(!product)return '产品记录不可用';
  return [product.status!=='active'?'产品已停用':'',!product.brandId?'缺少品牌':'',!product.productSizeId?'缺少品类尺寸':'',!appearanceId?'产品档案缺少外观':''].filter(Boolean).join('；');
}

export function PlanningProducts({draft,products,appearances,disabled,onChange,onSelect}:ProductsProps) {
  const [category,setCategory]=useState('');
  const selectedIds=draft.groups.map(group=>group.productId);
  const candidates=[
    ...products.filter(product=>product.status==='active'||selectedIds.includes(product.id)),
    ...selectedIds.filter(id=>!products.some(product=>product.id===id)).map(id=>({id,model:modelName(undefined,id),productCategory:'未分类'})),
  ];
  const visible=candidates.filter(product=>!category||product.productCategory===category);
  const updateSelection=(ids:number[])=>{
    const groups=ids.flatMap(id=>{
      const existing=draft.groups.find(group=>group.productId===id);
      if(existing)return [existing];
      const product=products.find(item=>item.id===id);
      return product?[newPlanningGroup(product)]:[];
    });
    onChange({...draft,groups,activeProductId:groups.some(group=>group.productId===draft.activeProductId)?draft.activeProductId:groups[0]?.productId});
  };

  return <fieldset disabled={disabled} className="planning-inputs planning-product-step">
    <div className="planning-fields"><label>产品类别<select aria-label="产品类别" value={category} onChange={event=>{
      const next=event.target.value;
      setCategory(next);
    }}><option value="">全部类别</option>{[...new Set(candidates.map(product=>product.productCategory).filter(Boolean))].map(name=><option key={name}>{name}</option>)}</select></label></div>
    <ProductLinePicker collapsible products={visible} mode="multiple" label="产品型号" selectedIds={selectedIds} onChange={updateSelection} disabled={disabled}/>
    {draft.groups.length>0&&<section className="planning-selected-products" aria-label="产品档案信息">
      <header className="planning-section-title"><h3>产品档案信息</h3><span>已选 {draft.groups.length} 个型号</span></header>
      {draft.groups.map(group=>{
        const product=products.find(item=>item.id===group.productId);
        const issue=productRequirements(product,group.appearanceId);
        const configured=group.rows.filter(isConfiguredProject).length;
        const active=group.productId===(selectedIds.includes(draft.activeProductId??0)?draft.activeProductId:selectedIds[0]);
        return <button type="button" className="planning-product-card" key={group.productId} aria-pressed={active}
          onClick={()=>onSelect(group.productId)}>
          <span className="planning-card-heading"><strong>{[product?.brandName,modelName(product,group.productId)].filter(Boolean).join(' · ')}</strong>
            <span className={configured?'planning-pass':'planning-pending'}>{configured?`已配置 ${configured} 项`:'待配置'}</span>
          </span>
          <span className="planning-card-facts">
            <span><span>SKU</span><strong>{product?.sku??'未填写'}</strong></span>
            <span><span>品类尺寸</span><strong>{product?.productSizeName??'—'}</strong></span>
            <span><span>固定外观</span><strong>{product?.defaultAppearanceName??appearances.find(item=>item.id===product?.defaultAppearanceId)?.name??'—'}</strong></span>
          </span>
          {issue&&<span className="planning-pending">{issue}</span>}
        </button>;
      })}
    </section>}
  </fieldset>;
}

interface ProjectsProps {
  group?:DraftGroup;
  groups:DraftGroup[];
  products:ProductView[];
  mains:DictionaryItemView[];
  projects:DictionaryItemView[];
  colors:DictionaryItemView[];
  packaging?:PackagingApi;
  disabled:boolean;
  editRow?:string;
  onGroups(groups:DraftGroup[]):void;
  onFocus(row:DraftProject):void;
  whiteBases:Record<string,WhiteDrawingBase[]>;
  whiteError:Record<string,string>;
  onLoadWhite(row:DraftProject):void;
}

export function PlanningProjects({group,groups,products,mains,projects,colors,packaging,disabled,editRow,onGroups,onFocus,whiteBases,whiteError,onLoadWhite}:ProjectsProps) {
  const focusRef=useRef<HTMLSelectElement>(null);
  useEffect(()=>{if(editRow)focusRef.current?.focus();},[group?.productId,editRow]);
  const apply=(next:DraftGroup)=>onGroups(groups.map(item=>item.productId===next.productId?next:item));
  const update=(id:string,patch:Partial<DraftProject>)=>{
    if(!group)return;
    const target=group.rows.find(row=>row.clientId===id);
    apply({...group,rows:group.rows.map(row=>row.clientId===id?{...row,...patch}:patch.shareWhite!==undefined&&row.projectItemId&&row.projectItemId===target?.projectItemId?{...row,shareWhite:patch.shareWhite,whiteBase:undefined}:row)});
  };
  const model=group?modelName(products.find(product=>product.id===group.productId),group.productId):'';
  const renderRow=(row:DraftProject,index:number):ReactNode=>{
    if(!group)return null;
    const number=index+1,key=planningWhiteKey(group,row),bases=whiteBases[key]??[],color=colors.find(item=>item.id===row.colorId);
    const nonWhite=color&&!whiteColorName(color.name);
    const baseValue=row.whiteBase?`${row.whiteBase.origin}:${row.whiteBase.id}`:'';
    const fields=[
      ['主类别',<select ref={row.clientId===editRow?focusRef:undefined} aria-label={`第 ${number} 行主类别`} value={row.mainCategoryId??''} onChange={event=>update(row.clientId,{mainCategoryId:Number(event.target.value)||undefined,projectItemId:undefined,whiteBase:undefined})}><option value="">请选择</option>{dictionaryOptions(mains)}</select>],
      ['项目明细',<select aria-label={`第 ${number} 行项目明细`} disabled={!row.mainCategoryId} value={row.projectItemId??''} onChange={event=>update(row.clientId,{projectItemId:Number(event.target.value)||undefined,whiteBase:undefined})}><option value="">请选择</option>{dictionaryOptions(projects.filter(item=>item.parentId===row.mainCategoryId))}</select>],
      ['颜色',<select aria-label={`第 ${number} 行颜色`} value={row.colorId??''} onChange={event=>update(row.clientId,{colorId:Number(event.target.value)||undefined,whiteBase:undefined})}><option value="">请选择</option>{dictionaryOptions(colors)}</select>],
      ['备注',<input aria-label={`第 ${number} 行备注`} maxLength={1000} value={row.notes??''} onChange={event=>update(row.clientId,{notes:event.target.value})}/>],
    ] as const;
    const remove=<button type="button" className="text-button" aria-label={`删除项目 ${number}`} onClick={()=>apply({...group,rows:group.rows.filter(item=>item.clientId!==row.clientId)})}>移除</button>;
    const sharing=<div className="planning-sharing">
      {nonWhite&&<label><input type="checkbox" aria-label={`第 ${number} 行独立占号`} checked={row.shareWhite===false} onChange={event=>update(row.clientId,{shareWhite:!event.target.checked,whiteBase:undefined})}/>独立占号</label>}
      {row.shareWhite!==false&&nonWhite&&row.projectItemId&&<>
        <button type="button" className="text-button" onClick={()=>onLoadWhite(row)}>查看真实白色基准</button>
        <label>白色基准<select aria-label={`第 ${number} 行白色基准`} value={baseValue} onChange={event=>{
          const base=bases.find(item=>`${item.origin}:${item.id}`===event.target.value);
          update(row.clientId,{whiteBase:base?{origin:base.origin,id:base.id}:undefined});
        }}>
          <option value="">使用唯一的真实白色记录</option>
          {row.whiteBase&&!bases.some(item=>`${item.origin}:${item.id}`===baseValue)&&<option value={baseValue}>已选白色基准</option>}
          {bases.map(item=><option key={`${item.origin}:${item.id}`} value={`${item.origin}:${item.id}`}>{item.fullCode} · {item.displayName}</option>)}
        </select></label>
        {whiteError[key]&&<p role="alert" className="error-banner">{whiteError[key]}</p>}
      </>}
    </div>;
    const focus=()=>onFocus(row);
    return <tr key={row.clientId} onFocus={focus}>
      <th scope="row">{number}</th>{fields.map(([label,control])=><td key={label}>{control}</td>)}
      <td>{nonWhite?sharing:'—'}</td><td>{remove}</td>
    </tr>;
  };
  return <>
    <div className="planning-section-title"><h2>配置项目</h2>{group&&<button type="button" disabled={disabled||group.rows.length>=100}
      onClick={()=>apply({...group,rows:[...group.rows,newPlanningProject()]})}>添加项目</button>}</div>
    {!group?<p>请先选择产品型号</p>:<>
      <p className="planning-configured-model"><strong>{model} 项目</strong> <span>{group.rows.length} 项</span></p>
      <fieldset disabled={disabled} className="planning-inputs" aria-label={`${model} 项目`}>
          <BatchProjectActions key={group.productId} group={group} groups={groups} products={products} mains={mains} projects={projects} packaging={packaging} disabled={disabled} onGroups={onGroups}/>
          <div className="planning-edit-table planning-project-table"><table aria-label={`${model} 项目配置`}>
            <colgroup><col className="planning-project-number"/><col/><col/><col className="planning-project-color"/><col/><col className="planning-project-sharing"/><col className="planning-project-actions"/></colgroup>
            <thead><tr><th scope="col">序号</th><th scope="col">主类别</th><th scope="col">项目明细</th><th scope="col">颜色</th><th scope="col">备注</th><th scope="col">白色共用</th><th scope="col">操作</th></tr></thead>
            <tbody>{group.rows.length?group.rows.map(renderRow):<tr><td colSpan={7}>请添加项目或从包材模板导入。</td></tr>}</tbody>
          </table></div>
      </fieldset>
    </>}
  </>;
}

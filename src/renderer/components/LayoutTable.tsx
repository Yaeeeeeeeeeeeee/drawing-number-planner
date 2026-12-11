import {RotateCcw} from 'lucide-react';
import {Children,cloneElement,isValidElement,useEffect,useRef,useState,type ReactNode,type ReactElement,type TableHTMLAttributes} from 'react';
import {columnDefault,columnMinimum,columnAlignment,useTableLayout,type LayoutColumn} from './useTableLayout';
import './table-layout.css';
export function TableCellContent({columnKey,children}:{columnKey:string;children:ReactNode}){
 if(/action|operation/i.test(columnKey))return <div className="table-cell-actions">{children}</div>;
 const limited=/(name|batch|file)/i.test(columnKey)&&!/(count|type|path|status)/i.test(columnKey);
 const interactive=(node:ReactNode):number=>Children.toArray(node).reduce<number>((count,child)=>{if(!isValidElement(child))return count;const props=child.props as any;if(props['data-table-no-clamp'])return count+2;return count+(['button','a','input','select'].includes(String(child.type))?1:interactive(props.children));},0);
 if(!limited||interactive(children)>1)return <>{children}</>;
 const text=(node:ReactNode):string=>Children.toArray(node).map(child=>typeof child==='string'||typeof child==='number'?String(child):isValidElement(child)?text((child.props as any).children):'').join(' ');
 return <div className="table-cell-two-lines" title={text(children)}>{children}</div>;
}
export type {LayoutColumn} from './useTableLayout';
export {resetTableLayouts} from './useTableLayout';
/** Raw-table adapter: direct cells follow columns; spanning detail/spacer rows remain intact. */
export function LayoutTable({tableId,columns,children,showLayoutTools=true,resetOnHeaderContextMenu=true,...props}:Omit<TableHTMLAttributes<HTMLTableElement>,'children'>&{tableId:string;columns:LayoutColumn[];showLayoutTools?:boolean;resetOnHeaderContextMenu?:boolean;children?:ReactNode|((columns:LayoutColumn[])=>ReactNode)}){
 const ref=useRef<HTMLTableElement>(null);
 const [available,setAvailable]=useState(0);
 const {layout,displayedWidths,resize,move,reset}=useTableLayout(tableId,columns,available);
 useEffect(()=>{
  const container=ref.current?.parentElement;if(!container)return;
  const measure=()=>{
   const table=ref.current;if(!table)return;
   const style=getComputedStyle(container),tableStyle=getComputedStyle(table);
   const borderWidth=(side:'Left'|'Right')=>['none','hidden'].includes(tableStyle[`border${side}Style`])?0:parseFloat(tableStyle[`border${side}Width`])||0;
   // Collapsed borders contribute half their width outside the columns.
   const borders=borderWidth('Left')+borderWidth('Right');
   const tableEdges=tableStyle.borderCollapse==='collapse'?borders/2:borders;
   setAvailable(Math.max(0,container.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-tableEdges));
  };
  measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
  observer?.observe(container);window.addEventListener('resize',measure);
  return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};
 },[]);
 const activeResize=useRef<(()=>void)|null>(null);useEffect(()=>()=>activeResize.current?.(),[]);
 const dragging=useRef<string|null>(null);const [target,setTarget]=useState<{key:string;after:boolean}|null>(null);
 const ordered=layout.order.map(k=>columns.find(c=>c.key===k)).filter((c): c is LayoutColumn=>Boolean(c&&!c.hidden));
 const measuredWidths=()=>{const widths={...displayedWidths};ref.current?.querySelectorAll<HTMLElement>('thead [data-column-key]').forEach(cell=>{if(cell.closest('table')!==ref.current)return;const width=cell.getBoundingClientRect().width;if(width>0)widths[cell.dataset.columnKey!]=width;});return widths;};
 const fit=(key:string)=>{const column=columns.find(c=>c.key===key)!;let width=columnMinimum(column);ref.current?.querySelectorAll<HTMLElement>('[data-column-key]').forEach(cell=>{if(cell.dataset.columnKey!==key||cell.closest('table')!==ref.current)return;const clone=cell.cloneNode(true) as HTMLElement;clone.querySelectorAll('.table-column-resizer').forEach(node=>node.remove());Object.assign(clone.style,{position:'fixed',left:'-10000px',width:'max-content',maxWidth:'none',whiteSpace:'nowrap',display:'block'});clone.querySelectorAll<HTMLElement>('*').forEach(node=>Object.assign(node.style,{maxWidth:'none',whiteSpace:'nowrap',display:'block',webkitLineClamp:'unset'}));document.body.appendChild(clone);const measured=clone.getBoundingClientRect().width;clone.remove();const overflow=Math.max(cell.scrollWidth,...Array.from(cell.querySelectorAll<HTMLElement>('*')).map(node=>node.scrollWidth));width=Math.max(width,measured+32,overflow>cell.clientWidth?overflow+16:0);});resize(key,width,false);};
 const adapt=(node:ReactNode):ReactNode=>Children.map(node,child=>{if(!isValidElement(child))return child;const el=child as ReactElement<any>;if(el.type==='table')return el;
 if(el.type==='tr'){
 const cells=Children.toArray(el.props.children);if(cells.length!==(typeof children==='function'?ordered.length:columns.length)||cells.some(c=>isValidElement(c)&&Number((c.props as any).colSpan)>1))return el;
 return cloneElement(el,{},ordered.map(c=>{const keyed=cells.find(x=>isValidElement(x)&&(x.props as any)['data-column-key']===c.key);const cell=keyed??cells[columns.findIndex(x=>x.key===c.key)];if(!isValidElement(cell))return cell;const original=cell as ReactElement<any>;const header=original.type==='th'&&original.props.scope!=='row';
 return cloneElement(original,{key:c.key,'data-column-key':c.key,style:{...original.props.style,textAlign:columnAlignment(c)},...(header?{'aria-label':c.label,title:original.props.title??(c.locked?'固定边界列；拖动右侧调整列宽': '拖动调整列顺序；Alt+左右键移动；拖动右侧调整列宽'),draggable:!c.locked,onContextMenu:resetOnHeaderContextMenu?(e:any)=>{e.preventDefault();reset();}:undefined,onDragStart:(e:any)=>{if((e.target as HTMLElement).closest('.table-column-resizer')){e.preventDefault();return;}dragging.current=c.key;e.dataTransfer?.setData('text/plain',c.key);},onDragOver:(e:any)=>{if(c.locked)return;e.preventDefault();const bounds=e.currentTarget.getBoundingClientRect();setTarget({key:c.key,after:e.clientX>bounds.left+bounds.width/2});},onDrop:(e:any)=>{e.preventDefault();if(dragging.current&&target)move(dragging.current,target.key,target.after);dragging.current=null;setTarget(null);},onDragEnd:()=>{dragging.current=null;setTarget(null);},onKeyDown:(e:any)=>{if(e.altKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();const delta=e.key==='ArrowLeft'?-1:1;const adjacent=ordered[ordered.findIndex(x=>x.key===c.key)+delta];if(adjacent)move(c.key,adjacent.key,delta>0);}},tabIndex:0,className:[original.props.className,!c.locked?'table-column-movable':'',target?.key===c.key?(target.after?'column-insert-after':'column-insert-before'):''].filter(Boolean).join(' ')}:{})},header?<><span className="table-heading-label"><span className="table-heading-text">{original.props.children}</span></span><span role="separator" aria-label={`调整${c.label}列宽`} aria-orientation="vertical" aria-valuenow={displayedWidths[c.key]} aria-valuemin={columnMinimum(c)} aria-valuemax={available>0?Math.max(columnMinimum(c),available-ordered.filter(other=>other.key!==c.key).reduce((sum,other)=>sum+columnMinimum(other),0)):3000} tabIndex={0} className="table-column-resizer" title="拖动调整列宽；双击适应内容；方向键微调" draggable={false} onClick={e=>e.stopPropagation()} onDoubleClick={e=>{e.stopPropagation();fit(c.key);}} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();const widths=measuredWidths();resize(c.key,widths[c.key]+(e.key==='ArrowLeft'?-10:10),false,widths);}if(e.key==='Home'){e.preventDefault();resize(c.key,columnDefault(c),false,measuredWidths());}}} onPointerDown={e=>{e.preventDefault();e.stopPropagation();activeResize.current?.();const widths=measuredWidths();const start=e.clientX,width=widths[c.key];const update=(event:PointerEvent)=>resize(c.key,width+event.clientX-start,true,widths);const finish=()=>{window.removeEventListener('pointermove',update);window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',finish);activeResize.current=null;};activeResize.current=finish;window.addEventListener('pointermove',update);window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish);}}/></>:<TableCellContent columnKey={c.key}>{original.props.children}</TableCellContent>);
 }));}
 if(el.props.children)return cloneElement(el,{},adapt(el.props.children));return el;});
 return <table {...props} ref={ref} className={`layout-table ${props.className??''}`} style={{...props.style,width:ordered.reduce((n,c)=>n+displayedWidths[c.key],0),minWidth:'100%'}}>{showLayoutTools&&<caption className="table-layout-caption"><div className="table-layout-controls"><button type="button" className="text-button table-layout-reset" onClick={event=>{event.stopPropagation();reset();}}><RotateCcw size={14} strokeWidth={1.8} aria-hidden="true"/>恢复默认表格布局</button></div></caption>}<colgroup>{ordered.map(c=><col key={c.key} style={{width:displayedWidths[c.key]}}/>)}</colgroup>{adapt(typeof children==='function'?children(ordered):children)}</table>;
}

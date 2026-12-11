import { useCallback, useSyncExternalStore } from 'react';
export interface LayoutColumn {hidden?:boolean;insertAfter?:string;fill?:boolean;key:string;label:string; width?:number; minWidth?:number; align?:'left'|'center'|'right'; locked?:'start'|'end'}
export function columnAlignment(c:LayoutColumn){
 if(c.align)return c.align;
 if(/^(sku|model|brand|name|fileName|filename)$/i.test(c.key))return 'left';
 if(/status|count|quantity|date|time|created|updated|color|action|operation|select|checkbox|^qty$/i.test(c.key))return 'center';
 return c.align??'left';
}
/** Fit preferences to the usable container, overflowing only when actual minima require it.
 * Defaults retain trailing fill; user widths scale their spare space above minima. */
export function fitColumnWidths(columns:LayoutColumn[],widths:Record<string,number>,available:number,fixed=false){
 const result=Object.fromEntries(columns.map(c=>[c.key,Math.max(columnMinimum(c),widths[c.key]??columnDefault(c))]));
 if(!columns.length||available<=0)return result;
 const minimum=columns.reduce((sum,c)=>sum+columnMinimum(c),0);
 const budget=Math.max(available,minimum);
 const total=columns.reduce((sum,c)=>sum+result[c.key],0);
 if(!fixed&&total<=budget){result[(columns.find(column=>column.fill)??columns.at(-1)!).key]+=budget-total;return result;}
 const spare=budget-minimum;
 let weights=columns.map(c=>result[c.key]-columnMinimum(c));
 let weightTotal=weights.reduce((sum,width)=>sum+width,0);
 if(!weightTotal){weights=columns.map(c=>columnDefault(c)-columnMinimum(c));weightTotal=weights.reduce((sum,width)=>sum+width,0);}
 return Object.fromEntries(columns.map((c,index)=>[c.key,columnMinimum(c)+(weightTotal?spare*weights[index]/weightTotal:index===columns.length-1?spare:0)]));
}
/** A resize borrows or returns space to the other columns instead of growing the table. */
export function redistributeColumnWidths(columns:LayoutColumn[],widths:Record<string,number>,key:string,width:number,available:number){
 const column=columns.find(c=>c.key===key);if(!column)return widths;
 if(available<=0)return {...widths,[key]:Math.max(columnMinimum(column),Math.min(3000,width))};
 const others=columns.filter(c=>c.key!==key);
 const otherMinimum=others.reduce((sum,c)=>sum+columnMinimum(c),0);
 const budget=Math.max(available,otherMinimum+columnMinimum(column));
 const receiver=[...others].reverse().find(c=>!(/^(select|selection|checkbox)$/i.test(c.key)||c.locked==='start'&&columnDefault(c)===columnMinimum(c)));
 const current=widths[key]??columnDefault(column);
 const next=others.length?Math.max(columnMinimum(column),Math.min(budget-otherMinimum,width)):budget;
 if(next<current){
  if(!receiver)return widths;
  return {...widths,[key]:next,[receiver.key]:(widths[receiver.key]??columnDefault(receiver))+current-next};
 }
 return {...fitColumnWidths(others,widths,budget-next,true),[key]:next};
}
export interface TableLayout {fixed?:boolean;order:string[];widths:Record<string,number>}
const PREFIX='table-layout:v1:';
export function columnMinimum(c:LayoutColumn){return c.minWidth??(c.locked==='start'?48:80);}
export function columnDefault(c:LayoutColumn){return Math.max(columnMinimum(c),c.width??(c.locked==='start'?48:c.locked==='end'?180:160));}
export function normalizeLayout(columns:LayoutColumn[],value?:unknown):TableLayout{
 const stored=value as Partial<TableLayout>&{version?:number}|undefined;
 const valid=stored?.version===1?stored:undefined;
 const keys=columns.map(c=>c.key);const order=[...new Set(Array.isArray(valid?.order)?valid.order.filter(k=>keys.includes(k)):[])];
 // New columns follow their default neighbour without resetting the user's existing order.
 for(const [index,key] of keys.entries()){
  if(order.includes(key))continue;
  const predecessor=columns[index].insertAfter;
  const after=predecessor?order.indexOf(predecessor):-1;
  const next=keys.slice(index+1).find(candidate=>order.includes(candidate));
  order.splice(after>=0?after+1:next?order.indexOf(next):order.length,0,key);
 }
 const pinned=(lock:'start'|'end')=>columns.filter(c=>c.locked===lock).map(c=>c.key);
 return {...(valid?.fixed===true?{fixed:true}:{}),order:[...pinned('start'),...order.filter(k=>!columns.find(c=>c.key===k)?.locked),...pinned('end')],widths:Object.fromEntries(columns.map(c=>{const w=valid?.widths?.[c.key];return[c.key,typeof w==='number'&&Number.isFinite(w)?Math.max(columnMinimum(c),w):columnDefault(c)];}))};
}
const changeEvent = 'table-layout:change';
const fallbackLayouts = new Map<string, string | null>();

function storedLayout(tableId: string): string | null {
  if (fallbackLayouts.has(tableId)) return fallbackLayouts.get(tableId) ?? null;
  try { return localStorage.getItem(PREFIX + tableId); }
  catch { return null; }
}

function announceLayout(tableId?: string) {
  window.dispatchEvent(new CustomEvent(changeEvent, { detail: tableId }));
}

export function resetTableLayouts(tableId?: string) {
  const keys = tableId ? [tableId] : [...fallbackLayouts.keys()];
  for (const key of keys) fallbackLayouts.set(key, null);
  try {
    const storedKeys = tableId ? [PREFIX + tableId] : Object.keys(localStorage).filter(key => key.startsWith(PREFIX));
    for (const key of storedKeys) localStorage.removeItem(key);
    for (const key of keys) fallbackLayouts.delete(key);
  } catch { /* Keep the in-memory reset if storage cannot be cleared. */ }
  announceLayout(tableId);
}

function useStoredLayout(tableId: string) {
  const subscribe = useCallback((onChange: () => void) => {
    const receive = (event: Event) => {
      const updatedId = (event as CustomEvent<string | undefined>).detail;
      if (!updatedId || updatedId === tableId) onChange();
    };
    window.addEventListener(changeEvent, receive);
    return () => window.removeEventListener(changeEvent, receive);
  }, [tableId]);
  const snapshot = useCallback(() => storedLayout(tableId), [tableId]);
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

function parseLayout(value: string | null): unknown {
  try { return value ? JSON.parse(value) : undefined; }
  catch { return undefined; }
}

export function useHasResizedTable(tableId: string) {
  const layout = parseLayout(useStoredLayout(tableId)) as (Partial<TableLayout> & { version?: number }) | undefined;
  return layout?.version === 1 && layout.fixed === true;
}

function saveLayout(tableId: string, layout: TableLayout) {
  const value = JSON.stringify({ version: 1, ...layout });
  if (value === storedLayout(tableId)) return;
  try {
    localStorage.setItem(PREFIX + tableId, value);
    fallbackLayouts.delete(tableId);
  } catch { fallbackLayouts.set(tableId, value); }
  announceLayout(tableId);
}

export function useTableLayout(tableId: string, columns: LayoutColumn[], available = 0) {
  const layout = normalizeLayout(columns, parseLayout(useStoredLayout(tableId)));
  const ordered = layout.order.map(key => columns.find(c => c.key === key)).filter((c): c is LayoutColumn => Boolean(c && !c.hidden));
  const displayedWidths = fitColumnWidths(ordered, layout.widths, available, layout.fixed);
  const resize = (key: string, width: number, snap = true, baseWidths?: Record<string, number>) => {
    if (available > 0 && available <= ordered.reduce((sum, c) => sum + columnMinimum(c), 0)) return;
    const column = ordered.find(c => c.key === key);
    if (!column) return;
    const previous = normalizeLayout(columns, parseLayout(storedLayout(tableId)));
    const currentWidths = fitColumnWidths(ordered, previous.widths, available, previous.fixed);
    const recommended = columnDefault(column);
    const next = snap && Math.abs(width - recommended) <= 6 ? recommended : width;
    const widths = redistributeColumnWidths(ordered, baseWidths ?? currentWidths, key, next, available);
    if (ordered.every(c => Math.abs(widths[c.key] - currentWidths[c.key]) < 0.5)) return;
    saveLayout(tableId, { ...previous, fixed: true, widths: { ...previous.widths, ...widths } });
  };
  const move = (key: string, target: string, after = false) => {
    if (columns.find(c => c.key === key)?.locked || columns.find(c => c.key === target)?.locked || key === target) return;
    const previous = normalizeLayout(columns, parseLayout(storedLayout(tableId)));
    const order = previous.order.filter(k => k !== key);
    order.splice(order.indexOf(target) + (after ? 1 : 0), 0, key);
    saveLayout(tableId, { ...previous, order });
  };
  return { layout, displayedWidths, resize, move, reset: () => resetTableLayouts(tableId) };
}

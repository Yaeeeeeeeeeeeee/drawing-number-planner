import { useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import type { BatchPlanningPreview, BatchPlanningCheck } from '../../../core/planning/planning-types';
import type { DictionaryItemView } from '../../data/client';
import { DataTable } from '../../components/DataTable';
import { resetTableLayouts } from '../../components/useTableLayout';

interface PlanningChecksProps {
  preview: BatchPlanningPreview;
  projects: DictionaryItemView[];
  colors: DictionaryItemView[];
  busy: boolean;
  failedOnly: boolean;
  onFocus(row: BatchPlanningCheck): void;
  onRecheck(row: BatchPlanningCheck): void;
  onEdit(row: BatchPlanningCheck): void;
  onRemove(row: BatchPlanningCheck): void;
}

export function PlanningChecks({ preview, projects, colors, busy, failedOnly, onFocus, onRecheck, onEdit, onRemove }: PlanningChecksProps) {
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  const groups = preview.groups.map(group => ({ ...group,
    visibleRows: failedOnly ? group.rows.filter(row => !row.available) : group.rows,
  })).filter(group => group.visibleRows.length);
  return <div className="planning-check-groups">
    {groups.length === 0 && <p>{failedOnly ? '没有未通过的项目。' : '暂无待检查项目。'}</p>}
    {groups.map(group => {
      const expanded = !collapsed.has(group.productId);
      const tableId = `planning-checks-${group.productId}`;
      const name = group.model || `产品 ${group.productId}`;
      return <section key={group.productId} className="planning-check-group" aria-label={`${name} 检查结果`}>
        <div className="planning-check-group-heading">
          <button type="button" className="text-button planning-check-group-toggle" aria-expanded={expanded}
            aria-controls={tableId} onClick={() => setCollapsed(previous => {
              const next = new Set(previous);
              if (next.has(group.productId)) next.delete(group.productId);
              else next.add(group.productId);
              return next;
            })}><ChevronDown size={16} aria-hidden="true" /><strong>{name}</strong></button>
          <span>{group.rows.filter(row => row.available).length} / {group.rows.length} 项通过</span>
          <button type="button" className="text-button table-layout-reset" onClick={() => resetTableLayouts(tableId)}>
            <RotateCcw size={14} aria-hidden="true" />恢复默认表格布局
          </button>
        </div>
        <div id={tableId} hidden={!expanded}>
          <DataTable tableId={tableId} showLayoutTools={false}
            items={group.visibleRows.map(row => ({ ...row, id: row.clientId }))} onRowClick={onFocus} columns={[
              { key:'project',label:'项目',width:114,minWidth:54,align:'left',render:row=>projects.find(item=>item.id===row.projectItemId)?.name??'待选择' },
              { key:'color',label:'颜色',width:67,minWidth:42,align:'center',render:row=>colors.find(item=>item.id===row.colorId)?.name??'待选择' },
              { key:'drawingNo',label:'完整图号',width:192,minWidth:100,align:'left',render:row=><span className="planning-code" title={row.fullCode}>{row.fullCode??'—'}</span> },
              { key:'sequence',label:'推荐流水号',width:84,minWidth:54,align:'center',render:row=>row.sequence?String(row.sequence).padStart(3,'0'):'—' },
              { key:'status',label:'查重状态',width:100,minWidth:58,align:'center',render:row=><span className={`planning-check-status ${row.available?'passed':'failed'}`}>{row.available?row.shared?'共用已有图号':'可占用':'未通过'}</span> },
              { key:'reason',label:'冲突原因',width:170,minWidth:59,fill:true,align:'left',render:row=><span title={row.error?.message}>{row.error?.message??'—'}</span> },
              { key:'actions',label:'操作',width:138,minWidth:62,align:'center',render:row=>!row.available&&<div className="planning-check-row-actions">
                <button type="button" className="text-button" disabled={busy} onClick={event=>{event.stopPropagation();onEdit(row);}}>去补充</button>
                <button type="button" className="text-button" disabled={busy} onClick={event=>{event.stopPropagation();onRecheck(row);}}>单项重查</button>
                <button type="button" className="text-button planning-danger" disabled={busy} onClick={event=>{event.stopPropagation();onRemove(row);}}>移除</button>
              </div> },
            ]}/>
        </div>
      </section>;
    })}
  </div>;
}

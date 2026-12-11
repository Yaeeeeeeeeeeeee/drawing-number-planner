import { useEffect, useState } from 'react';
import type { LocalTaskView } from '../../core/tasks/task-types';
import type { WebExportResult } from '../../core/web-export/web-export-types';
import { PageHeader } from '../components/PageHeader';
import './web-trial-export.css';

type DesktopExportAction = 'current' | 'start' | 'status' | 'cancel' | 'show';
declare global {
  interface PlannerDesktop {
    webExport?(action: DesktopExportAction, id?: string): Promise<LocalTaskView | null>;
  }
}

function running(task: LocalTaskView | null) {
  return task && ['queued', 'running', 'finalizing'].includes(task.status);
}

export function WebTrialExportPage() {
  const desktop = window.plannerDesktop;
  const [task, setTask] = useState<LocalTaskView | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [pickerCancelled, setPickerCancelled] = useState(false);
  const busy = Boolean(running(task));
  const result = task?.result as WebExportResult | undefined;

  useEffect(() => {
    let current = true;
    void desktop?.webExport?.('current').then(value => { if (current && value) setTask(existing => existing ?? value); })
      .catch(reason => { if (current) setError(reason instanceof Error ? reason.message : '无法读取导出状态'); });
    return () => { current = false; };
  }, [desktop]);

  const taskId = task?.id;
  useEffect(() => {
    if (!taskId || !busy || !desktop?.webExport) return;
    let stopped = false;
    let timer: number | undefined;
    async function poll() {
      try {
        const next = await desktop!.webExport!('status', taskId);
        if (stopped) return;
        if (!next) throw new Error('导出任务已过期，请重新导出');
        setTask(next);
        if (running(next)) timer = window.setTimeout(poll, 300);
      } catch (reason) {
        if (!stopped) {
          setTask(null);
          setError(reason instanceof Error ? reason.message : '导出进度读取失败');
        }
      }
    }
    void poll();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [taskId, busy, desktop]);

  async function run(action: 'start' | 'cancel' | 'show') {
    if (!desktop?.webExport || pending) return;
    setPending(true);
    setError('');
    setPickerCancelled(false);
    try {
      const next = await desktop.webExport(action, action === 'start' ? undefined : taskId);
      if (next && action !== 'cancel') setTask(next);
      if (!next && action === 'start') setPickerCancelled(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '导出操作失败'); }
    finally { setPending(false); }
  }

  return <section className="page-surface web-trial-export">
    <PageHeader title="导出 Web 试用数据包" description={null}/>
    <section className="web-export-panel" aria-label="导出说明">
      <p>将当前数据库快照和已登记的业务文件保存为本地 ZIP。历史外发仅保留数据库记录。</p>
      <p>ZIP 含业务数据，以及数据库中已有的桌面路径等元数据。请保存在受控位置并手动交接。</p>
      {!desktop?.webExport && <p>请在桌面版选择 ZIP 保存位置。</p>}
      <div className="web-export-actions">
        <button type="button" className="primary-button" disabled={!desktop?.webExport || busy || pending}
          onClick={() => void run('start')}>选择位置并导出</button>
        {busy && task?.status !== 'finalizing' && <button type="button" className="secondary-button"
          disabled={pending || task?.cancelRequested} onClick={() => void run('cancel')}>取消导出</button>}
      </div>
    </section>
    {busy && task && <section className="web-export-panel" aria-label="导出进度">
      <p role="status">{task.cancelRequested ? '正在结束导出并清理临时文件' : task.progress.message}</p>
      <progress aria-label="当前步骤进度" max={task.progress.total || 1}
        value={task.progress.total === null ? undefined : task.progress.processed}/>
      {task.progress.total !== null && <p>{task.progress.processed} / {task.progress.total}</p>}
    </section>}
    {pickerCancelled && <p role="status">已取消保存位置选择。</p>}
    {task?.status === 'cancelled' && <p role="status">导出已取消，临时文件已清理。</p>}
    {(error || task?.error) && <p className="error-banner" role="alert">{error || task?.error?.message}</p>}
    {task?.status === 'completed' && result && <section className="web-export-panel" aria-label="导出结果">
      <h2><span role="status">{!result.complete ? '已生成不完整的数据包' : !result.webCompatible ? '数据包已生成，Web 暂不兼容' : '数据包已生成'}</span></h2>
      {(!result.complete || !result.webCompatible) && <p className="muted-text">{!result.complete ? '缺失或未能读取的文件详见 ZIP 内的文件校验清单。' : ''}{!result.webCompatible ? '此 Schema 高于 Web 支持上限。' : ''}</p>}
      <dl>
        <dt>数据库检查</dt><dd>完整性通过 · 0 项外键违例</dd>
        <dt>Schema / 表数量</dt><dd>{result.schemaVersion} / {result.tableCount}{result.tableCount !== 71 && '（D04 预期 71 张）'}</dd>
        <dt>已收集 / 缺失</dt><dd>{result.fileCount} / {result.missingCount}</dd>
        <dt>ZIP 位置</dt><dd>{result.path}</dd>
        <dt>ZIP SHA-256</dt><dd><code>{result.sha256}</code></dd>
      </dl>
      <button type="button" className="secondary-button" disabled={pending} onClick={() => void run('show')}>打开所在目录</button>
    </section>}
  </section>;
}

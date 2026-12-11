import { ChevronDown, FolderOpen, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';

import type { ConfirmHistoricalProductCandidateView, DictionaryItemView, HistoricalProductCandidateView } from '../../data/client';

type Candidate = HistoricalProductCandidateView;
const tabs = [
  { id: 'all', label: '全部' },
  { id: 'pending', label: '待确认' },
  { id: 'ambiguous', label: '有歧义' },
] as const;
type Tab = typeof tabs[number]['id'];
type Disclosure = { key: string; details: boolean; form: boolean };
type ConfirmFields = Pick<ConfirmHistoricalProductCandidateView, 'brandId' | 'productSizeId' | 'defaultAppearanceId'>;
const candidateKey = (candidate: Candidate) => JSON.stringify([candidate.productCategory, candidate.sku, candidate.model]);

export function HistoricalProductsDrawer({ open, items, loading, loadError, dictionaries, dictionaryError,
  onClose, onRetry, onRetryDictionaries, onConfirm, onManual }: {
  open: boolean;
  items: Candidate[];
  loading: boolean;
  loadError: string;
  dictionaries: readonly DictionaryItemView[][];
  dictionaryError: string;
  onClose(): void;
  onRetry(): void;
  onRetryDictionaries(): void;
  onConfirm(candidate: Candidate, fields: ConfirmFields): Promise<number>;
  onManual(candidate: Candidate): void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [tab, setTab] = useState<Tab>('all');
  const [expanded, setExpanded] = useState<Disclosure | null>(null);
  const [remember, setRemember] = useState(false);
  const [brand, setBrand] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    if (open) {
      setTab('all');
      setExpanded(null);
      setMessage('');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) dialog.close();
  }, [open]);

  const pending = items.filter(item => !item.ambiguous);
  const ambiguous = items.filter(item => item.ambiguous);
  const byTab = { all: [...pending, ...ambiguous], pending, ambiguous };

  function toggle(key: string, section: 'details' | 'form') {
    setMessage('');
    setExpanded(current => {
      const card = current?.key === key ? current : { key, details: false, form: false };
      return { ...card, [section]: !card[section] };
    });
  }

  return createPortal(<dialog ref={panel} className="history-drawer" aria-labelledby={title}
    {...{ closedby: 'any' }}
    onClose={event => { if (!event.currentTarget.open && open) onClose(); }}
    onClick={event => {
      const dialog = event.currentTarget;
      if ('closedBy' in HTMLDialogElement.prototype || event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }}>
    <header className="history-drawer-heading">
      <div><h2 id={title}>识别历史产品</h2>
        <button autoFocus type="button" className="text-button history-drawer-close" aria-label="关闭识别历史产品" onClick={() => panel.current?.close()}>
          <X size={19} aria-hidden="true"/>
        </button>
      </div>
      <nav className="history-candidate-tabs" aria-label="历史产品分类">
        {tabs.map(({ id, label }) => <button key={id} type="button" className="text-button" aria-pressed={tab === id}
          onClick={() => { setTab(id); setExpanded(null); setMessage(''); }} disabled={busy}>{label}（{byTab[id].length}）</button>)}
      </nav>
    </header>
    <div className="history-drawer-body">
      {loading && <p role="status" className="muted-text">正在读取候选…</p>}
      {loadError && <p role="alert" className="error-banner">{loadError} <button type="button" className="text-button" onClick={onRetry}>重试</button></p>}
      {message && <p role="status" className="success-banner">{message}</p>}
      {!loading && !loadError && !byTab[tab].length && <p className="muted-text">暂无{tab === 'pending' ? '待确认' : tab === 'ambiguous' ? '有歧义的' : ''}历史产品候选。</p>}
      {byTab[tab].map(candidate => {
        const key = candidateKey(candidate);
        const detailsOpen = expanded?.key === key && expanded.details;
        const formOpen = expanded?.key === key && expanded.form;
        return <article key={key} className="history-candidate" data-ambiguous={candidate.ambiguous} data-editing={formOpen}>
          <div className="history-candidate-summary">
            <div className="history-candidate-identity">
              <strong>{candidate.sku}</strong><span>{candidate.model} · {candidate.productCategory}</span>
            </div>
            <button type="button" className="text-button history-candidate-evidence" aria-expanded={detailsOpen} disabled={busy}
              onClick={() => toggle(key, 'details')}>
              <FolderOpen size={15} aria-hidden="true"/>{candidate.historicalDrawingCount} 个历史图号<ChevronDown size={14} aria-hidden="true"/>
            </button>
            {candidate.ambiguous
              ? <button type="button" className="secondary-button" disabled={busy} onClick={() => { panel.current?.close(); onManual(candidate); }}>手动建档</button>
              : <button type="button" className="secondary-button" disabled={busy} aria-expanded={formOpen}
                  aria-label={formOpen ? `收起 ${candidate.model}` : `确认建立 ${candidate.model}`}
                  onClick={() => toggle(key, 'form')}>{formOpen ? '收起' : '确认建立'}</button>}
          </div>
          {candidate.ambiguous && <p className="history-candidate-warning">同一 SKU 对应多个历史目录。</p>}
          {detailsOpen && <div className="history-candidate-details">
            当前候选接口仅提供图号数量，暂无原始目录路径和图号明细。
          </div>}
          {formOpen && <HistoricalConfirmation key={key} candidate={candidate} dictionaries={dictionaries}
            dictionaryError={dictionaryError} onRetryDictionaries={onRetryDictionaries}
            initialBrand={remember && dictionaries[0].some(option => String(option.id) === brand) ? brand : ''} remember={remember} onRemember={setRemember}
            onBrand={setBrand} busy={busy} onCancel={() => toggle(key, 'form')}
            onSubmit={async fields => {
              setBusy(true);
              try {
                const count = await onConfirm(candidate, fields);
                setExpanded(null);
                setMessage(`已建立 ${candidate.model}，关联 ${count} 个历史图号。`);
              } finally { setBusy(false); }
            }}/>}
        </article>;
      })}
    </div>
  </dialog>, document.body);
}

function HistoricalConfirmation({ candidate, dictionaries, dictionaryError, onRetryDictionaries, initialBrand,
  remember, onRemember, onBrand, busy, onCancel, onSubmit }: {
  candidate: Candidate;
  dictionaries: readonly DictionaryItemView[][];
  dictionaryError: string;
  onRetryDictionaries(): void;
  initialBrand: string;
  remember: boolean;
  onRemember(value: boolean): void;
  onBrand(value: string): void;
  busy: boolean;
  onCancel(): void;
  onSubmit(fields: ConfirmFields): Promise<void>;
}) {
  const [fields, setFields] = useState({ brandId: initialBrand, productSizeId: '', defaultAppearanceId: '' });
  const [error, setError] = useState('');
  const definitions = [
    ['brandId', '品牌'], ['productSizeId', '品类尺寸'], ['defaultAppearanceId', '默认外观'],
  ] as const;
  const valid = definitions.every(([key], index) => dictionaries[index].some(option => String(option.id) === fields[key]));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || dictionaryError || busy) return;
    setError('');
    try {
      await onSubmit({ brandId: Number(fields.brandId), productSizeId: Number(fields.productSizeId),
        defaultAppearanceId: Number(fields.defaultAppearanceId) });
    } catch (reason) { setError(reason instanceof Error ? reason.message : '历史产品确认失败'); }
  }

  return <form className="history-confirm-form" aria-label={`确认建立 ${candidate.model}`} onSubmit={submit}>
    <fieldset disabled={busy}>
      <div className="history-confirm-fields">
        {definitions.map(([key, label], index) => <label key={key}>{label}
          <select aria-label={`历史产品${label}`} required value={fields[key]} onChange={event => {
            const value = event.target.value;
            setFields(current => ({ ...current, [key]: value }));
            if (key === 'brandId' && remember) onBrand(value);
          }}>
            <option value="">请选择</option>
            {dictionaries[index].map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>)}
      </div>
      <label className="history-remember-brand">
        <input type="checkbox" checked={remember} onChange={event => {
          onRemember(event.target.checked);
          onBrand(event.target.checked ? fields.brandId : '');
        }}/>记住上次所选品牌
      </label>
      {dictionaryError && <p className="error-banner" role="alert">{dictionaryError} <button className="text-button" type="button" onClick={onRetryDictionaries}>重试加载字典</button></p>}
      {error && <p role="alert" className="error-banner">{error}</p>}
      <div className="history-confirm-actions">
        <button className="secondary-button" type="button" onClick={onCancel}>取消</button>
        <button className="primary-button" type="submit" disabled={!valid || Boolean(dictionaryError)}>确认建立产品档案</button>
      </div>
    </fieldset>
  </form>;
}

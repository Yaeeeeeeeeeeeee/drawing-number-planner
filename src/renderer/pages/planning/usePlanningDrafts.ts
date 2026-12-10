import { useEffect, useRef, useState } from 'react';
import type { PlanningDraftInput } from '../../../core/planning/planning-types';
import type { PlanningWorkspaceApi } from '../../data/planning-client';
import { emptyPlanningDraft } from './planning-workspace-state';

const message = (error: unknown) => error instanceof Error ? error.message : '草稿保存失败';

export function usePlanningDrafts(api: PlanningWorkspaceApi) {
  const [draft, setDraft] = useState(emptyPlanningDraft);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [removing, setRemoving] = useState(false);
  const revision = useRef<number | undefined>(undefined);
  const saved = useRef('');
  const pending = useRef<PlanningDraftInput | undefined>(undefined);
  const running = useRef<Promise<void> | undefined>(undefined);
  const deleting = useRef(false);
  const requests = useRef(0);
  const live = useRef(true);

  const load = async () => {
    const request = ++requests.current;
    setError('');
    try {
      const result = await api.getPlanningDraft('unified');
      if (!live.current || request !== requests.current) return;
      const stored = result.draft?.input;
      const input = stored ? { ...stored, step: stored.step >= 3 ? 3 as const : 1 as const } : emptyPlanningDraft();
      revision.current = result.revision;
      saved.current = JSON.stringify(input);
      setDraft(input);
      setReady(true);
      setHasSavedDraft(Boolean(stored?.groups.length));
      setStatus(stored ? '草稿已恢复，请重新检查图号及基础资料' : '');
    } catch (reason) {
      if (live.current && request === requests.current) setError(message(reason));
    }
  };

  useEffect(() => {
    live.current = true;
    void load();
    return () => { live.current = false; requests.current++; };
  }, [api]);

  const pump = () => {
    if (running.current || deleting.current) return;
    const work = async () => {
      while (pending.current && !deleting.current) {
        const input = pending.current;
        pending.current = undefined;
        if (JSON.stringify(input) === saved.current) continue;
        if (live.current) { setStatus('正在保存草稿…'); setError(''); }
        try {
          const result = await api.savePlanningDraft('unified', input, revision.current);
          revision.current = result.draft.revision;
          saved.current = JSON.stringify(input);
          if (live.current) {
            setHasSavedDraft(Boolean(input.groups.length));
            setStatus(input.groups.length ? '草稿已保存' : '没有待保存的草稿');
          }
        } catch (reason) {
          pending.current ??= input;
          if (live.current) { setStatus('草稿尚未保存'); setError(message(reason)); }
          break;
        }
      }
    };
    running.current = work().finally(() => { running.current = undefined; });
  };

  useEffect(() => {
    if (ready && !deleting.current && JSON.stringify(draft) !== saved.current) {
      pending.current = draft;
      pump();
    }
  }, [api, draft, ready]);

  const remove = async () => {
    if (deleting.current) return;
    deleting.current = true;
    setRemoving(true);
    pending.current = undefined;
    try {
      await running.current;
      pending.current = undefined;
      const result = await api.deletePlanningDraft('unified', revision.current);
      const input = emptyPlanningDraft();
      revision.current = result.revision;
      saved.current = JSON.stringify(input);
      setDraft(input);
      setHasSavedDraft(false);
      setError('');
      setStatus('草稿已删除，正式图号保持不变');
    } catch (reason) {
      setError(message(reason));
      throw reason;
    } finally {
      deleting.current = false;
      if (live.current) setRemoving(false);
    }
  };

  return { draft, ready, status, error, removing, hasDraft: hasSavedDraft || draft.groups.length > 0,
    update: (next: PlanningDraftInput) => { if (!deleting.current) setDraft(next); },
    reload: load,
    retry: () => { if (!deleting.current) { pending.current = draft; pump(); } },
    remove,
  };
}

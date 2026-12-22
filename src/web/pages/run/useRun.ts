// Run data on the client: initial load, live events from teammates, presence,
// and an offline outbox so a tablet that loses Wi-Fi keeps working (actions that
// don't need a password are queued and sent, idempotently, when it reconnects).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { api, ApiError, getTransport, newId } from '../../api.ts';
import { projectRun, type Action, type RunEvent } from '../../../shared/run.ts';
import type { ProcedureContent } from '../../../shared/schema.ts';
import type { User } from '../../session.tsx';

export interface RunInfo {
  id: string;
  runNo: number;
  title: string;
  unitSerial: string;
  unitId: string | null;
  unitName: string | null;
  retestOf: string | null;
  retestAnomalyNumber: number | null;
  retestAnomalyTitle: string | null;
  dryRun: boolean;
  procedureId: string;
  procedureNumber: string;
  procedureTitle: string;
  versionId: string;
  versionNo: number;
  versionStatus: string;
  contentHash: string;
  startedAt: string;
  startedByName: string;
  status: string;
  result: string | null;
  endedAt: string | null;
  headHash: string;
}

export interface Presence {
  userId: string;
  name: string;
  stepKey: string | null;
  at: number;
}

interface Queued {
  clientEventId: string;
  deviceTime: string;
  action: Action;
}

const outboxKey = (runId: string) => `aig-outbox-${runId}`;

export function useRun(runId: string, user: User) {
  const [run, setRun] = useState<RunInfo | null>(null);
  const [content, setContent] = useState<ProcedureContent | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [online, setOnline] = useState(true);
  const flushing = useRef(false);

  const merge = useCallback((incoming: RunEvent[]) => {
    if (!incoming.length) return;
    setEvents((prev) => {
      const seen = new Set(prev.map((e) => e.seq));
      const add = incoming.filter((e) => !seen.has(e.seq));
      if (!add.length) return prev;
      return [...prev, ...add].sort((a, b) => a.seq - b.seq);
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/api/runs/${runId}`);
      setRun(d.run);
      setContent(d.content);
      setEvents(d.events);
      setApprovals(d.versionApprovals);
      setPresence(d.presence ?? []);
      setError(null);
      setOnline(true);
    } catch (e) {
      setError(e);
    }
  }, [runId]);

  useEffect(() => {
    load();
    idbGet<Queued[]>(outboxKey(runId)).then((q) => q?.length && setQueue(q));
  }, [load, runId]);

  // live updates
  useEffect(() => {
    return getTransport().subscribeRun(runId, {
      onEvent: (e) => {
        merge([e]);
        setOnline(true);
      },
      onPresence: (p) => setPresence(p),
      onReconnect: () => load(),
    });
  }, [runId, merge, load]);

  // keep run summary (status/result) in step with events
  const state = useMemo(() => {
    if (!content) return null;
    // queued (offline) actions are shown optimistically after the confirmed log
    const last = events.length ? events[events.length - 1].seq : 0;
    const pseudo: RunEvent[] = queue.map((q, i) => {
      const { type, ...payload } = q.action as any;
      return {
        seq: last + i + 1,
        type,
        stepKey: payload.stepKey ?? payload.targetStepKey ?? null,
        actorId: user.id,
        actorName: user.name,
        payload,
        auth: { method: 'session' },
        deviceTime: q.deviceTime,
        serverTime: q.deviceTime,
        clientEventId: q.clientEventId,
        prevHash: '',
        hash: '',
      };
    });
    return projectRun(content, [...events, ...pseudo]);
  }, [content, events, queue, user.id, user.name]);

  const saveQueue = useCallback(
    (q: Queued[]) => {
      setQueue(q);
      idbSet(outboxKey(runId), q).catch(() => {});
    },
    [runId],
  );

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      let q = (await idbGet<Queued[]>(outboxKey(runId))) ?? [];
      while (q.length) {
        const item = q[0];
        try {
          const r = await api.post(`/api/runs/${runId}/actions`, item);
          merge([r.event]);
          setOnline(true);
        } catch (e) {
          if (e instanceof ApiError && e.status === 0) {
            setOnline(false);
            break; // still offline
          }
          // the server refused it (e.g. a teammate already changed the step) — drop it and report
          setError(new Error(`A queued action was not accepted: ${(e as Error).message}`));
        }
        q = q.slice(1);
        saveQueue(q);
      }
    } finally {
      flushing.current = false;
    }
  }, [runId, merge, saveQueue]);

  useEffect(() => {
    if (!queue.length) return;
    const t = setInterval(flush, 5000);
    const on = () => flush();
    window.addEventListener('online', on);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', on);
    };
  }, [queue.length, flush]);

  /** Submit an action. Throws ApiError with a plain-English message if refused. */
  const submit = useCallback(
    async (action: Action, auth: { password?: string; signAs?: { email: string; password: string } } = {}) => {
      const item: Queued = { clientEventId: newId(), deviceTime: new Date().toISOString(), action };
      try {
        const r = await api.post(`/api/runs/${runId}/actions`, { ...item, ...auth });
        merge([r.event]);
        setOnline(true);
        return r.event as RunEvent;
      } catch (e) {
        if (e instanceof ApiError && e.status === 0 && !auth.password && !auth.signAs) {
          setOnline(false);
          const q = [...((await idbGet<Queued[]>(outboxKey(runId))) ?? []), item];
          saveQueue(q);
          return null;
        }
        throw e;
      }
    },
    [runId, merge, saveQueue],
  );

  // presence: tell teammates which step I'm looking at
  const focusRef = useRef<string | null>(null);
  const sendPresence = useCallback(
    (stepKey: string | null, leaving = false) => {
      focusRef.current = stepKey;
      api.post(`/api/runs/${runId}/presence`, { stepKey, leaving }).catch(() => {});
    },
    [runId],
  );
  useEffect(() => {
    sendPresence(null);
    const t = setInterval(() => sendPresence(focusRef.current), 20_000);
    return () => {
      clearInterval(t);
      sendPresence(null, true);
    };
  }, [sendPresence]);

  return { run, content, events, approvals, presence, state, error, setError, submit, reload: load, queue, online, sendPresence };
}

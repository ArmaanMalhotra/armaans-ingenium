// Run data on the client: initial load, live events from teammates, presence,
// and an offline outbox so a tablet that loses Wi-Fi keeps working (actions that
// don't need a password are queued and sent, idempotently, when it reconnects).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { get as idbGet, set as idbSet, update as idbUpdate } from 'idb-keyval';
import { api, ApiError, getTransport, newId } from '../../api.ts';
import { projectRun, type Action, type RunEvent } from '../../../shared/run.ts';
import { rememberLocalFile } from '../../ui.tsx';
import { Outbox, wholeUpTo, type Queued } from './outbox.ts';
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

const outboxKey = (runId: string) => `aig-outbox-${runId}`;

export function useRun(runId: string, user: User) {
  const [run, setRun] = useState<RunInfo | null>(null);
  const [content, setContent] = useState<ProcedureContent | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const [approvals, setApprovals] = useState<any[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [online, setOnline] = useState(true);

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
      // an event can arrive live while this request is on its way
      setEvents((prev) => [...d.events, ...prev.filter((e) => e.seq > (d.events.at(-1)?.seq ?? 0))]);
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
  }, [load]);

  const outbox = useMemo(
    () =>
      new Outbox(
        { get: () => idbGet<Queued[]>(outboxKey(runId)), set: (q) => idbSet(outboxKey(runId), q), update: (fn) => idbUpdate<Queued[]>(outboxKey(runId), fn) },
        user.id,
        async (item) => {
          try {
            if (item.file) await api.upload(item.file.blob, item.file.name);
            const r = await api.post(`/api/runs/${runId}/actions`, { clientEventId: item.clientEventId, deviceTime: item.deviceTime, action: item.action, seenSeq: item.seenSeq, seenIds: item.seenIds });
            merge([r.event]);
            return { ok: true };
          } catch (e) {
            return { ok: false, status: e instanceof ApiError ? e.status : 0, message: (e as Error).message };
          }
        },
        setQueue,
      ),
    [runId, user.id, merge],
  );
  const waiting = useMemo(() => queue.filter((x) => x.userId === user.id && !x.refused), [queue, user.id]);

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

  // An event can be missing between others when the live stream dropped. Fetch the whole list again.
  useEffect(() => {
    if (!events.length || wholeUpTo(events) === events[events.length - 1].seq) return;
    const t = setTimeout(load, 700); // it may only be late
    return () => clearTimeout(t);
  }, [events, load]);

  // keep run summary (status/result) in step with events
  const state = useMemo(() => {
    if (!content) return null;
    // queued (offline) actions are shown optimistically after the confirmed log
    const last = events.length ? events[events.length - 1].seq : 0;
    const pseudo: RunEvent[] = waiting.map((q, i) => {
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
  }, [content, events, waiting, user.id, user.name]);

  const flush = useCallback(async () => setOnline(await outbox.flush()), [outbox]);

  // Send anything left over from last time, then retry while something is waiting.
  useEffect(() => {
    outbox.load().then((q) => {
      for (const x of q) if (x.file) rememberLocalFile((x.action as any).attachmentId, x.file.blob);
      return flush();
    });
  }, [outbox, flush]);
  useEffect(() => {
    if (!waiting.length) return;
    const t = setInterval(flush, 5000);
    window.addEventListener('online', flush);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', flush);
    };
  }, [waiting.length, flush]);

  /** Submit an action. Throws ApiError with a plain-English message if refused. */
  const submit = useCallback(
    async (action: Action, { online: mustBeOnline, file, ...auth }: { password?: string; signAs?: { email: string; password: string }; online?: boolean; file?: { blob: Blob; name: string } } = {}) => {
      // What the signer has on screen: everything up to the first gap, and what this device has not sent yet.
      const seenSeq = action.type === 'step_signed' ? wholeUpTo(eventsRef.current) : undefined;
      const seenIds = seenSeq !== undefined && waiting.length ? waiting.map((q) => q.clientEventId) : undefined;
      const item: Queued = { clientEventId: newId(), ...(seenSeq !== undefined ? { seenSeq } : {}), ...(seenIds ? { seenIds } : {}), deviceTime: new Date().toISOString(), action, userName: user.name, ...(file ? { file } : {}) };
      if (file) rememberLocalFile((action as any).attachmentId, file.blob);
      const needsServer = !!auth.password || !!auth.signAs || !!mustBeOnline;
      // Earlier offline actions go first, so the record keeps the order things happened in.
      if (waiting.length && !(await outbox.flush())) {
        if (needsServer) throw new ApiError(`${waiting.length} earlier action(s) on this device are still waiting to be sent. ${mustBeOnline ? 'A timer uses the server’s clock, so it' : 'Signing with a password'} needs a connection.`, 0);
        await outbox.add(item);
        return null;
      }
      try {
        if (file) await api.upload(file.blob, file.name);
        const { file: _, ...send } = item;
        const r = await api.post(`/api/runs/${runId}/actions`, { ...send, ...auth });
        merge([r.event]);
        setOnline(true);
        return r.event as RunEvent;
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) {
          setOnline(false);
          if (!needsServer) {
            await outbox.add(item);
            return null;
          }
        }
        throw e;
      }
    },
    [runId, merge, outbox, waiting, user.name],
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

  return { run, content, events, approvals, presence, state, error, setError, submit, reload: load, queue, waiting, discard: (id: string) => outbox.discard(id), online, sendPresence };
}

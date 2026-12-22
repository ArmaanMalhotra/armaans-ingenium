// Talking to the API. Two transports behind one interface:
//  - "http": a normal server (fetch + cookies, Server-Sent Events for live updates)
//  - "inproc": the GitHub Pages demo, where the whole API runs inside this page.
// Pages never care which one is in use.

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface LiveHandlers {
  onEvent?: (e: any) => void;
  onPresence?: (p: any[]) => void;
  onTelemetry?: (points: any[]) => void;
  onSnapshot?: (channels: any[]) => void;
  onReconnect?: () => void;
}

export interface Transport {
  kind: 'http' | 'inproc';
  fetch(path: string, init?: RequestInit): Promise<Response>;
  subscribeRun(runId: string, h: LiveHandlers): () => void;
  subscribeTelemetry(h: LiveHandlers): () => void;
}

const httpTransport: Transport = {
  kind: 'http',
  fetch: (path, init) => fetch(path, { credentials: 'same-origin', ...init }),
  subscribeRun(runId, h) {
    let es: EventSource | null = null;
    let closed = false;
    let lastSeq = 0;
    let retry: any;
    const open = () => {
      es = new EventSource(`/api/runs/${runId}/stream${lastSeq ? `?after=${lastSeq}` : ''}`);
      es.addEventListener('event', (m) => {
        const e = JSON.parse((m as MessageEvent).data);
        lastSeq = Math.max(lastSeq, e.seq);
        h.onEvent?.(e);
      });
      es.addEventListener('presence', (m) => h.onPresence?.(JSON.parse((m as MessageEvent).data)));
      es.onerror = () => {
        es?.close();
        if (!closed) retry = setTimeout(() => {
          h.onReconnect?.();
          open();
        }, 2000);
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      es?.close();
    };
  },
  subscribeTelemetry(h) {
    let es: EventSource | null = null;
    let closed = false;
    let retry: any;
    const open = () => {
      es = new EventSource('/api/telemetry/stream');
      es.addEventListener('snapshot', (m) => h.onSnapshot?.(JSON.parse((m as MessageEvent).data)));
      es.addEventListener('telemetry', (m) => h.onTelemetry?.(JSON.parse((m as MessageEvent).data)));
      es.onerror = () => {
        es?.close();
        if (!closed) retry = setTimeout(open, 3000);
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      es?.close();
    };
  },
};

let transport: Transport = httpTransport;
export function setTransport(t: Transport) {
  transport = t;
}
export function getTransport() {
  return transport;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await transport.fetch(path, init);
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection.', 0);
  }
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError((data && (data as any).error) || `Request failed (${res.status})`, res.status);
  return data as T;
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T = any>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T = any>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T = any>(path: string) => request<T>('DELETE', path),
  /** Fetch binary content (PDFs, attachments) as a Blob. */
  async blob(path: string): Promise<Blob> {
    const res = await transport.fetch(path);
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        msg = (await res.json()).error ?? msg;
      } catch {}
      throw new ApiError(msg, res.status);
    }
    return res.blob();
  },
  async upload(file: File | Blob, filename?: string): Promise<{ id: string; filename: string; mime: string; size: number }> {
    const fd = new FormData();
    fd.append('file', file, filename ?? (file as File).name ?? 'file');
    return request('POST', '/api/attachments', fd);
  },
};

/** Open a binary API resource in a new tab (works for both transports). */
export async function openBlob(path: string, download?: string) {
  if (transport.kind === 'http' && !download) {
    window.open(path, '_blank', 'noopener');
    return;
  }
  const blob = await api.blob(path);
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement('a');
    a.href = url;
    a.download = download;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else {
    window.open(url, '_blank', 'noopener');
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function uuidV4(): string {
  // crypto.randomUUID() only exists on HTTPS/localhost; plain-HTTP LAN installs need this.
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function newId(): string {
  return uuidV4();
}

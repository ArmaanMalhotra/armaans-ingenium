// Small shared UI kit (Tailwind). Keep pages consistent by using these.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api, getTransport } from './api.ts';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success' | 'warning';
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:bg-indigo-300',
  secondary: 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-500 disabled:bg-red-300',
  success: 'bg-emerald-600 text-white hover:bg-emerald-500 disabled:bg-emerald-300',
  warning: 'bg-amber-500 text-white hover:bg-amber-400 disabled:bg-amber-200',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  busy,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  const sz = size === 'sm' ? 'px-2.5 py-1 text-xs' : size === 'lg' ? 'px-5 py-3 text-base' : 'px-3.5 py-2 text-sm';
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg font-medium shadow-sm transition disabled:cursor-not-allowed pointer-coarse:min-h-11 pointer-coarse:min-w-11', sz, BTN[variant], className)}
    >
      {busy && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={cx('animate-spin', className)} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

export function Card({ title, actions, children, className, padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

const BADGE: Record<string, string> = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  purple: 'bg-purple-50 text-purple-700 ring-purple-200',
};

export function Badge({ color = 'gray', children, className }: { color?: keyof typeof BADGE | string; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', BADGE[color] ?? BADGE.gray, className)}>{children}</span>;
}

/** Colour + label for any status-ish value used across the app. */
export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  if (!status) return null;
  const map: Record<string, [string, string]> = {
    draft: ['gray', 'Draft'],
    in_review: ['amber', 'In review'],
    released: ['green', 'Released'],
    superseded: ['gray', 'Superseded'],
    in_progress: ['blue', 'In progress'],
    paused: ['amber', 'Paused'],
    completed: ['green', 'Completed'],
    aborted: ['red', 'Aborted'],
    pass: ['green', 'PASS'],
    fail: ['red', 'FAIL'],
    pending: ['gray', 'Pending'],
    complete: ['green', 'Complete'],
    skipped: ['gray', 'Skipped'],
    failed: ['red', 'Failed'],
    incomplete: ['amber', 'INCOMPLETE'],
    open: ['red', 'Open'],
    investigating: ['amber', 'Investigating'],
    dispositioned: ['blue', 'Dispositioned'],
    closed: ['green', 'Closed'],
    minor: ['gray', 'Minor'],
    major: ['amber', 'Major'],
    critical: ['red', 'Critical'],
    in_work: ['gray', 'In work'],
    in_test: ['blue', 'In test'],
    integrated: ['indigo', 'Integrated'],
    ready: ['green', 'Ready'],
    flight: ['purple', 'Flight'],
    hold: ['amber', 'On hold'],
    scrapped: ['gray', 'Scrapped'],
    proposed: ['amber', 'Proposed'],
    approved: ['green', 'Approved'],
    rejected: ['red', 'Rejected'],
  };
  const [color, label] = map[status] ?? ['gray', status.replace(/_/g, ' ')];
  return (
    <Badge color={color} className={className}>
      {label}
    </Badge>
  );
}

export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export const inputCls =
  'block w-full rounded-lg border-0 px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 disabled:bg-slate-50 disabled:text-slate-500';

/** The default is full width; a width given by the caller replaces it (two width classes would conflict). */
const withWidth = (className?: string) => cx(/(^|\s)w-/.test(className ?? '') ? inputCls.replace(/\bw-full\b/, '') : inputCls, className);

export function Input(props: React.ComponentProps<'input'>) {
  return <input {...props} className={withWidth(props.className)} />;
}
export function Textarea(props: React.ComponentProps<'textarea'>) {
  return <textarea rows={3} {...props} className={cx(inputCls, props.className)} />;
}
export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cx(withWidth(className), 'pr-8')}>
      {children}
    </select>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">{children}</div>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-8 text-sm text-slate-500">
      <Spinner /> {label}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, crumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { label: string; to?: string }[] }) {
  return (
    <div className="mb-5">
      {crumbs && (
        <nav className="mb-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span className="text-slate-300">/</span>}
              {c.to ? (
                <Link to={c.to} className="hover:text-indigo-600">
                  {c.label}
                </Link>
              ) : (
                <span>{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
          {subtitle && <div className="mt-1 text-sm text-slate-500">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}
export const tdCls = 'px-3 py-2 align-top';

// -------- formatting
export function fmtTime(t: string | Date | null | undefined, withSeconds = false) {
  if (!t) return '—';
  const d = new Date(t);
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) });
}
export function fmtAgo(t: string | Date | null | undefined) {
  if (!t) return '—';
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export const runCode = (n: number) => `RUN-${String(n).padStart(4, '0')}`;
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export function ProgressBar({ done, total, failed = 0, className }: { done: number; total: number; failed?: number; className?: string }) {
  const pct = total ? (done / total) * 100 : 0;
  const fpct = total ? (failed / total) * 100 : 0;
  return (
    <div className={cx('flex h-2 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div className="bg-emerald-500" style={{ width: `${pct}%` }} />
      <div className="bg-red-500" style={{ width: `${fpct}%` }} />
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span title={name} className={cx('inline-flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold text-white ring-2 ring-white', className)} style={{ background: `hsl(${h} 55% 45%)` }}>
      {initials}
    </span>
  );
}

/** Photos taken on this device, so they show before (or without) being uploaded. */
const localFiles = new Map<string, string>();
export function rememberLocalFile(id: string, blob: Blob) {
  if (blob.type.startsWith('image/') && !localFiles.has(id)) localFiles.set(id, URL.createObjectURL(blob));
}

/** Image from an attachment id; works for both transports (object URL in the demo). */
export function AttachmentImage({ id, alt, className, onClick }: { id: string; alt: string; className?: string; onClick?: () => void }) {
  const [src, setSrc] = useState<string | null>(localFiles.get(id) ?? (getTransport().kind === 'http' ? `/api/attachments/${id}` : null));
  useEffect(() => {
    if (localFiles.has(id) || getTransport().kind === 'http') return;
    let url: string | null = null;
    let live = true;
    api
      .blob(`/api/attachments/${id}`)
      .then((b) => {
        url = URL.createObjectURL(b);
        if (live) setSrc(url);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  if (!src) return <div className={cx('animate-pulse bg-slate-200', className)} />;
  return <img src={src} alt={alt} className={className} onClick={onClick} loading="lazy" />;
}

/** Password re-entry for electronic signatures (with optional "sign as someone else"). */
export function SignatureDialog({
  open,
  onClose,
  onSign,
  title,
  meaning,
  allowSignAs = true,
  requirePassword = true,
  busy,
  error,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onSign: (p: { password?: string; signAs?: { email: string; password: string } }) => void;
  title: string;
  meaning?: string;
  allowSignAs?: boolean;
  requirePassword?: boolean;
  busy?: boolean;
  error?: unknown;
  children?: ReactNode;
}) {
  const [password, setPassword] = useState('');
  const [asOther, setAsOther] = useState(false);
  const [email, setEmail] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setPassword('');
      setEmail('');
      setAsOther(false);
      setTimeout(() => ref.current?.focus(), 50);
    }
  }, [open]);
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (asOther) onSign({ signAs: { email, password } });
    else onSign(requirePassword ? { password } : {});
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} onClick={() => submit()} disabled={(requirePassword || asOther) && !password}>
            Sign
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {children}
        {meaning && <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900">{meaning}</p>}
        {asOther && (
          <Field label="Signer's email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </Field>
        )}
        {(requirePassword || asOther) && (
          <Field label={asOther ? "Signer's password" : 'Re-enter your password to sign'}>
            <Input ref={ref} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </Field>
        )}
        {allowSignAs && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={asOther} onChange={(e) => setAsOther(e.target.checked)} />
            Someone else is signing on this device
          </label>
        )}
        <ErrorText error={error} />
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

export function Sparkline({ points, className, min, max }: { points: { t: number; v: number }[]; className?: string; min?: number; max?: number }) {
  if (points.length < 2) return <svg className={className} />;
  const vs = points.map((p) => p.v);
  let lo = Math.min(...vs);
  let hi = Math.max(...vs);
  if (min !== undefined) lo = Math.min(lo, min);
  if (max !== undefined) hi = Math.max(hi, max);
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t || t0 + 1;
  const W = 120;
  const H = 28;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(((p.t - t0) / (t1 - t0 || 1)) * W).toFixed(1)},${(H - ((p.v - lo) / (hi - lo)) * H).toFixed(1)}`).join(' ');
  const y = (v: number) => (H - ((v - lo) / (hi - lo)) * H).toFixed(1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={className}>
      {min !== undefined && <line x1="0" x2={W} y1={y(min)} y2={y(min)} stroke="#fca5a5" strokeDasharray="2 2" strokeWidth="0.8" />}
      {max !== undefined && <line x1="0" x2={W} y1={y(max)} y2={y(max)} stroke="#fca5a5" strokeDasharray="2 2" strokeWidth="0.8" />}
      <path d={d} fill="none" stroke="#4f46e5" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

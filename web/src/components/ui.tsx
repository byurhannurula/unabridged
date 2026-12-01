import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FeedStatus, FetchStatus, Method } from '../api.ts';

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000_000],
  ['month', 2_592_000_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

export function relative(ms: number | null | undefined): string {
  if (!ms) return 'never';
  const diff = ms - Date.now();
  for (const [unit, size] of UNITS) {
    if (Math.abs(diff) >= size) return rtf.format(Math.round(diff / size), unit);
  }
  return 'just now';
}

export function RelTime({ at }: { at: number | null | undefined }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!at) return <span className="muted">never</span>;
  return (
    <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
      {relative(at)}
    </time>
  );
}

export function duration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

const STATUS_LABEL: Record<FeedStatus | FetchStatus, string> = {
  ok: 'Healthy',
  not_modified: 'Unchanged',
  stale: 'Serving last good copy',
  error: 'Failing',
  pending: 'Waiting for first fetch',
};

export function StatusBadge({ status }: { status: FeedStatus | FetchStatus }) {
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-dot" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

const METHOD_LABEL: Record<Method | 'jsonld', string> = {
  siteconfig: 'Site rule',
  readability: 'Auto-detected',
  jsonld: 'Structured data',
  feed: 'Feed text',
  none: 'Nothing found',
};

export function MethodTag({ method }: { method: Method | 'jsonld' }) {
  return <span className={`method method-${method}`}>{METHOD_LABEL[method]}</span>;
}

type Tick = { status: FetchStatus; started_at: number; items_failed: number };

/** The fetch ribbon: one mark per fetch, oldest left. A short mark means some articles fell back. */
export function Ribbon({ ticks, slots = 24, size = 'small' }: { ticks: Tick[]; slots?: number; size?: 'small' | 'large' }) {
  const padded: (Tick | null)[] = [...Array(Math.max(0, slots - ticks.length)).fill(null), ...ticks.slice(-slots)];
  const failing = ticks.filter((t) => t.status === 'error').length;
  const label = ticks.length
    ? `Last ${ticks.length} fetches: ${ticks.length - failing} succeeded, ${failing} failed`
    : 'No fetches yet';
  return (
    <span className={`ribbon ribbon-${size}`} role="img" aria-label={label}>
      {padded.map((tick, i) => (
        <span
          key={i}
          className={tick ? `tick tick-${tick.status}${tick.items_failed ? ' tick-partial' : ''}` : 'tick tick-empty'}
          title={tick ? `${new Date(tick.started_at).toLocaleString()}: ${STATUS_LABEL[tick.status]}${tick.items_failed ? `, ${tick.items_failed} articles fell back` : ''}` : undefined}
        />
      ))}
    </span>
  );
}

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      inputRef.current?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="copy-field">
      <label className="field-label" htmlFor={`copy-${label}`}>
        {label}
      </label>
      <div className="copy-row">
        <input id={`copy-${label}`} ref={inputRef} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="button" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="drawer"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-label={title}
    >
      <div className="drawer-inner">
        <header className="drawer-head">
          <h2>{title}</h2>
          <button type="button" className="button button-quiet" onClick={onClose}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Render extracted HTML in a sandboxed frame: no scripts, and article CSS cannot leak into the app. */
export function ArticleFrame({ html, title }: { html: string; title: string }) {
  const dark = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
    :root{color-scheme:${dark ? 'dark' : 'light'}}
    body{margin:0;padding:24px 28px 48px;font:18px/1.62 "Newsreader Variable",Georgia,serif;color:${dark ? '#dde3ee' : '#1d2433'};background:${dark ? '#161c28' : '#fff'};max-width:68ch}
    img,video,iframe{max-width:100%;height:auto}figure{margin:1.4em 0}figcaption{font-size:.85em;opacity:.75}
    a{color:${dark ? '#9db4f0' : '#2f4ea3'}}pre{overflow:auto;font-size:.85em}blockquote{margin-left:0;padding-left:1em;border-left:3px solid #8893a6}
    h1,h2,h3{line-height:1.25}
  </style></head><body>${html}</body></html>`;
  return <iframe className="article-frame" title={title} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

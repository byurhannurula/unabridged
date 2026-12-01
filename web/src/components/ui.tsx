import { useTheme } from '../theme.ts';
import { Check, CircleAlert, CircleCheck, CircleX, Clock, Copy, History, X, type LucideIcon } from 'lucide-react';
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

export function duration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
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

const STATUS_LABEL: Record<FeedStatus | FetchStatus, string> = {
  ok: 'Healthy',
  not_modified: 'Unchanged',
  stale: 'Serving last good copy',
  error: 'Failing',
  pending: 'Waiting for first fetch',
};

const STATUS_ICON: Record<FeedStatus | FetchStatus, LucideIcon> = {
  ok: CircleCheck,
  not_modified: CircleCheck,
  stale: History,
  error: CircleX,
  pending: Clock,
};

export function StatusBadge({ status }: { status: FeedStatus | FetchStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className={`badge badge-${status}`}>
      <Icon aria-hidden size={15} />
      {STATUS_LABEL[status]}
    </span>
  );
}

const METHOD_LABEL: Record<Method | 'jsonld', string> = {
  siteconfig: 'Site rule',
  readability: 'Auto-detected',
  jsonld: 'Structured data',
  feed: 'Feed text',
  media: 'Media link',
  none: 'Nothing found',
};

export function MethodTag({ method }: { method: Method | 'jsonld' }) {
  return <span className={`method method-${method}`}>{METHOD_LABEL[method]}</span>;
}

type Tick = { status: FetchStatus; started_at: number; items_failed: number };

const RIBBON = {
  small: { width: 5, gap: 2, height: 20, empty: 6 },
  large: { width: 9, gap: 3, height: 44, empty: 10 },
};

/** The fetch ribbon: one mark per fetch, oldest left. A two-tone mark means some articles fell back. */
export function Ribbon({
  ticks,
  slots = 24,
  size = 'small',
}: {
  ticks: Tick[];
  slots?: number;
  size?: 'small' | 'large';
}) {
  const m = RIBBON[size];
  const shown = ticks.slice(-slots);
  const offset = slots - shown.length;
  const failing = shown.filter((t) => t.status === 'error').length;
  const label = shown.length
    ? `Last ${shown.length} fetches: ${shown.length - failing} succeeded, ${failing} failed`
    : 'No fetches yet';
  const width = slots * (m.width + m.gap) - m.gap;
  return (
    <svg className={`ribbon ribbon-${size}`} width={width} height={m.height} viewBox={`0 0 ${width} ${m.height}`}>
      <title>{label}</title>
      {Array.from({ length: offset }, (_, i) => (
        <rect
          key={`empty-${i}`}
          className="tick-empty"
          x={i * (m.width + m.gap)}
          y={m.height - m.empty}
          width={m.width}
          height={m.empty}
          rx={1.5}
        />
      ))}
      {shown.map((tick, i) => {
        const x = (offset + i) * (m.width + m.gap);
        const partial = tick.items_failed > 0 && tick.status !== 'error';
        return (
          <g key={tick.started_at}>
            <rect className={`tick-${tick.status}`} x={x} y={0} width={m.width} height={m.height} rx={1.5} />
            {partial && <rect className="tick-partial" x={x} y={0} width={m.width} height={m.height * 0.38} rx={1.5} />}
          </g>
        );
      })}
    </svg>
  );
}

export function Facts({ items, wide = false }: { items: [string, ReactNode][]; wide?: boolean }) {
  return (
    <dl className={wide ? 'facts facts-wide' : 'facts'}>
      {items.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A polite live region for the result of an action. */
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' }) {
  if (!children) return null;
  return <output className={tone === 'error' ? 'alert' : 'notice'}>{children}</output>;
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Clipboard needs a secure context, so plain-http LAN hosts can refuse it.
    return false;
  }
}

/** Copy a value; on hosts without clipboard access, show it in a selectable field instead. */
export function CopyButton({
  value,
  label = 'Copy',
  className = 'button',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const copy = async () => {
    setState((await copyText(value)) ? 'copied' : 'manual');
    setTimeout(() => setState('idle'), 1800);
  };
  return (
    <button type="button" className={className} onClick={copy} title={state === 'manual' ? value : undefined}>
      {state === 'copied' ? (
        <Check aria-hidden />
      ) : state === 'manual' ? (
        <CircleAlert aria-hidden />
      ) : (
        <Copy aria-hidden />
      )}
      {state === 'copied' ? 'Copied' : state === 'manual' ? 'Select and copy manually' : label}
    </button>
  );
}

export function CopyField({ value, label }: { value: string; label: string }) {
  const id = `copy-${label.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div className="copy-field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="copy-row">
        <input id={id} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
        <CopyButton value={value} />
      </div>
    </div>
  );
}

/** Side panel on a native modal <dialog>: Esc, focus trap and inert background come from the browser. */
export function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // A click on the backdrop lands on the dialog element itself. Keyboard users close with Esc.
    // A text selection that starts inside and ends on the backdrop also fires a click there, so the
    // press must start on the backdrop too.
    let pressedBackdrop = false;
    const onDown = (event: MouseEvent) => {
      pressedBackdrop = event.target === dialog;
    };
    const onBackdrop = (event: MouseEvent) => {
      if (pressedBackdrop && event.target === dialog) onClose();
      pressedBackdrop = false;
    };
    dialog.addEventListener('mousedown', onDown);
    dialog.addEventListener('click', onBackdrop);
    return () => {
      dialog.removeEventListener('mousedown', onDown);
      dialog.removeEventListener('click', onBackdrop);
    };
  }, [onClose]);
  return (
    <dialog ref={ref} className="drawer" onClose={onClose} aria-label={title}>
      <div className="drawer-inner">
        <header className="drawer-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X aria-hidden />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Render extracted HTML in a sandboxed frame: no scripts, and article CSS cannot leak into the app. */
export function ArticleFrame({ html, title }: { html: string; title: string }) {
  const dark = useTheme().resolved === 'dark';
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
    :root{color-scheme:${dark ? 'dark' : 'light'}}
    body{margin:0;padding:24px 28px 48px;font:18px/1.62 Georgia,'Iowan Old Style',serif;color:${dark ? '#ededed' : '#171717'};background:${dark ? '#111111' : '#fff'};max-width:68ch}
    img,video,iframe{max-width:100%;height:auto}figure{margin:1.4em 0}figcaption{font-size:.85em;opacity:.75}
    a{color:inherit}pre{overflow:auto;font-size:.85em}blockquote{margin-left:0;padding-left:1em;border-left:3px solid #8a8a8a}
    h1,h2,h3{line-height:1.25}
  </style></head><body>${html}</body></html>`;
  return (
    <iframe
      className="article-frame"
      title={title}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
    />
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Link } from './router.tsx';

export type Toast = {
  id: number;
  text: string;
  tone: 'info' | 'error';
  link?: { href: string; label: string };
};

const DURATION = { info: 5000, error: 9000 };

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function dismiss(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function push(tone: Toast['tone'], text: string, link?: Toast['link']): void {
  // Repeating the same message replaces it, so a retry loop does not stack copies.
  toasts = [...toasts.filter((t) => t.text !== text).slice(-3), { id: nextId++, text, tone, link }];
  emit();
}

export const toast = {
  info: (text: string, link?: Toast['link']) => push('info', text, link),
  error: (text: string, link?: Toast['link']) => push('error', text, link),
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function ToastItem({ item }: { item: Toast }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(item.id), DURATION[item.tone]);
    return () => clearTimeout(timer);
  }, [item.id, item.tone]);
  return (
    <span className={`toast toast-${item.tone}`}>
      <span className="toast-text">
        {item.text}
        {item.link && (
          <>
            {' '}
            <Link href={item.link.href} onClick={() => dismiss(item.id)}>
              {item.link.label}
            </Link>
          </>
        )}
      </span>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(item.id)}>
        ×
      </button>
    </span>
  );
}

/** Live regions for short action results. Errors use role="alert" so screen readers announce them at once. */
export function Toaster() {
  const items = useSyncExternalStore(subscribe, () => toasts);
  const ref = useRef<HTMLDivElement>(null);
  // A modal <dialog> sits in the browser's top layer, above any z-index. Re-showing the toaster as a
  // popover puts it in the top layer too, after the dialog, so toasts stay visible over open drawers.
  useEffect(() => {
    const el = ref.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (items.length) el.showPopover();
  }, [items]);
  const errors = items.filter((t) => t.tone === 'error');
  const infos = items.filter((t) => t.tone === 'info');
  return (
    <div ref={ref} className="toaster" popover="manual">
      <output className="toast-list" aria-live="polite">
        {infos.map((item) => (
          <ToastItem key={item.id} item={item} />
        ))}
      </output>
      <div className="toast-list" role="alert">
        {errors.map((item) => (
          <ToastItem key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}

import { useTheme } from './theme.ts';
import { useEffect, useRef } from 'react';
import { toast as sonner, Toaster as SonnerToaster } from 'sonner';
import { navigate } from './router.tsx';

type Link = { href: string; label: string };

let raise: (() => void) | null = null;

function show(kind: 'success' | 'error', text: string, link?: Link): void {
  sonner[kind](text, link ? { action: { label: link.label, onClick: () => navigate(link.href) } } : undefined);
  raise?.();
}

export const toast = {
  info: (text: string, link?: Link) => show('success', text, link),
  error: (text: string, link?: Link) => show('error', text, link),
};

/**
 * Sonner's toaster, inside a popover. A modal <dialog> sits in the browser's top layer above any z-index;
 * re-showing the popover on each toast puts it in the top layer too, after the dialog, so toasts stay
 * visible over open drawers.
 */
export function Toaster() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    raise = () => {
      const el = ref.current;
      if (!el?.showPopover) return;
      if (el.matches(':popover-open')) el.hidePopover();
      el.showPopover();
    };
    raise();
    return () => {
      raise = null;
    };
  }, []);
  const { resolved } = useTheme();
  return (
    <div ref={ref} className="toast-layer" popover="manual">
      <SonnerToaster
        position="bottom-right"
        theme={resolved}
        closeButton
        richColors={false}
        duration={5000}
        toastOptions={{ classNames: { toast: 'toast' } }}
      />
    </div>
  );
}

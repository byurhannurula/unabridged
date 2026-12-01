import { useState } from 'react';
import { toast } from './toast.tsx';

type Result = string | { text: string; link: { href: string; label: string } } | void;

/**
 * Track one async action at a time and report how it ended in a toast.
 * Each action may return the success text, optionally with a link.
 */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (name: string, action: () => Promise<Result>) => {
    setBusy(name);
    try {
      const result = await action();
      if (typeof result === 'string') toast.info(result);
      else if (result) toast.info(result.text, result.link);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return { busy, run };
}

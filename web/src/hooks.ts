import { useState } from 'react';

type Message = { text: string; tone: 'info' | 'error' } | null;

/**
 * Track one async action at a time: which one is busy, and the message it ended with.
 * Each action returns the success text to show.
 */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);

  const run = async (name: string, action: () => Promise<string | void>) => {
    setBusy(name);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ text, tone: 'info' });
    } catch (error) {
      setMessage({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return { busy, message, run, clear: () => setMessage(null) };
}

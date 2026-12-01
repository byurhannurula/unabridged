import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

// The same key is read by the inline script in index.html, which applies the choice before first paint.
const KEY = 'unabridged-theme';
const listeners = new Set<() => void>();
const systemDark = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;

function read(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

let choice = read();

function apply(next: ThemeChoice): void {
  if (next === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
}

export function setTheme(next: ThemeChoice): void {
  choice = next;
  try {
    if (next === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // Storage can be blocked; the choice still holds for this page.
  }
  apply(next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const media = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;
  media?.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener('change', listener);
  };
}

const snapshot = () => `${choice}:${choice === 'dark' || (choice === 'system' && systemDark()) ? 'dark' : 'light'}`;

/** The viewer's choice, and the theme it resolves to right now. */
export function useTheme(): { choice: ThemeChoice; resolved: 'light' | 'dark' } {
  const [c, resolved] = useSyncExternalStore(subscribe, snapshot).split(':') as [ThemeChoice, 'light' | 'dark'];
  return { choice: c, resolved };
}

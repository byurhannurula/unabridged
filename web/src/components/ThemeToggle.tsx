import { Monitor, Moon, Sun } from 'lucide-react';
import { setTheme, useTheme, type ThemeChoice } from '../theme.ts';

const NEXT: Record<ThemeChoice, ThemeChoice> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<ThemeChoice, string> = { system: 'System theme', light: 'Light theme', dark: 'Dark theme' };
const ICON = { system: Monitor, light: Sun, dark: Moon };

/** Cycles system, light and dark. The icon shows the current choice. */
export function ThemeToggle() {
  const { choice } = useTheme();
  const Icon = ICON[choice];
  return (
    <button
      type="button"
      className="icon-button theme-toggle"
      onClick={() => setTheme(NEXT[choice])}
      aria-label={`${LABEL[choice]}. Switch to ${LABEL[NEXT[choice]].toLowerCase()}`}
      title={LABEL[choice]}
    >
      <Icon aria-hidden size={18} />
    </button>
  );
}

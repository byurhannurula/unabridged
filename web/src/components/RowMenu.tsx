import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';

export type MenuItem = { label: string; icon: LucideIcon; onSelect: () => void; destructive?: boolean };

/**
 * A "more actions" button with a small menu. The native popover gives light dismiss, Escape and
 * focus return; this only places it under the button and adds arrow-key movement.
 */
export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = menu.current;
    if (!el) return;
    const place = (event: Event) => {
      if ((event as ToggleEvent).newState !== 'open' || !button.current) return;
      const rect = button.current.getBoundingClientRect();
      el.style.top = `${rect.bottom + 4}px`;
      el.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
    };
    const focusFirst = (event: Event) => {
      if ((event as ToggleEvent).newState === 'open') el.querySelector<HTMLButtonElement>('button')?.focus();
    };
    el.addEventListener('beforetoggle', place);
    el.addEventListener('toggle', focusFirst);
    return () => {
      el.removeEventListener('beforetoggle', place);
      el.removeEventListener('toggle', focusFirst);
    };
  }, []);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  const select = (item: MenuItem) => {
    menu.current?.hidePopover();
    item.onSelect();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-button"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-label={label}
        title={label}
      >
        <MoreHorizontal aria-hidden size={18} />
      </button>
      <div ref={menu} id={id} popover="auto" role="menu" tabIndex={-1} className="row-menu" onKeyDown={move}>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.destructive ? 'row-menu-item row-menu-destructive' : 'row-menu-item'}
            onClick={() => select(item)}
          >
            <item.icon aria-hidden size={16} />
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}

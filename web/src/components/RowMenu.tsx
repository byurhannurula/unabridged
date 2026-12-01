import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, type FocusEvent, type KeyboardEvent } from 'react';

export type MenuItem = { label: string; icon: LucideIcon; onSelect: () => void; destructive?: boolean };

/**
 * A "more actions" button with a small menu. The native popover gives light dismiss, Escape and
 * focus return; this places it under the button, closes it when the page scrolls or resizes (the
 * position would go stale) or focus leaves it, and adds arrow, Home and End keys.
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
    const close = (event: Event) => {
      if (event.target instanceof Node && el.contains(event.target)) return;
      if (el.matches(':popover-open')) el.hidePopover();
    };
    const listen = (on: boolean) => {
      const method = on ? 'addEventListener' : 'removeEventListener';
      // Capture, so scrolling a container such as a wide table also counts.
      window[method]('scroll', close, { capture: true });
      window[method]('resize', close);
    };
    const onToggle = (event: Event) => {
      const opened = (event as ToggleEvent).newState === 'open';
      listen(opened);
      if (opened) el.querySelector<HTMLButtonElement>('button')?.focus();
    };
    el.addEventListener('beforetoggle', place);
    el.addEventListener('toggle', onToggle);
    return () => {
      el.removeEventListener('beforetoggle', place);
      el.removeEventListener('toggle', onToggle);
      listen(false);
    };
  }, []);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowDown') next = (at + 1) % buttons.length;
    else if (event.key === 'ArrowUp') next = (at - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  // Focus that goes to the toggle button is left alone: its click closes the menu itself.
  const leave = (event: FocusEvent<HTMLDivElement>) => {
    const to = event.relatedTarget;
    if (to instanceof Node && (menu.current?.contains(to) || button.current?.contains(to))) return;
    if (menu.current?.matches(':popover-open')) menu.current.hidePopover();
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
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        tabIndex={-1}
        className="row-menu"
        onKeyDown={move}
        onBlur={leave}
      >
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

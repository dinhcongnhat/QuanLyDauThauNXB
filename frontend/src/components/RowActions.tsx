'use client';

import { useId, useRef } from 'react';
import Link from 'next/link';
import { Ellipsis } from 'lucide-react';

type Action = {
  label: string;
  destructive?: boolean;
  disabled?: boolean;
} & ({ run: () => void; href?: never } | { href: string; run?: never });

export function RowActions({ label, items }: {
  label: string;
  items: (Action | false | null | undefined)[];
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const actions = items.filter((item): item is Action => Boolean(item));

  if (!actions.length) return null;

  const positionPanel = (button: HTMLButtonElement) => {
    if (!panel.current) return;
    const bounds = button.getBoundingClientRect();
    const height = Math.min(actions.length * 36 + 10, window.innerHeight - 16);
    const fitsBelow = bounds.bottom + height + 8 <= window.innerHeight;
    panel.current.style.left = `${Math.max(8, bounds.right - 208)}px`;
    panel.current.style.top = `${fitsBelow ? bounds.bottom + 4 : Math.max(8, bounds.top - height - 4)}px`;
  };

  return (
    <>
      <button
        type="button"
        aria-label={`Thao tác với ${label}`}
        popoverTarget={id}
        className="inline-flex size-9 items-center justify-center rounded-md border bg-white text-slate-700 hover:bg-slate-100"
        onClick={event => {
          event.stopPropagation();
          positionPanel(event.currentTarget);
        }}
        onKeyDown={event => {
          if (event.key === ' ' || event.key === 'Spacebar') {
            event.preventDefault();
            event.stopPropagation();
            positionPanel(event.currentTarget);
            panel.current?.togglePopover();
          }
        }}
      >
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        aria-label="Thao tác"
        className="fixed bottom-auto right-auto m-0 max-h-[calc(100dvh-16px)] w-52 overflow-y-auto rounded-lg border bg-white p-1 shadow-lg"
        onClick={event => event.stopPropagation()}
      >
        {actions.map(action => {
          const className = `block min-h-9 w-full rounded px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:opacity-50 ${action.destructive ? 'text-red-700' : 'text-slate-900'}`;
          return action.href !== undefined
            ? <Link key={action.label} href={action.href} className={className} onClick={() => panel.current?.hidePopover()}>{action.label}</Link>
            : <button key={action.label} type="button" className={className} disabled={action.disabled} onClick={() => {
              panel.current?.hidePopover();
              action.run();
            }}>{action.label}</button>;
        })}
      </div>
    </>
  );
}

'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * GLOBAL-UX-02 searchable selection control (ARIA combobox with a listbox). Typing filters the options by label; arrow keys
 * move, Enter selects, Escape closes. The text input and every option are at least 44 px high; the list scrolls inside a
 * capped height. Selection is reported to the caller, which owns persistence and authorization.
 */
export function SearchableSelect({
  label,
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
  className,
}: {
  label: string;
  options: SelectOption[];
  value: string | null;
  onChange: (value: string) => void;
  placeholder: string;
  emptyLabel: string;
  className?: string;
}) {
  const id = React.useId();
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const selected = options.find((o) => o.value === value) ?? null;
  const shown = React.useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q ? options.filter((o) => o.label.toLocaleLowerCase().includes(q)) : options;
  }, [options, query]);
  const pick = (o: SelectOption) => {
    onChange(o.value);
    setQuery('');
    setOpen(false);
  };
  return (
    <div className={cn('relative min-w-0', className)}>
      <label htmlFor={`${id}-input`} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input
        id={`${id}-input`}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-opt-${active}` : undefined}
        autoComplete="off"
        className="min-h-11 w-full rounded-[var(--ds-radius)] border border-current/25 bg-transparent px-3 text-sm"
        placeholder={selected?.label ?? placeholder}
        value={open ? query : (selected?.label ?? '')}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && open && shown[active]) {
            e.preventDefault();
            pick(shown[active]!);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open ? (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-[var(--ds-radius)] border border-current/20 bg-white text-neutral-900 shadow-lg dark:bg-neutral-900 dark:text-neutral-100"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-3 text-sm opacity-70">{emptyLabel}</li>
          ) : (
            shown.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={o.value === value}
                className={cn(
                  'min-h-11 cursor-pointer break-words px-3 py-3 text-sm',
                  i === active && 'bg-current/10',
                )}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
              >
                {o.label}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

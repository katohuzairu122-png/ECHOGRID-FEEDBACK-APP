'use client';

import { useId, useMemo, useState } from 'react';
import { listTimezones, formatTimezoneLabel } from '@/lib/timezones';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { Select } from './select';

/**
 * Searchable IANA time-zone selector. A filter box narrows a native <select> (keeps keyboard, screen-reader and
 * RTL behaviour); the <select> carries the form field `name`, so it works inside plain server-action forms.
 */
export function TimezoneSelect({
  id,
  name,
  value,
  defaultValue,
  onValueChange,
  searchLabel,
  searchPlaceholder,
  required,
  className,
}: {
  id: string;
  name: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  searchLabel: string;
  searchPlaceholder?: string;
  required?: boolean;
  className?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? '');
  const selected = value ?? inner;
  const [query, setQuery] = useState('');
  const searchId = useId();
  const zones = useMemo(() => listTimezones(selected), [selected]);
  const needle = query.trim().toLowerCase().replace(/\s+/g, '_');
  const visible = needle
    ? zones.filter((z) => z.toLowerCase().includes(needle) || z === selected)
    : zones;

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Input
        id={searchId}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={searchPlaceholder}
        aria-label={searchLabel}
        autoComplete="off"
        data-testid="timezone-search"
      />
      <Select
        id={id}
        name={name}
        value={selected}
        required={required}
        onChange={(e) => {
          setInner(e.target.value);
          onValueChange?.(e.target.value);
        }}
      >
        {selected === '' && <option value="" disabled />}
        {visible.map((zone) => (
          <option key={zone} value={zone}>
            {formatTimezoneLabel(zone)}
          </option>
        ))}
      </Select>
    </div>
  );
}

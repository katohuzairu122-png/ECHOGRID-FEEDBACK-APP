'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { StarIcon } from './star-icon';

export interface StarRatingProps {
  name: string;
  defaultValue?: number;
  required?: boolean;
  className?: string;
}

const STAR_VALUES = [1, 2, 3, 4, 5];

export function StarRating({
  name,
  defaultValue = 0,
  required,
  className,
}: StarRatingProps) {
  const form = useTranslations('feedback.formBuilder.types');
  const rating = useTranslations('feedback.staff');
  const [value, setValue] = React.useState(defaultValue);
  const [hovered, setHovered] = React.useState<number | null>(null);
  const displayValue = hovered ?? value;

  return (
    <div
      role="radiogroup"
      aria-label={form('rating')}
      className={cn('flex gap-1', className)}
    >
      {STAR_VALUES.map((starValue) => {
        const label = rating('ratingOutOf', { rating: starValue });
        const inputId = `${name}-${starValue}`;

        return (
          <label
            key={starValue}
            htmlFor={inputId}
            aria-label={label}
            className="-m-1 cursor-pointer touch-manipulation p-1"
            onClick={() => setValue(starValue)}
            onMouseEnter={() => setHovered(starValue)}
            onMouseLeave={() => setHovered(null)}
          >
            <input
              id={inputId}
              type="radio"
              name={name}
              value={starValue}
              checked={value === starValue}
              onChange={() => setValue(starValue)}
              required={required && starValue === 1}
              className="sr-only"
            />

            <StarIcon
              filled={starValue <= displayValue}
              className="pointer-events-none h-9 w-9"
            />
          </label>
        );
      })}
    </div>
  );
}
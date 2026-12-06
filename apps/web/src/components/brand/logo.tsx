import { useId } from 'react';
import { cn } from '@/lib/utils';
import { BrandMarkSvg } from './brand-mark-svg';

export interface LogoMarkProps {
  className?: string | undefined;
  size?: number | undefined;
  /** Single currentColor stroke and dots for intentional monochrome uses. */
  monochrome?: boolean;
  /** White-on-transparent for a deliberate single-ink treatment. */
  inverted?: boolean;
  gradientId?: string;
}

/** Render the approved board-free speech-bubble mark. */
export function LogoMark({ className, size = 32, monochrome = false, inverted = false, gradientId }: LogoMarkProps) {
  // Inline gradients are document-scoped; a hidden mark must not own the
  // gradient referenced by a visible mark elsewhere in the document.
  const autoId = `echo-grid-logo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return <BrandMarkSvg size={size} gradientId={gradientId ?? autoId} ink={inverted ? '#ffffff' : monochrome ? 'currentColor' : undefined} className={cn('shrink-0', className)} />;
}

export interface LogoProps {
  /**
   * full: icon + wordmark + tagline + "An INFINICUS Company" -- low-density
   *   screens only (auth pages), per the brand guide's hierarchy rule that
   *   INFINICUS attribution must never compete with Echo Grid on
   *   every-page-load surfaces.
   * horizontal: icon + wordmark, no tagline/INFINICUS line -- the app
   *   header/nav default.
   * icon: mark only, no text -- tight spaces.
   * mono: single-color (currentColor) icon + wordmark, for contexts that
   *   can't/shouldn't render the gradient or brand colors (print, some
   *   email clients, favicon source).
   * horizontal-dark: the single-row lockup with light text, for dark backgrounds (landing footer).
   * dark: full lockup with light text/mono-light mark, for dark
   *   backgrounds (OG image, dark marketing sections) -- a color variant,
   *   not an app-wide dark theme.
   */
  variant?: 'full' | 'horizontal' | 'horizontal-dark' | 'icon' | 'mono' | 'dark';
  className?: string | undefined;
  iconSize?: number | undefined;
}

const TAGLINE = 'One account. Every loyalty.';

export function Logo({ variant = 'horizontal', className, iconSize = 32 }: LogoProps) {
  if (variant === 'icon') {
    return <LogoMark size={iconSize} className={className} />;
  }

  const isDark = variant === 'dark' || variant === 'horizontal-dark';
  const isMono = variant === 'mono';

  const wordmark = (
    // No explicit font-* class needed: --font-sans (globals.css) already
    // resolves to Poppins first, and this inherits the page default.
    <span className={cn('text-xl font-bold leading-none', isDark && 'text-white')}>
      <span className={isMono ? 'text-current' : isDark ? 'text-white' : 'text-neutral-900'}>Tenta</span>
      <span className={isMono ? 'text-current' : isDark ? 'text-brand-400' : 'text-brand-600'}>ship</span>
    </span>
  );

  if (variant === 'horizontal' || variant === 'horizontal-dark' || isMono) {
    return (
      <span className={cn('inline-flex items-center gap-2', className)}>
        <LogoMark size={iconSize} monochrome={isMono} />
        {wordmark}
      </span>
    );
  }

  // full / dark: icon + wordmark stacked above tagline + INFINICUS line.
  return (
    <span className={cn('inline-flex flex-col items-start gap-2', className)}>
      <span className="inline-flex items-center gap-2">
        <LogoMark size={iconSize} />
        {wordmark}
      </span>
      <span className={cn('text-sm', isDark ? 'text-neutral-300' : 'text-neutral-600')}>
        {TAGLINE.split(/(Voice|Better Decisions\.)/).map((part, i) =>
          part === 'Voice' || part === 'Better Decisions.' ? (
            <span key={i} className={isDark ? 'text-brand-400' : 'text-brand-600'}>
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </span>
      <span className={cn('text-xs', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
        An{' '}
        <span className={cn('font-semibold', isDark ? 'text-brand-400' : 'text-brand-600')}>INFINICUS</span>{' '}
        Company
      </span>
    </span>
  );
}

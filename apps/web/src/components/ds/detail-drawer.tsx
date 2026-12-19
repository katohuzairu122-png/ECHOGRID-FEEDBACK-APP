'use client';

import * as React from 'react';
import { Dialog as BaseDialog } from '@base-ui-components/react/dialog';
import { cn } from '@/lib/utils';
import { useWorkspaceTheme } from '@/components/workspace/workspace-theme';

/**
 * GLOBAL-UX-02 contextual detail drawer: a bottom sheet on phones and a right-hand panel from 640 px, so a row's detail
 * opens without leaving the list. Focus is trapped and returned by the dialog primitive; Escape and the 44 px close button
 * dismiss it. The body scrolls inside the drawer, never the page behind it.
 */
export function DetailDrawer({
  open,
  onOpenChange,
  title,
  closeLabel,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  closeLabel: string;
  children: React.ReactNode;
}) {
  const theme = useWorkspaceTheme();
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-neutral-950/40" />
        <BaseDialog.Popup
          data-ws-theme={theme}
          data-testid="detail-drawer"
          className={cn(
            'fixed z-[60] flex max-h-[85dvh] flex-col border border-neutral-200 bg-white text-neutral-900 shadow-lg',
            'inset-x-0 bottom-0 rounded-t-xl sm:inset-y-0 sm:end-0 sm:start-auto sm:max-h-none sm:w-96 sm:max-w-full sm:rounded-none sm:rounded-s-xl',
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-2">
            <BaseDialog.Title className="min-w-0 break-words text-base font-semibold">
              {title}
            </BaseDialog.Title>
            <BaseDialog.Close
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              aria-label={closeLabel}
            >
              <span aria-hidden="true">×</span>
            </BaseDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

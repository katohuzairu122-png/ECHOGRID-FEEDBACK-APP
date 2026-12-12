'use client';

import { useTransition, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { Button } from '@/components/ui';
import { changeBranchStatusAction } from '@/lib/actions/branches';

export function BranchStatusControl({ branchId, status }: { branchId: string; status: BranchDto['status'] }) {
  const t = useTranslations('branches.workspace');
  const router = useRouter();
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  if (status === 'archived') return null;

  const target = status === 'active' ? 'inactive' : 'active';
  return <div className="space-y-2 border-t border-neutral-200 pt-4">
    <p className="text-sm font-medium">{t('statusLabel')}</p>
    <p className="text-sm text-neutral-600">{t('statusEffect')}</p>
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => {
      if (!window.confirm(t(target === 'inactive' ? 'confirmInactive' : 'confirmActive'))) return;
      setError(false);
      startTransition(async () => {
        const success = await changeBranchStatusAction(branchId, target).catch(() => false);
        if (success) router.refresh();
        else setError(true);
      });
    }}>
      {t(pending ? 'changingStatus' : target === 'inactive' ? 'setInactive' : 'setActive')}
    </Button>
    {error && <p role="alert" className="text-sm text-danger">{t('statusError')}</p>}
  </div>;
}

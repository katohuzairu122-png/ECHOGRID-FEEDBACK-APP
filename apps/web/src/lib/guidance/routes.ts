import type { GuidanceWorkspace } from './registry';

export const HELP_ROUTES: Record<GuidanceWorkspace, string> = {
  business: '/dashboard/help',
  customer: '/loyalty/dashboard/help',
};

/** Opening a workspace home with this query reopens its paused activation guide. */
export const RESUME_QUERY = 'guide=activation';

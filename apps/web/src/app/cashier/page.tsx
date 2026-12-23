import { CashierShell } from '@/components/cashier/cashier-shell';
import { getCashierContext } from '@/lib/cashier/session';
import { cashierServeAction } from '@/lib/cashier/actions';
import { StaffQrMenu } from '@/app/dashboard/loyalty/scan/staff-qr-menu';

/** Serve Customers: the cashier app's primary screen. The same lookup, scanning and loyalty servicing as the dashboard, bound to this session's business and branch. */
async function ServeScreen() {
  const ctx = await getCashierContext();
  if (!ctx) return null;
  return (
    <section className="min-w-0">
      {/* The screen is drawn for the session's current branch: one context, nothing to pick or tamper with. */}
      <StaffQrMenu
        // CASHIER-AUTH-02C: keyed by branch, so switching branches discards any customer lookup or pending confirmation held in the screen.
        key={ctx.branchId ?? 'business'}
        contexts={[{ branchId: ctx.branchId, branchName: ctx.branchName }]}
        serveAction={cashierServeAction}
        presentation="cashier"
        branchCountryCode={ctx.branchCountryCode ?? null}
        kioskCheckinsEndpoint="/cashier/api/kiosk-checkins"
      />
    </section>
  );
}

// The shell gates first (session or redirect); the screen below only renders once a session exists.
export default function CashierServePage() {
  return (
    <CashierShell>
      <ServeScreen />
    </CashierShell>
  );
}

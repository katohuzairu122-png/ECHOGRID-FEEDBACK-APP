// CASH-D01: cashier creation is reachable from inside Loyalty. This is the SAME page and engine as
// /dashboard/cashier/accounts (identity, branch assignment, business code and the reauthentication step are unchanged);
// it is only mounted here so the Loyalty sub-navigation stays visible and the owner never leaves the loyalty area.
export { default } from '../../cashier/accounts/page';

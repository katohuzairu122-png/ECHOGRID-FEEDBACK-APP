/** CONT-16: staff view of a registered kiosk terminal. The credential hash is never part of this shape; the credential itself exists only in the one registration response. */
export interface KioskTerminalDto {
  id: string;
  businessId: string;
  branchId: string;
  label: string;
  status: 'active' | 'revoked';
  createdAt: string;
  revokedAt: string | null;
}

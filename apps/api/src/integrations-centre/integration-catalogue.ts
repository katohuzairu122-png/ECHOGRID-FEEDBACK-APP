import type { ProviderDefinition } from './integration-registry';

/**
 * CONT-17: the providers a business could connect. A static, reviewed list (never client-supplied). Every external provider is marked PAID (fail closed: the Owner has not
 * approved any provider's pricing), so none can become 'active' through the API; sandbox connections are available where the provider has a sandbox. Money-moving
 * providers are listed only so they are visibly BLOCKED; no financial functionality is available in this programme.
 */
export const INTEGRATION_CATALOGUE: readonly ProviderDefinition[] = [
  { id: 'email_resend', label: 'Email (Resend)', paid: true, sendsMessages: true, movesMoney: false, sandboxCapable: true },
  { id: 'sms_twilio', label: 'SMS (Twilio)', paid: true, sendsMessages: true, movesMoney: false, sandboxCapable: true },
  { id: 'whatsapp_business', label: 'WhatsApp Business', paid: true, sendsMessages: true, movesMoney: false, sandboxCapable: true },
  { id: 'wallet_apple', label: 'Apple Wallet passes', paid: true, sendsMessages: false, movesMoney: false, sandboxCapable: true },
  { id: 'wallet_google', label: 'Google Wallet passes', paid: true, sendsMessages: false, movesMoney: false, sandboxCapable: true },
  { id: 'storage_r2', label: 'Asset storage (R2)', paid: true, sendsMessages: false, movesMoney: false, sandboxCapable: false },
  { id: 'payments_stripe', label: 'Payments (Stripe)', paid: true, sendsMessages: false, movesMoney: true, sandboxCapable: false },
];

/**
 * CONT-12: the outbound message provider contract. Only a SYNTHETIC provider ships: it records what it was asked to send and contacts nobody. A real email, SMS
 * or WhatsApp adapter is a paid-provider registration and needs the Owner's separate authorisation (and a contact-detail lookup, which this contract deliberately
 * does not carry: the provider is given an opaque customer reference only).
 */
import type { CampaignChannel } from './campaign';

export interface OutboundMessage { channel: CampaignChannel; customerId: string; subject: string | null; body: string; idempotencyKey: string }
export interface SendResult { ok: boolean; providerRef?: string }
export interface MessageProvider { readonly name: string; send(message: OutboundMessage): Promise<SendResult> }

export class SyntheticMessageProvider implements MessageProvider {
  readonly name = 'synthetic';
  readonly sent: OutboundMessage[] = [];
  /** Test hook: number of upcoming sends that fail, to exercise retries. */
  failNext = 0;
  async send(message: OutboundMessage): Promise<SendResult> {
    if (this.failNext > 0) { this.failNext -= 1; return { ok: false }; }
    if (this.sent.some((m) => m.idempotencyKey === message.idempotencyKey)) return { ok: true, providerRef: `synthetic:${message.idempotencyKey}` };
    this.sent.push(message);
    return { ok: true, providerRef: `synthetic:${message.idempotencyKey}` };
  }
}

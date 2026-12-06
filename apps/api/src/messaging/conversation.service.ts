import type { Database } from '../db/client';
import { createRepositories, type Repositories, type Conversation, type Message } from '../repositories';
import { AppError } from '../lib/errors';
import { evaluateStaffContact, NEW_CONVERSATION_WINDOW_MS } from './contact-policy';
import { evaluateNewConversationLimit } from './messaging-policy';
import { loadPublishedBusinessLogos } from '../business-profile/public-profile.read';

/**
 * Handles both the staff and customer sides of one conversation, mirroring
 * LoyaltyAccountService's own staff+customer split (listForBusiness/
 * listForCustomer, getSummary). Constructor-injected with the raw Database
 * (not Repositories) so getOrCreateForCustomer can open a transaction, same
 * exception LoyaltyAccountService.enroll takes for the same
 * find-or-create-avoids-a-race reason.
 */
export class ConversationService {
  constructor(private readonly db: Database) {}

  // ---- Staff ----------------------------------------------------------

  async listForBusiness(
    businessId: string,
    options: { limit?: number | undefined; offset?: number | undefined } = {},
  ) {
    const repos = createRepositories(this.db);
    return repos.conversations.listForBusiness(businessId, options);
  }

  /** Single-conversation detail (customer name/phone + unread count) for the
   * thread page's header -- distinct from requireConversation below, which
   * returns the bare row without the joined customer identity. */
  async getForStaff(businessId: string, conversationId: string) {
    const repos = createRepositories(this.db);
    const conversation = await repos.conversations.findByIdWithCustomer(conversationId, businessId);
    if (!conversation) {
      throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
    }
    return conversation;
  }

  /** Idempotent -- returns the existing conversation if staff has already
   * started one with this customer, same "find existing, else create"
   * pattern as LoyaltyAccountService.enroll, for the same race-avoidance
   * reason (the unique (customerId, businessId) index alone isn't enough to
   * avoid two concurrent requests both attempting the insert). */
  async getOrCreateForCustomer(businessId: string, customerId: string, createdBy: string): Promise<Conversation> {
    return this.db.transaction(async (tx) => {
      const repos = createRepositories(tx);
      // DEV-67: customers are global identities; a business-scoped staff
      // grant never authorizes initiating contact with arbitrary customers.
      // The messaging contract requires an existing, non-deleted loyalty
      // account for this exact (customer, business) pair.
      const enrollment = await repos.loyaltyAccounts.findByCustomerAndBusiness(customerId, businessId);
      if (!enrollment) {
        throw new AppError('Customer is not enrolled at this business.', 404, 'CUSTOMER_NOT_ENROLLED');
      }
      const existing = await repos.conversations.findByCustomerAndBusiness(customerId, businessId);
      // MSG-D01: opening a thread (or reopening an existing one) needs the customer to be contactable right now.
      await this.assertContactable(repos, businessId, customerId);
      if (existing) return existing;
      // MSG-A8: only NEW conversations are limited (an existing thread was returned above). The limit is platform-administered; the staff identity is
      // counted across every business, and an optional business ceiling stops several staff identities multiplying it.
      const since = new Date(Date.now() - NEW_CONVERSATION_WINDOW_MS);
      const policy = await repos.messagingPolicy.get();
      const decision = evaluateNewConversationLimit(policy, {
        staffIdentityInWindow: await repos.conversations.countStartedByUser(createdBy, since),
        businessInWindow:
          policy.newConversationsPerBusinessPerHour === null ? 0 : await repos.conversations.countStartedInBusiness(businessId, since),
      });
      if (!decision.allowed) {
        throw new AppError('Too many new conversations started. Please try again later.', 429, 'CONVERSATION_START_RATE_LIMITED', {
          scope: decision.scope,
        });
      }
      return repos.conversations.create({ businessId, customerId, createdBy });
    });
  }

  /** Contactable customers for the "start a conversation" picker (same policy as starting one). */
  async listContactable(businessId: string, options: { search?: string | undefined; limit: number }) {
    return createRepositories(this.db).conversations.listContactable(businessId, options);
  }

  private async assertContactable(repos: Repositories, businessId: string, customerId: string): Promise<void> {
    const decision = evaluateStaffContact(await repos.conversations.getContactFacts(businessId, customerId));
    if (!decision.allowed) {
      throw new AppError('This customer cannot be contacted.', 403, 'CUSTOMER_NOT_CONTACTABLE', { reasons: decision.reasons });
    }
  }

  async getMessagesForStaff(businessId: string, conversationId: string): Promise<Message[]> {
    const repos = createRepositories(this.db);
    await this.requireConversation(repos, conversationId, businessId);
    return repos.messages.listForConversation(conversationId);
  }

  async markReadByStaff(businessId: string, conversationId: string): Promise<void> {
    const repos = createRepositories(this.db);
    await this.requireConversation(repos, conversationId, businessId);
    await repos.messages.markReadForRecipient(conversationId, 'staff');
  }

  async sendAsStaff(
    businessId: string,
    conversationId: string,
    userId: string,
    body: string,
  ): Promise<Message> {
    const repos = createRepositories(this.db);
    const conversation = await this.requireConversation(repos, conversationId, businessId);
    // MSG-D01: consent withdrawn, a suspended account or an ended membership stops further staff messages too.
    await this.assertContactable(repos, businessId, conversation.customerId);
    const message = await repos.messages.create({
      conversationId: conversation.id,
      senderType: 'staff',
      senderId: userId,
      body,
    });
    await repos.conversations.touch(conversation.id, body, message.createdAt);
    return message;
  }

  // ---- Customer ---------------------------------------------------------

  async getForCustomerByBusiness(customerId: string, businessId: string): Promise<Conversation | undefined> {
    const repos = createRepositories(this.db);
    return repos.conversations.findByCustomerAndBusiness(customerId, businessId);
  }

  async listForCustomer(customerId: string, options: { limit?: number; offset?: number } = {}) {
    const repos = createRepositories(this.db);
    const conversations = await repos.conversations.listForCustomer(customerId, options);
    const logos = await loadPublishedBusinessLogos(this.db, conversations.map((item) => item.businessId));
    return conversations.map((item) => ({
      ...item,
      business: { ...item.business, logoAssetId: logos.get(item.businessId) ?? null },
    }));
  }

  async getMessagesForCustomer(customerId: string, businessId: string, options: { limit?: number; offset?: number } = {}): Promise<Message[]> {
    const repos = createRepositories(this.db);
    const conversation = await this.requireConversationForCustomer(repos, customerId, businessId);
    return repos.messages.listForConversation(conversation.id, options);
  }

  async unreadSummaryForStaff(businessId: string) {
    return createRepositories(this.db).conversations.unreadSummaryForBusiness(businessId);
  }

  async unreadSummaryForCustomer(customerId: string) {
    const byBusiness = await createRepositories(this.db).conversations.unreadSummaryForCustomer(customerId);
    return {
      unreadMessages: byBusiness.reduce((sum, b) => sum + b.unreadMessages, 0),
      unreadConversations: byBusiness.length,
      byBusiness,
    };
  }

  async markReadByCustomer(customerId: string, businessId: string): Promise<void> {
    const repos = createRepositories(this.db);
    const conversation = await this.requireConversationForCustomer(repos, customerId, businessId);
    await repos.messages.markReadForRecipient(conversation.id, 'customer');
  }

  /** A customer can only reply, never cold-start a conversation -- 404 if
   * staff hasn't messaged them yet, matching the confirmed "staff sends,
   * customer replies" one-way-initiation direction. */
  async sendAsCustomer(customerId: string, businessId: string, body: string): Promise<Message> {
    const repos = createRepositories(this.db);
    const conversation = await this.requireConversationForCustomer(repos, customerId, businessId);
    const message = await repos.messages.create({
      conversationId: conversation.id,
      senderType: 'customer',
      senderId: customerId,
      body,
    });
    await repos.conversations.touch(conversation.id, body, message.createdAt);
    return message;
  }

  // ---- Shared -------------------------------------------------------------

  private async requireConversation(
    repos: Repositories,
    conversationId: string,
    businessId: string,
  ): Promise<Conversation> {
    const conversation = await repos.conversations.findById(conversationId, businessId);
    if (!conversation) {
      throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
    }
    return conversation;
  }

  private async requireConversationForCustomer(
    repos: Repositories,
    customerId: string,
    businessId: string,
  ): Promise<Conversation> {
    const conversation = await repos.conversations.findByCustomerAndBusiness(customerId, businessId);
    if (!conversation) {
      throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
    }
    return conversation;
  }
}

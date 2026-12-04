import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { ConversationService } from './conversation.service';

const mocks = vi.hoisted(() => ({
  enrollment: vi.fn(),
  conversation: vi.fn(),
  create: vi.fn(),
  facts: vi.fn(),
  started: vi.fn(),
  inBusiness: vi.fn(),
  policy: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('../repositories', () => ({
  createRepositories: vi.fn(() => ({
    loyaltyAccounts: { findByCustomerAndBusiness: mocks.enrollment },
    conversations: {
      findByCustomerAndBusiness: mocks.conversation,
      create: mocks.create,
      getContactFacts: mocks.facts,
      countStartedByUser: mocks.started,
      countStartedInBusiness: mocks.inBusiness,
    },
    messagingPolicy: { get: mocks.policy },
  })),
}));

function service() {
  const transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({}));
  const db = { transaction } as unknown as Database;
  return { conversationService: new ConversationService(db), transaction };
}

describe('DEV-67 staff conversation enrollment boundary', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.enrollment.mockResolvedValue({ id: 'membership-a', businessId: 'business-a', customerId: 'customer-a' });
    mocks.conversation.mockResolvedValue(undefined);
    mocks.facts.mockResolvedValue({ enrolled: true, loyaltyStatus: 'active', membershipStatus: 'active', consent: 'granted', customerStatus: 'active' });
    mocks.started.mockResolvedValue(0);
    mocks.inBusiness.mockResolvedValue(0);
    mocks.policy.mockResolvedValue({ newConversationsPerStaffPerHour: 30, newConversationsPerBusinessPerHour: null });
    mocks.create.mockImplementation(async (input) => ({ id: 'conversation-a', ...input }));
  });

  it('rejects a customer who is not enrolled at the selected business before any thread access', async () => {
    mocks.enrollment.mockResolvedValueOnce(undefined);
    const { conversationService, transaction } = service();
    await expect(conversationService.getOrCreateForCustomer('business-b', 'customer-a', 'staff-b'))
      .rejects.toMatchObject({
        status: 404,
        code: 'CUSTOMER_NOT_ENROLLED',
      } satisfies Partial<AppError>);

    expect(transaction).toHaveBeenCalledOnce();
    expect(mocks.enrollment).toHaveBeenCalledWith('customer-a', 'business-b');
    expect(mocks.conversation).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('creates the thread only after verifying the exact business/customer enrollment pair', async () => {
    const { conversationService } = service();
    const result = await conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a');
    expect(mocks.enrollment).toHaveBeenCalledOnce();
    expect(mocks.enrollment).toHaveBeenCalledWith('customer-a', 'business-a');
    expect(mocks.conversation).toHaveBeenCalledWith('customer-a', 'business-a');
    expect(mocks.create).toHaveBeenCalledWith({
      businessId: 'business-a', customerId: 'customer-a', createdBy: 'staff-a',
    });
    expect(result).toMatchObject({
      id: 'conversation-a', businessId: 'business-a', customerId: 'customer-a',
    });
    expect(mocks.enrollment.mock.invocationCallOrder[0]).toBeLessThan(mocks.conversation.mock.invocationCallOrder[0]!);
    expect(mocks.conversation.mock.invocationCallOrder[0]).toBeLessThan(mocks.create.mock.invocationCallOrder[0]!);
  });

  it('preserves existing conversation reuse for customers with active enrollment', async () => {
    const existing = { id: 'existing-a', businessId: 'business-a', customerId: 'customer-a' };
    mocks.conversation.mockResolvedValueOnce(existing);
    const { conversationService } = service();
    const result = await conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a');
    expect(result).toEqual(existing);
    expect(mocks.enrollment).toHaveBeenCalledWith('customer-a', 'business-a');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('does not reuse even an existing conversation after its business enrollment is removed', async () => {
    mocks.enrollment.mockResolvedValueOnce(undefined);
    mocks.conversation.mockResolvedValueOnce({ id: 'old-conversation' });
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a'))
      .rejects.toMatchObject({ status: 404, code: 'CUSTOMER_NOT_ENROLLED' });
    expect(mocks.conversation).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('propagates database membership-read failures without creating a thread', async () => {
    mocks.enrollment.mockRejectedValueOnce(new Error('membership DB unavailable'));
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a'))
      .rejects.toThrow('membership DB unavailable');
    expect(mocks.conversation).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('MSG-D01: rejects starting a conversation when consent is withdrawn', async () => {
    mocks.facts.mockResolvedValueOnce({ enrolled: true, loyaltyStatus: 'active', membershipStatus: 'active', consent: 'withdrawn', customerStatus: 'active' });
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a'))
      .rejects.toMatchObject({ status: 403, code: 'CUSTOMER_NOT_CONTACTABLE' } satisfies Partial<AppError>);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('MSG-D01: rate limits new conversations per staff member', async () => {
    mocks.started.mockResolvedValueOnce(30);
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a'))
      .rejects.toMatchObject({ status: 429, code: 'CONVERSATION_START_RATE_LIMITED' } satisfies Partial<AppError>);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('MSG-A8: honours a platform-configured lower limit, and counts the staff identity across businesses', async () => {
    mocks.policy.mockResolvedValue({ newConversationsPerStaffPerHour: 5, newConversationsPerBusinessPerHour: null });
    mocks.started.mockResolvedValueOnce(5);
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a')).rejects.toMatchObject({
      status: 429,
      code: 'CONVERSATION_START_RATE_LIMITED',
    });
    expect(mocks.started).toHaveBeenCalledWith('staff-a', expect.any(Date)); // user id only: not scoped to one business
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('MSG-A8: the optional business ceiling blocks several staff identities in one business', async () => {
    mocks.policy.mockResolvedValue({ newConversationsPerStaffPerHour: 30, newConversationsPerBusinessPerHour: 40 });
    mocks.inBusiness.mockResolvedValueOnce(40);
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-z')).rejects.toMatchObject({
      status: 429,
      details: { scope: 'business' },
    });
  });

  it('MSG-A8: an existing conversation is returned without consulting the limit (replies and reopening are not new initiations)', async () => {
    mocks.conversation.mockResolvedValueOnce({ id: 'existing', businessId: 'business-a', customerId: 'customer-a' });
    mocks.started.mockResolvedValue(9999);
    const { conversationService } = service();
    await expect(conversationService.getOrCreateForCustomer('business-a', 'customer-a', 'staff-a')).resolves.toMatchObject({ id: 'existing' });
    expect(mocks.policy).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

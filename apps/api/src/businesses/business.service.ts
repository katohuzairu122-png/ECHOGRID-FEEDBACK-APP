import type { Database } from '../db/client';
import { loyaltyProgramSetup } from '../db/schema';
import { createRepositories, type Business } from '../repositories';
import { RoleProvisioningService } from '../rbac/role-provisioning.service';
import { SubscriptionProvisioningService } from '../billing/subscription-provisioning.service';
import { AppError } from '../lib/errors';
import { allocateSlug, CREATION_REPLAY_WINDOW_SECONDS } from '../lib/slug-allocation';
import { BusinessAgreementService } from '../legal/business-agreement.service';
import type { CreateBusinessInput, UpdateBusinessInput } from '@echo-grid-feedback/shared-types';

export interface CreateBusinessResult {
  businessId: string;
  ownerRoleId: string;
  /** The URL name that was stored (generated from the name when the caller sent none). */
  slug: string;
  /** True when this call was a retry of a creation that had already succeeded: the existing business is returned. */
  replayed: boolean;
}

/**
 * Creating a business, seeding its default roles, and granting the creator
 * Owner must all succeed or fail together, so this owns a transaction
 * spanning all three -- the one exception to "services depend on
 * repositories, not the raw Database" elsewhere in this codebase.
 * RoleProvisioningService stays repo-injected and non-transactional; here it
 * is simply handed transaction-scoped repositories to work with.
 */
export class BusinessService {
  constructor(private readonly db: Database, private readonly options: { agreementEnabled?: boolean } = {}) {}

  async createBusiness(
    input: CreateBusinessInput,
    ownerId: string,
  ): Promise<CreateBusinessResult> {
    return this.db.transaction(async (tx) => {
      const repos = createRepositories(tx);

      // Retry / double-submit protection: concurrent creations of the same name by the same owner are serialized, and a
      // repeat within the replay window returns the business that already exists instead of creating a second one.
      await repos.businesses.lockCreation(ownerId, input.name);
      const replay = await repos.businesses.findRecentByOwnerAndName(
        ownerId,
        input.name,
        CREATION_REPLAY_WINDOW_SECONDS,
      );
      if (replay) {
        const grants = await repos.userBusinessRoles.listForUserAtBusiness(ownerId, replay.id);
        const ownerGrant = grants.find((grant) => grant.branchId === null);
        if (ownerGrant) {
          return { businessId: replay.id, ownerRoleId: ownerGrant.roleId, slug: replay.slug, replayed: true };
        }
      }

      // LEGAL-CENTER-01G: inert unless the gate is on and an agreement is published; refused before any write otherwise.
      const agreements = new BusinessAgreementService(tx, { enabled: this.options.agreementEnabled === true });
      const agreement = await agreements.validate(input.agreement, input.agreement?.locale ?? 'en');

      const category = input.categoryKey
        ? await repos.businessCategories.findByKey(input.categoryKey)
        : undefined;
      if (input.categoryKey && !category) {
        throw new AppError('Business category is invalid or inactive.', 422, 'INVALID_BUSINESS_CATEGORY');
      }

      const newBusiness = (slug: string) => ({
        name: input.name,
        slug,
        ...(category ? { categoryId: category.id } : {}),
        createdBy: ownerId,
      });
      let business: Business;
      if (input.slug) {
        // An explicit slug is honoured exactly or refused with a way forward; it is never silently renamed.
        const created = await repos.businesses.createIfSlugFree(newBusiness(input.slug));
        if (!created) {
          throw new AppError(
            `The URL name "${input.slug}" is already taken. Leave it empty to have one generated, or choose another.`,
            409,
            'SLUG_TAKEN',
          );
        }
        business = created;
      } else {
        business = (await allocateSlug(input.name, 'business', (slug) =>
          repos.businesses.createIfSlugFree(newBusiness(slug)),
        )).value;
      }

      const roleProvisioning = new RoleProvisioningService(repos);
      const roleIds = await roleProvisioning.seedDefaultRoles(business.id, ownerId);
      const ownerRoleId = roleIds.Owner;
      if (!ownerRoleId) {
        throw new AppError('Failed to provision the Owner role.', 500, 'ROLE_PROVISIONING_FAILED');
      }

      await repos.userBusinessRoles.grant({
        userId: ownerId,
        businessId: business.id,
        branchId: null,
        roleId: ownerRoleId,
        createdBy: ownerId,
      });

      // Billing Block 8 -- every business starts on a free, card-less trial
      // (see subscription-provisioning.service.ts's doc comment for why).
      // Part of the same transaction as everything else above: a business
      // must never exist without a subscription row for longer than it
      // takes the plan catalog to be seeded.
      const subscriptionProvisioning = new SubscriptionProvisioningService(repos);
      await subscriptionProvisioning.provisionTrial(business.id, ownerId);

      // LOYALTY-PROGRAMME-COMPLETION: a business created through registration starts on "Configure Later". It can enrol members and be served,
      // but earns nothing until its Owner activates a programme: no earning policy is applied silently. (Businesses that existed before
      // programmes keep earning through their backfilled legacy programme.)
      await tx.insert(loyaltyProgramSetup).values({ businessId: business.id, state: 'pending' }).onConflictDoNothing();

      if (agreement) await agreements.recordInTx(tx, { businessId: business.id, userId: ownerId, versionId: agreement.versionId }, new Date());

      return { businessId: business.id, ownerRoleId, slug: business.slug, replayed: false };
    });
  }

  /**
   * Businesses the user has at least one active role grant in, deduped --
   * a user can hold separate grants at the same business across different
   * branches, which would otherwise surface as duplicate rows.
   */
  async listForUser(userId: string): Promise<Business[]> {
    const repos = createRepositories(this.db);
    const grants = await repos.userBusinessRoles.listForUser(userId);
    const uniqueBusinessIds = [...new Set(grants.map((grant) => grant.businessId))];

    const businesses = await Promise.all(
      uniqueBusinessIds.map((id) => repos.businesses.findById(id)),
    );
    return businesses.filter((business): business is Business => business !== undefined);
  }

  /**
   * Updates a business's display name and/or locale/currency/timezone
   * defaults (i18n & Multi-Currency Block 1). The only mutation path for
   * those three fields -- without this, every business is permanently
   * stuck on the 'en'/'USD'/'UTC' seed defaults. No transaction needed:
   * single-table write, unlike createBusiness's multi-repo bootstrapping.
   */
  async updateBusiness(
    id: string,
    patch: UpdateBusinessInput,
    updatedBy: string,
  ): Promise<Business> {
    const repos = createRepositories(this.db);
    const { categoryKey, ...businessPatch } = patch;
    const category = categoryKey
      ? await repos.businessCategories.findByKey(categoryKey)
      : undefined;
    if (categoryKey && !category) {
      throw new AppError('Business category is invalid or inactive.', 422, 'INVALID_BUSINESS_CATEGORY');
    }

    const updated = await repos.businesses.update(
      id,
      {
        ...businessPatch,
        ...(category ? { categoryId: category.id } : {}),
      },
      updatedBy,
    );
    if (!updated) {
      throw new AppError('Business not found.', 404, 'BUSINESS_NOT_FOUND');
    }
    return updated;
  }
}

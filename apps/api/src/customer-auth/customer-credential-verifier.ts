import type { Db } from '../db/client';
import { PASSWORD_ITERATIONS } from '../auth/password';
import type { Pbkdf2Worker } from '../auth/pbkdf2-worker';
import { CustomerCredentialRepository } from '../repositories/customer-credential.repository';
import { CustomerRepository } from '../repositories/customer.repository';
import { PASSWORD_MAX_LENGTH_DEFAULT, isHashableLength, normalizePassword } from './customer-password-policy';
import { customerMayHaveSession } from './session-policy';

/**
 * CX-27: proves control of a customer account by password WITHOUT establishing a session, writing an authentication event or
 * touching any session state. Deliberately separate from CustomerPasswordAuthService: that class issues sessions and may only be
 * reached through the gated sign-in entry points; this one can only answer "is this the right password for this account".
 * Same discipline as sign-in: oversized passwords are refused before hashing, passwords are NFKC-normalised, and one hash
 * verification runs on every path (a real or dummy hash) so timing does not reveal which case it was.
 */
export class CustomerCredentialVerifier {
  private dummyHash: Promise<string> | null = null;
  private readonly maxLength: number;
  private readonly iterations: number;

  constructor(
    private readonly db: Db,
    private readonly hasher: Pbkdf2Worker,
    options: { passwordMaxLength?: number; passwordIterations?: number } = {},
  ) {
    this.maxLength = options.passwordMaxLength ?? PASSWORD_MAX_LENGTH_DEFAULT;
    this.iterations = options.passwordIterations ?? PASSWORD_ITERATIONS;
  }

  private dummy(): Promise<string> {
    this.dummyHash ??= this.hasher.hash('echogrid-dummy-credential-not-a-password', this.iterations);
    return this.dummyHash;
  }

  /** By VERIFIED login email and password. Null for every failure (unknown email, unverified email, wrong password, inactive customer). */
  async verifyEmailPassword(input: { email: string; password: string }): Promise<{ customerId: string } | null> {
    if (
      typeof input.email !== 'string' ||
      input.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()) ||
      typeof input.password !== 'string' ||
      input.password.length === 0 ||
      !isHashableLength(input.password, this.maxLength)
    )
      return null;
    const credential = await new CustomerCredentialRepository(this.db).findByLoginEmail(input.email.trim().toLowerCase());
    const customer = credential ? await new CustomerRepository(this.db).findById(credential.customerId) : undefined;
    const matches = await this.hasher.verify(normalizePassword(input.password), credential?.passwordHash ?? (await this.dummy()));
    if (!customer || !credential || !credential.loginEmailVerifiedAt || !matches) return null;
    return customerMayHaveSession({ status: customer.status, isDeleted: customer.isDeleted }) ? { customerId: customer.id } : null;
  }

  /** The SIGNED-IN customer's own current password (reauthentication for a sensitive action). */
  async verifyOwnPassword(customerId: string, password: string): Promise<boolean> {
    if (typeof password !== 'string' || !isHashableLength(password, this.maxLength)) return false;
    const credential = await new CustomerCredentialRepository(this.db).findByCustomerId(customerId);
    const customer = await new CustomerRepository(this.db).findById(customerId);
    const matches = await this.hasher.verify(normalizePassword(password), credential?.passwordHash ?? (await this.dummy()));
    return Boolean(credential && customer && matches && customerMayHaveSession({ status: customer.status, isDeleted: customer.isDeleted }));
  }
}

import { describe, expect, it } from 'vitest';
import { permissionsFor, DELEGABLE_SCOPES } from './network-authority';

const none = { canAuthor: false, canPublishDirect: false, canManageOfficial: false, canViewAudit: false };

describe('MEDIA-01-RBAC-01 effective official authority', () => {
  it('an ordinary administrator holds authoring and moderation only', () => {
    expect([...permissionsFor('admin', false, null)].sort()).toEqual(['network:author', 'network:moderate']);
  });
  it('support and billing hold nothing by role', () => {
    expect(permissionsFor('support', false, null).size).toBe(0);
    expect(permissionsFor('billing', false, null).size).toBe(0);
  });
  it('the verified owner holds every network permission, including delegation', () => {
    const p = permissionsFor('admin', true, null);
    for (const x of ['network:publish_direct', 'network:delegate_publisher', 'network:view_publication_audit', 'network:manage_official']) expect(p.has(x as never)).toBe(true);
  });
  it('a media editor (author only) cannot publish directly; a publisher can; moderation stays independent of publishing', () => {
    expect(permissionsFor('support', false, { ...none, canAuthor: true }).has('network:publish_direct')).toBe(false);
    const publisher = permissionsFor('support', false, { ...none, canAuthor: true, canPublishDirect: true });
    expect(publisher.has('network:publish_direct')).toBe(true);
    expect(publisher.has('network:moderate')).toBe(false);
  });
  it('SEC-MEDIA-07: a delegation can never confer delegation authority, and it is not a delegable scope', () => {
    const all = permissionsFor('admin', false, { canAuthor: true, canPublishDirect: true, canManageOfficial: true, canViewAudit: true });
    expect(all.has('network:delegate_publisher')).toBe(false);
    expect(DELEGABLE_SCOPES).not.toContain('delegate_publisher');
  });
});

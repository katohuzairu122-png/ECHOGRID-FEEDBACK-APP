import { authorizeEngineering } from './engineering-auth';
import {inspectOpsEvidence} from './ops-readiness';
import type { EngineeringEnv } from './engineering-auth';
import { technicalCatalog } from './technical-catalog';
import { inspectInfrastructure } from './infrastructure-diagnostics';
import type { InfrastructureEnv } from './infrastructure-diagnostics';
import { readDatabase } from './database-diagnostics';
import type { DatabaseEnv } from './database-diagnostics';
import { lookupFailure } from './incident-evidence';
import type { IncidentEnv } from './incident-evidence';
import { inspectRelease } from './release-governance';
import type { ReleaseEnv } from './release-governance';
import { hasReviewScope, securityInventory } from './security-governance';
import { inspectRecovery } from './recovery-governance';
import type { RecoveryEnv } from './recovery-governance';
import { inspectAudit, recordAccess } from './engineering-audit';
import type { AuditEnv, AuditDecision } from './engineering-audit';
type WorkspaceEnv = EngineeringEnv & InfrastructureEnv & DatabaseEnv & IncidentEnv & ReleaseEnv & RecoveryEnv & AuditEnv;

const sections = [
  ['/', 'Overview', 'Read-only engineering workspace'],
  ['/architecture', 'Architecture', 'Source components and technical ownership domains'],
  ['/development', 'Development', 'Repository and development evidence'],
  ['/infrastructure', 'Infrastructure', 'Runtime and service inventory'],
  ['/database', 'Database', 'Database and migration evidence'],
  ['/diagnostics', 'Diagnostics', 'Operational alerts and future request tracing'],
  ['/incidents', 'Incidents', 'Exact-reference API failure lookup'],
  ['/releases', 'Releases', 'Existing release governance'],
  ['/security', 'Security', 'Independent engineering access'],
  ['/integrations', 'Integrations', 'Payment and communication components'],
  ['/recovery', 'Recovery', 'Recovery procedures and evidence'],
  ['/audit', 'Audit', 'Engineering access evidence and accountability'],
] as const;
const groups: Record<string, readonly string[]> = {
  '/architecture': technicalCatalog.map((item) => item.id),
  '/development': ['source-control', 'customer-android'],
  '/infrastructure': ['api-runtime', 'web-runtime', 'mail-receiver'],
  '/database': ['database', 'migrations'],
  '/diagnostics': ['operational-alerts'],
  '/releases': ['release-governance'],
  '/integrations': ['payments', 'payment-verifier', 'mail-receiver'],
  '/recovery': ['recovery-runbook'],
};
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};
const plain = (status: number) => new Response('Not found', { status, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
const styles = 'html{color-scheme:light dark}body{font:16px system-ui,sans-serif;margin:0;background:Canvas;color:CanvasText}header{padding:1rem 1.5rem;border-bottom:1px solid GrayText}header p{margin:.3rem 0}a{color:LinkText}main{max-width:78rem;margin:auto;padding:1.5rem;display:grid;grid-template-columns:15rem 1fr;gap:2rem}nav a{display:block;padding:.55rem;border-radius:.35rem}nav a[aria-current=page]{font-weight:700;background:ButtonFace}section{min-width:0}article{border:1px solid GrayText;border-radius:.6rem;padding:1rem;margin:.7rem 0}code{overflow-wrap:anywhere}small{display:block;margin:.5rem 0}h1,h2,h3{line-height:1.2}@media(max-width:700px){main{grid-template-columns:1fr;gap:1rem}nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}';
function render(path: string, diagnostics: string) {
  const section = sections.find((item) => item[0] === path);
  if (!section) return null;
  const navigation = sections.map(([href, name]) => '<a href="' + href + '"' + (href === path ? ' aria-current="page"' : '') + '>' + name + '</a>').join('');
  const inventory = technicalCatalog.filter((item) => groups[path]?.includes(item.id)).map((item) => '<article><h3>' + item.id + '</h3><p>' + item.provider + ' · ' + item.owner + '</p><code>' + item.evidence + '</code><small>Live health: unknown · provider ownership: unverified</small></article>').join('');
  const content = path === '/' ? '<article><h3>Technical catalogue</h3><p>' + technicalCatalog.length + ' registered source components. Source catalogue only; live status is unknown.</p></article><article><h3>Authority</h3><p>Engineering read access only. No database writes, release actions, credentials or operational moderation.</p></article>' : inventory || '<article><p>Not yet connected. No live data or privileged operation is available in this development slice.</p></article>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tentaship Engineering</title><style>' + styles + '</style></head><body><header><strong>TENTASHIP / ENGINEERING</strong><p>Private technical control centre · read-only</p></header><main><nav aria-label="Engineering navigation">' + navigation + '</nav><section><h1>' + section[1] + '</h1><p>' + section[2] + '</p>' + diagnostics + content + '</section></main></body></html>';
}
type Audit = (event: { event: 'tecc.access'; result: 'denied' | 'allowed'; subject?: string }) => void;
export async function handleEngineering(request: Request, env: WorkspaceEnv, audit: Audit = (event) => console.info(JSON.stringify(event))) {
  const authority = await authorizeEngineering(request, env);
  if (!authority) {
    audit({ event: 'tecc.access', result: 'denied' });
    return plain(404);
  }
  audit({ event: 'tecc.access', result: 'allowed', subject: authority.subject });
  const path = new URL(request.url).pathname;
  const requiredScope = path==='/releases'?'release:review':path==='/security'?'security:review':path==='/recovery'?'recovery:review':path==='/audit'?'audit:review':null;
  const decision:AuditDecision = request.method!=='GET'?'method-denied':!sections.some(s=>s[0]===path)?'unknown-route':requiredScope&&!hasReviewScope(env,authority.subject,requiredScope)?'scope-denied':'allowed';
  const persisted=await recordAccess(env,authority.subject,path,decision);
  if (persisted==='unavailable') return plain(503);
  if (request.method !== 'GET') return plain(405);
  let diagnostics = '';
  if (path === '/infrastructure') {
    const report = await inspectInfrastructure(env);
    const metrics = [
      ['API deployment records returned', report.apiDeployments],
      ['Web deployment records returned', report.webDeployments],
      ['API cron schedules', report.apiSchedules],
      ['Web cron schedules', report.webSchedules],
      ['Configured queues observed on first page', report.configuredQueuesSeen],
    ] as const;
    diagnostics = '<article><h3>Cloudflare metadata</h3>' + metrics.map(([label, metric]) => '<p>' + label + ': ' + (metric.count ?? 'unknown') + ' (' + metric.status + ')</p>').join('') + '<small>Service uptime and queue backlog: unknown. Metadata is not a health proof.</small></article>';
  }
  if (path === '/database') {
    const report = await readDatabase(env);
    diagnostics = '<article><h3>Read-only database diagnostics</h3><p>Status: ' + report.status + '</p><p>Identity: ' + report.identity + '</p><p>Public tables: ' + (report.publicTableCount ?? 'unknown') + '</p><p>Migration entries: ' + (report.appliedMigrations ?? 'unknown') + ' / ' + report.expectedMigrations + '</p><p>Missing: ' + (report.missingMigrations ?? 'unknown') + ' · unexpected: ' + (report.unexpectedMigrations ?? 'unknown') + ' · duplicates: ' + (report.duplicateMigrationEntries ?? 'unknown') + '</p><small>Recovery readiness: unverified. Ledger identities are not proof of schema integrity or restore readiness.</small></article>';
  }
  if (path === '/incidents') {
    const refs = new URL(request.url).searchParams.getAll('trace');
    diagnostics = '<article><h3>API failure evidence</h3><form method="get" action="/incidents"><label for="trace">Trace reference</label> <input id="trace" name="trace" required maxlength="36" autocomplete="off"> <button type="submit">Find evidence</button></form><small>Exact server trace only; no raw log search or customer records.</small></article>';
    if (refs.length === 1 && refs[0]) {
      const result = await lookupFailure(env, refs[0]);
      diagnostics += '<article><p>Status: ' + result.status + '</p>';
      if (result.evidence) {
        const e = result.evidence;
        diagnostics += '<p>Module: ' + e.module + '</p><p>HTTP status: ' + e.status + '</p><p>Environment: ' + e.environment + '</p><p>Release: ' + e.release + '</p><p>Trace: ' + e.traceId + '</p>';
      }
      diagnostics += '<small>Observed failure evidence is not proof of case ownership or root cause. Missing evidence is not proof of success.</small></article>';
    }
  }
  if (path === '/releases') {
    if (!hasReviewScope(env, authority.subject, 'release:review')) {
      diagnostics = '<article><p>Additional release review permission required.</p></article>';
    } else {
      const report = await inspectRelease(env);
      const operations=inspectOpsEvidence(env);
      const observations = [['Main CI',report.ci],['Production release workflow',report.deployment],['Production migration workflow',report.migration]] as const;
      diagnostics = '<article><h3>Repository release evidence</h3><p>Observation: '+report.status+'</p><p>Main commit: '+(report.mainSha??'unknown')+'</p>'+observations.map(([label,item])=>'<p>'+label+': '+item.status+(item.run?' · '+item.run.status+' · '+(item.run.conclusion??'pending')+' · '+item.run.commit:'')+'</p>').join('')+'<small>Workflow result is not proof of deployed version, database compatibility or complete release readiness.</small></article>';
      diagnostics+='<article><h3>Operational readiness evidence</h3><p>State: '+operations.state+'</p>'+operations.checks.map(c=>'<p>'+c.kind+': '+c.status+'</p>').join('')+'<small>Operator attestations only; not independent provider verification or execution authority.</small></article>';
      const protection=report.protection;
      diagnostics += '<article><h3>Production approval settings</h3><p>Observation: '+protection.status+'</p><p>Required reviewers: '+(protection.status==='observed'?(protection.reviewersConfigured?'configured':'not observed'):'unknown')+'</p><p>Prevent self-review: '+(protection.status==='observed'?(protection.preventSelfReview?'configured':'not observed'):'unknown')+'</p><small>Main-only branch rules and actual enforcement remain unverified.</small></article>';
    }
    diagnostics += '<article><h3>Release and rollback authority</h3><p>Exact reviewed main SHA, fresh CI and Owner-authorized protected workflow. Database migration is independently authorized.</p><p>Worker rollback requires the designated operator and confirmed target version; database changes require reviewed forward repair. This console cannot dispatch, approve, deploy or roll back.</p></article>';
  }
  if (path === '/security') {
    if (!hasReviewScope(env, authority.subject, 'security:review')) {
      diagnostics = '<article><p>Additional security review permission required.</p></article>';
    } else {
      const report=securityInventory(env);
      const counts=[['Engineering read grants',report.base],['Review grants',report.review]] as const;
      diagnostics='<article><h3>Privileged-access configuration</h3>'+counts.map(([label,count])=>'<p>'+label+': '+(count?count.total+' total · '+count.active+' active · '+count.revoked+' revoked or denied · '+count.expired+' expired · '+count.expiringWithin24h+' expiring within 24h':'invalid or unavailable')+'</p>').join('')+'<p>Revocation overlay entries: '+(report.denyCount??'unknown')+'</p><p>Pinned public keys: '+(report.pinnedKeyCount??'unknown')+'</p><p>Policy attestation: '+(report.policyAttested?'present':'absent')+'</p><small>Configuration metadata only. Provider MFA, actual revocation and credential rotation remain unverified. No identities, keys or tokens displayed.</small></article>';
    }
  }
  if (path === '/recovery') {
    if (!hasReviewScope(env,authority.subject,'recovery:review')) diagnostics='<article><p>Additional recovery review permission required.</p></article>';
    else {
      const report=inspectRecovery(env);
      diagnostics='<article><h3>Recovery inventory</h3><p>Configured observation: '+report.status+'</p><small>Owner-supplied observations, not direct live backup verification.</small></article>';
      for(const p of report.projects) diagnostics+='<article><h3>'+p.environment+'</h3><p>History window (seconds): '+p.historyRetentionSeconds+'</p><p>Reported snapshots: '+p.snapshotCount+'</p><p>Latest snapshot created: '+(p.latestSnapshotAt??'none observed')+'</p><p>Observation time: '+p.observedAt+' · '+p.freshness+'</p><p>Default branch protected: '+(p.defaultBranchProtected?'yes':'no')+'</p><p>Recovery window assessment: '+p.windowAssessment+'</p></article>';
      diagnostics+='<article><h3>Restoration readiness: unverified</h3><p>Restore to an isolated branch, verify migration ledger and business invariants, measure recovery time, obtain Owner approval before any cutover. Never restore production in place from this interface.</p></article>';
    }
  }
  if(path==='/audit'){
    if(!hasReviewScope(env,authority.subject,'audit:review')) diagnostics='<article><p>Additional audit review permission required.</p></article>';
    else {
      const report=await inspectAudit(env);
      diagnostics='<article><h3>Engineering access events — last 24 hours</h3><p>Observation: '+report.status+'</p>'+(report.counts?Object.entries(report.counts).map(([key,value])=>'<p>'+key+': '+value+'</p>').join(''):'')+'<small>Authenticated access decisions only. Unauthenticated denials remain in existing provider logs. Counts are not proof of successful operations or complete audit coverage.</small></article>';
    }
  }
  const html = render(path, diagnostics);
  if (!html) return plain(404);
  return new Response(html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}
export default { fetch: (request: Request, env: WorkspaceEnv) => handleEngineering(request, env) };

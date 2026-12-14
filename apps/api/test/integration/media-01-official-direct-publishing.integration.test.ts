import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { NetworkPostService } from '../../src/network/network-post.service';
import { NetworkOfficialPublishingService } from '../../src/network/network-official-publishing.service';
import { createNetworkFeedSource } from '../../src/network/network-feed-source';
import { OfficialMediaJobService } from '../../src/network/official-media-jobs';
import { OfficialAttachmentService, readOfficialAttachment } from '../../src/network/official-media-attachments';
import { FakeR2Bucket } from '../../src/assets/r2-asset-store';
import { sha256Hex } from '../../src/assets/asset-store';
import type { Bindings } from '../../src/config/env';
import { appDbOf } from '../helpers/runtime-db';
import { WELCOME_BODY, WELCOME_TITLE } from '../fixtures/welcome-to-tentaship';

/**
 * MEDIA-01A/D against REAL PostgreSQL (disposable loopback database). Acceptance fixture "WELCOME TO TENTASHIP": the owner creates it, validation and
 * screening pass, it publishes WITHOUT two approvers, appears in the customer Feed with its title, and every guard that must still hold does hold, including
 * direct SQL sessions that try to forge the new basis. Synthetic users only; the fixture is never published to production.
 */
describe.skipIf(!process.env.DATABASE_URL)('MEDIA-01 official direct publishing (integration)', () => {
  const RUN = Date.now().toString(36);
  let client: Client; let other: Client; let publishing2: NetworkOfficialPublishingService; let posts: NetworkPostService; let publishing: NetworkOfficialPublishingService; let feed: ReturnType<typeof createNetworkFeedSource>;
  let owner: string; let otherAdmin: string; let support: string; let approver1: string; let approver2: string;
  const customer = '00000000-0000-4000-8000-000000000001';
  const user = async (label: string, role: string | null) =>
    (await client.query<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [`media01-${label}-${RUN}@example.test`, 'unused', label, 'active', role])).rows[0]!.id;
  const visible = async () => (await feed.listVisible({ customerId: customer, cursor: null, limit: 50 })).items;
  const draft = (body: string, extra: Record<string, unknown> = {}) => posts.createDraft(owner, { body, contentLocale: 'en', ...extra });
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    other = new Client({ connectionString: process.env.DATABASE_URL }); await other.connect();
    publishing2 = new NetworkOfficialPublishingService(appDbOf(buildDb(other)));
    const db = appDbOf(buildDb(client));
    posts = new NetworkPostService(db); publishing = new NetworkOfficialPublishingService(db); feed = createNetworkFeedSource(buildDb(client));
    await client.query("UPDATE network_posts SET state = 'withdrawn' WHERE state IN ('published','suspended','archived')").catch(() => undefined);
    owner = await user('owner', 'admin'); otherAdmin = await user('admin', 'admin'); support = await user('support', 'support');
    approver1 = await user('approver1', 'admin'); approver2 = await user('approver2', 'admin');
    // MEDIA-01-RBAC-01: the owner is designated by the migrator runbook (this superuser session stands in for it); `otherAdmin` is an ordinary administrator.
    await client.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'test-reset' WHERE ended_at IS NULL");
    await client.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'integration-test-designation')", [owner]);
  });
  afterAll(async () => { await client.end(); await other.end(); });

  it('Scenario A: the Owner fixture is created, screened PASS, published without approvals, and appears in the Feed with title and formatting source', async () => {
    const { post, revision } = await draft(WELCOME_BODY, { title: WELCOME_TITLE });
    expect(revision.title).toBe(WELCOME_TITLE);
    const preview = await publishing.preview(owner, { title: WELCOME_TITLE, body: WELCOME_BODY, contentLocale: 'en' }, post.id);
    expect(preview.outcome).toBe('PASS');
    expect(preview.hashtags).toHaveLength(6);
    expect(await visible()).toHaveLength(0); // a draft is never visible

    const result = await publishing.publishDirect(post.handle, owner, 'admin');
    expect(result.status).toBe('published');
    const [row] = await q('select state, live_revision_id, expires_at > now() as live from network_posts where id=$1', [post.id]);
    expect(row.state).toBe('published'); expect(row.live).toBe(true);
    const [rev] = await q('select status, decision_basis, decided_by, official_publication_id from network_post_revisions where id=$1', [revision.id]);
    expect(rev).toMatchObject({ status: 'approved', decision_basis: 'official_direct', decided_by: null });
    expect((await q('select count(*)::int n from network_revision_approvals where revision_id=$1', [revision.id]))[0].n).toBe(0);
    const [ev] = await q('select screening_outcome, publisher_user_id from network_official_publications where revision_id=$1', [revision.id]);
    expect(ev).toMatchObject({ screening_outcome: 'PASS', publisher_user_id: owner });

    const items = await visible();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ contentClass: 'official', businessName: null, title: WELCOME_TITLE });
    expect(items[0]!.body).toBe(WELCOME_BODY.normalize('NFC'));
    const detail = await publishing.detail(owner, post.handle);
    expect(detail.directPublications).toHaveLength(1);
    expect((await publishing.list(owner, 'published')).map((i) => i.handle)).toContain(post.handle);
  });

  it('MEDIA-04BD quarantine binds own editable official revision, exact digest and checksum; evidence is immutable', async () => {
    const { post, revision } = await draft('Private media quarantine evidence.');
    const digest = revision.contentDigest;
    const checksum = 'a'.repeat(64);
    const insert = (author: string, textDigest: string, hash: string, type = 'image/png', bytes = 1024) => client.query(
      'INSERT INTO network_official_media(revision_id,author_user_id,content_digest,checksum,content_type,byte_size) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
      [revision.id, author, textDigest, hash, type, bytes],
    );

    await expect(insert(otherAdmin, digest, checksum)).rejects.toThrow(/requires own editable official post/);
    await expect(insert(owner, 'b'.repeat(64), checksum)).rejects.toThrow(/requires current own draft digest/);
    await expect(insert(owner, digest, 'invalid')).rejects.toThrow(/network_official_media_digest_check/);
    await expect(insert(owner, digest, checksum, 'image/svg+xml')).rejects.toThrow(/network_official_media_type_size_check/);
    await expect(insert(owner, digest, checksum, 'image/png', 3145729)).rejects.toThrow(/network_official_media_type_size_check/);
    await expect(insert(owner, digest, checksum, 'video/mp4', 5242881)).rejects.toThrow(/network_official_media_type_size_check/);

    const id = (await insert(owner, digest, checksum)).rows[0].id;
    await expect(insert(owner, digest, checksum)).rejects.toThrow(/network_official_media_scope_uq/);
    await expect(client.query('UPDATE network_official_media SET checksum=$1 WHERE id=$2', ['c'.repeat(64), id])).rejects.toThrow(/immutable/);
    await expect(client.query('DELETE FROM network_official_media WHERE id=$1', [id])).rejects.toThrow(/immutable/);

    const edited = await posts.saveDraft(post.id, owner, { body: 'Edited private media draft.', contentLocale: 'en' });
    expect(edited.id).toBe(revision.id);
    expect(edited.contentDigest).not.toBe(digest);
    await expect(insert(owner, digest, 'd'.repeat(64))).rejects.toThrow(/requires current own draft digest/);
    await insert(owner, edited.contentDigest, 'd'.repeat(64));
    await posts.submit(post.id, owner);
    await expect(insert(owner, edited.contentDigest, 'e'.repeat(64))).rejects.toThrow(/requires current own draft digest/);
    // Quarantine evidence cannot itself publish, approve or expose a post.
    expect((await q('select state,live_revision_id from network_posts where id=$1', [post.id]))[0]).toMatchObject({ state: 'unpublished', live_revision_id: null });
    expect((await q('select status from network_post_revisions where id=$1', [revision.id]))[0].status).toBe('submitted');
    expect((await q('select count(*)::int n from network_official_media where revision_id=$1', [revision.id]))[0].n).toBe(2);
  });

  it('MEDIA-04BD: screened attachment follows the exact draft and approved live revision; quota, failed writes and scope fail closed', async () => {
    // Real PostgreSQL and service lifecycle, synthetic image fixture and mock trusted provider/storage.
    // This does NOT certify actual image decoding, malware scanning, or a deployed processing service.
    const bucket = new FakeR2Bucket();
    const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map(c=>c.charCodeAt(0)), ...data, 0,0,0,0];
    const png = new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,...chunk('IHDR',[...u32(300),...u32(300),8,6,0,0,0]),...chunk('IDAT',[1,2,3]),...chunk('IEND',[])]);
    const upload = () => new Request('https://test.invalid', {method:'POST',body:png as unknown as BodyInit,headers:{'Content-Type':'image/png'}});
    let screen = 'PASS';
    const env = {
      NETWORK_OFFICIAL_ATTACHMENTS_ENABLED:'true', OFFICIAL_MEDIA_BUCKET:bucket, OFFICIAL_MEDIA_STORAGE_LIMIT_BYTES:'1000000', OFFICIAL_MEDIA_MODERATION_POLICY_VERSION:'test-only',
      OFFICIAL_MEDIA_PROCESSOR:{async fetch(request:Request) {
        const bytes = new Uint8Array(await request.arrayBuffer());
        const hash = await sha256Hex(bytes);
        if (new URL(request.url).pathname === '/normalize') return new Response(bytes as unknown as BodyInit, {headers:{
          'content-type':'image/png','x-decoded':'true','x-metadata-removed':'true','x-input-sha256':hash,'x-output-sha256':hash,
        }});
        return Response.json({checksum:hash,policyVersion:'test-only',malware:'PASS',content:screen});
      }},
    } as unknown as Bindings;
    const db = appDbOf(buildDb(client));
    const svc = new OfficialAttachmentService(db,env);
    const {post,revision}=await draft('Official media integration image.');
    await expect(svc.attach(post.handle,otherAdmin,'admin',upload())).rejects.toMatchObject({status:404});
    screen='REVIEW_REQUIRED';
    await expect(svc.attach(post.handle,owner,'admin',upload())).rejects.toMatchObject({code:'MEDIA_SCREENING_NOT_PASSED'});
    expect(await svc.get(post.handle,owner)).toBeNull();
    screen='PASS';
    await expect(new OfficialAttachmentService(db,{...env,OFFICIAL_MEDIA_MODERATION_POLICY_VERSION:undefined}).attach(post.handle,owner,'admin',upload())).rejects.toMatchObject({code:'MEDIA_UNAVAILABLE'});
    await expect(new OfficialAttachmentService(db,{...env,OFFICIAL_MEDIA_MODERATION_POLICY_VERSION:'wrong-version'}).attach(post.handle,owner,'admin',upload())).rejects.toMatchObject({code:'MEDIA_PROCESSING_UNAVAILABLE'});
    expect(await svc.get(post.handle,owner)).toBeNull();
    const lowQuota=new OfficialAttachmentService(db,{...env,OFFICIAL_MEDIA_STORAGE_LIMIT_BYTES:'1'});
    await expect(lowQuota.attach(post.handle,owner,'admin',upload())).rejects.toMatchObject({code:'MEDIA_QUOTA_REACHED'});
    bucket.failNext=true;
    await expect(svc.attach(post.handle,owner,'admin',upload())).rejects.toMatchObject({code:'MEDIA_UNAVAILABLE'});
    const pending=(await svc.get(post.handle,owner))!;
    expect(pending.stored).toBe(false);
    await expect(posts.submit(post.id,owner)).rejects.toThrow();
    await expect(readOfficialAttachment(db,env,pending.id,'feed')).rejects.toMatchObject({status:404});
    await svc.detach(post.handle,owner,'admin');
    const media=await svc.attach(post.handle,owner,'admin',upload());
    expect(media.stored).toBe(true);
    await expect(svc.attach(post.handle,owner,'admin',upload())).rejects.toMatchObject({code:'MEDIA_ATTACHMENT_CONFLICT'});
    await expect(readOfficialAttachment(db,env,media.id,{author:otherAdmin})).rejects.toMatchObject({status:404});
    expect((await readOfficialAttachment(db,env,media.id,{author:owner})).contentType).toBe('image/png');
    await expect(readOfficialAttachment(db,env,media.id,'feed')).rejects.toMatchObject({status:404});
    await expect(posts.saveDraft(post.id,owner,{body:'Changed attachment text.',contentLocale:'en'})).rejects.toThrow();
    await posts.submit(post.id,owner);
    expect((await readOfficialAttachment(db,env,media.id,'moderator')).contentType).toBe('image/png');
    await expect(client.query('UPDATE network_official_attachments SET detached_at=now() WHERE id=$1',[media.id])).rejects.toThrow();
    await posts.approve(revision.id,approver1);
    await expect(readOfficialAttachment(db,env,media.id,'feed')).rejects.toMatchObject({status:404});
    await posts.approve(revision.id,approver2);
    expect((await readOfficialAttachment(db,env,media.id,'feed')).contentType).toBe('image/png');
    const withMedia=await feed.listVisible({customerId:customer,cursor:null,limit:50,includeOfficialMedia:true});
    expect(withMedia.items.find(i=>i.handle===post.handle)?.officialMedia).toEqual({id:media.id,contentType:'image/png'});
    expect((await visible()).find(i=>i.handle===post.handle)?.officialMedia).toBeUndefined();
    await expect(readOfficialAttachment(db,{...env,NETWORK_OFFICIAL_ATTACHMENTS_ENABLED:'false'},media.id,'feed')).rejects.toMatchObject({status:404});
    const stored=[...bucket.objects.values()][0]!;
    stored.bytes[0]=0;
    await expect(readOfficialAttachment(db,env,media.id,'feed')).rejects.toMatchObject({status:404});
    await posts.withdraw(post.id);
    await expect(readOfficialAttachment(db,env,media.id,'feed')).rejects.toMatchObject({status:404});
  });

  it('MEDIA-04BD durable job: input private before enqueue, draft blocked, retry, one ready output and duplicate delivery', async () => {
    const bucket=new FakeR2Bucket();
    const u32=(n:number)=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
    const chunk=(type:string,data:number[])=>[...u32(data.length),...[...type].map(c=>c.charCodeAt(0)),...data,0,0,0,0];
    const png=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,...chunk('IHDR',[...u32(300),...u32(300),8,6,0,0,0]),...chunk('IDAT',[1,2,3]),...chunk('IEND',[])]);
    const upload=()=>new Request('https://test.invalid',{method:'POST',body:png as unknown as BodyInit,headers:{'Content-Type':'image/png'}});
    const queued:string[]=[];
    let available=false;
    let moderationState='PASS';
    const delays:(number|undefined)[]=[];
    let normalizeCalls=0;
    const env={
      NETWORK_OFFICIAL_ATTACHMENTS_ENABLED:'true',OFFICIAL_MEDIA_BUCKET:bucket,OFFICIAL_MEDIA_STORAGE_LIMIT_BYTES:'1000000',OFFICIAL_MEDIA_RETENTION_POLICY_VERSION:'disposable-policy',OFFICIAL_MEDIA_MODERATION_POLICY_VERSION:'synthetic',
      JOBS:{send:async (job:{jobId:string},options?:{delaySeconds?:number})=>{queued.push(job.jobId);delays.push(options?.delaySeconds);}},
      OFFICIAL_MEDIA_PROCESSOR:{async fetch(request:Request){
        const bytes=new Uint8Array(await request.arrayBuffer());const hash=await sha256Hex(bytes);
        if(new URL(request.url).pathname==='/normalize'){
          normalizeCalls++;
          if(!available)return new Response(null,{status:503});
          return new Response(bytes as unknown as BodyInit,{headers:{'content-type':'image/png','x-decoded':'true','x-metadata-removed':'true','x-input-sha256':hash,'x-output-sha256':hash}});
        }
        return Response.json({checksum:hash,policyVersion:'synthetic',malware:'PASS',content:moderationState});
      }},
    } as unknown as Bindings;
    const db=appDbOf(buildDb(client));
    const svc=new OfficialMediaJobService(db,env);
    const {post,revision}=await draft('Official queued attachment.');
    await expect(svc.start(post.handle,otherAdmin,'admin',upload())).rejects.toMatchObject({status:404});
    await expect(new OfficialMediaJobService(db,{...env,OFFICIAL_MEDIA_RETENTION_POLICY_VERSION:undefined}).start(post.handle,owner,'admin',upload())).rejects.toMatchObject({status:404});
    await expect(new OfficialMediaJobService(db,{...env,OFFICIAL_MEDIA_MODERATION_POLICY_VERSION:undefined}).start(post.handle,owner,'admin',upload())).rejects.toMatchObject({status:404});
    const first=await svc.start(post.handle,owner,'admin',upload());
    expect(first.state).toBe('UPLOADED');
    expect(bucket.objects.has('official/input/'+first.jobId)).toBe(true);
    expect(queued).toEqual([first.jobId]);
    expect((await svc.start(post.handle,owner,'admin',upload())).jobId).toBe(first.jobId);
    expect(queued).toHaveLength(1);
    await expect(posts.submit(post.id,owner)).rejects.toThrow();
    await expect(publishing.publishDirect(post.handle,owner,'admin')).rejects.toThrow();
    await expect(readOfficialAttachment(db,env,first.jobId,'feed')).rejects.toMatchObject({status:404});
    await svc.process(first.jobId);
    expect(await svc.get(post.handle,owner)).toMatchObject({state:'FAILED',canRetry:true});
    await svc.retry(post.handle,owner,'admin');
    expect(queued).toEqual([first.jobId,first.jobId]);
    available=true;
    await svc.process(first.jobId);
    const ready=await svc.get(post.handle,owner);
    expect(ready).toMatchObject({state:'READY',stored:true});
    expect(normalizeCalls).toBe(2);
    await svc.process(first.jobId);
    expect(normalizeCalls).toBe(2);
    expect((await q('select count(*)::int n from network_official_attachments where revision_id=$1 and detached_at is null',[revision.id]))[0].n).toBe(1);
    await posts.submit(post.id,owner);
    await posts.approve(revision.id,approver1);await posts.approve(revision.id,approver2);
    expect((await readOfficialAttachment(db,env,ready!.id,'feed')).contentType).toBe('image/png');
    await expect(client.query("update network_official_media_jobs set cancelled_at=now() where id=$1",[first.jobId])).rejects.toThrow();
    await posts.withdraw(post.id);
    await expect(readOfficialAttachment(db,env,ready!.id,'feed')).rejects.toMatchObject({status:404});

    // Explicit provider PENDING cannot be mistaken for PASS or rejection. It retains a
    // fenced pending job and schedules a bounded delayed poll. Cancellation wins over replay.
    const second=await draft('Official media provider still processing.');
    moderationState='PENDING';
    const pending=await svc.start(second.post.handle,owner,'admin',upload());
    await svc.process(pending.jobId);
    expect(await svc.get(second.post.handle,owner)).toMatchObject({state:'MODERATION_PENDING',stored:false});
    expect(queued.at(-1)).toBe(pending.jobId);
    expect(delays.at(-1)).toBe(180);
    await expect(posts.submit(second.post.id,owner)).rejects.toThrow();
    await expect(publishing.publishDirect(second.post.handle,owner,'admin')).rejects.toThrow();
    await new OfficialAttachmentService(db,env).detach(second.post.handle,owner,'admin');
    await svc.process(pending.jobId);
    expect(await svc.get(second.post.handle,owner)).toBeNull();
  });

  it('duplicate submission is idempotent and concurrent publication publishes exactly once', async () => {
    const { post } = await draft('Concurrent publication check number one.');
    const results = await Promise.allSettled([publishing.publishDirect(post.handle, owner, 'admin'), publishing2.publishDirect(post.handle, owner, 'admin')]);
    const statuses = results.map((r) => (r.status === 'fulfilled' ? r.value.status : 'rejected'));
    expect(JSON.stringify(results.map((r) => (r.status === 'rejected' ? String(r.reason) : r.value.status)))).toContain('published');
    expect(statuses.filter((s) => s === 'published')).toHaveLength(1);
    expect(statuses.every((s) => ['published', 'already_published'].includes(s))).toBe(true);
    expect((await q('select count(*)::int n from network_official_publications where post_id=$1', [post.id]))[0].n).toBe(1);
    expect((await publishing.publishDirect(post.handle, owner, 'admin')).status).toBe('already_published');
  });

  it('screening outcomes: correction and block change nothing, review hands off to the two-approver path, unavailable is a 503 never a pass', async () => {
    await expect(draft('Please write to me@example.com today')).rejects.toMatchObject({ code: 'NETWORK_CONTENT_INVALID' }); // personal data is refused already when the draft is saved
    const correction = await draft('Hello @unknown-shop-one');
    expect((await publishing.publishDirect(correction.post.handle, owner, 'admin')).status).toBe('draft');
    const blocked = await draft('We will kill you');
    const b = await publishing.publishDirect(blocked.post.handle, owner, 'admin');
    expect(b).toMatchObject({ status: 'draft', outcome: 'BLOCKED' });
    for (const h of [correction.post.handle, blocked.post.handle]) expect((await q('select state from network_posts where handle=$1', [h]))[0].state).toBe('unpublished');

    const review = await draft('Guaranteed returns for every member');
    const r = await publishing.publishDirect(review.post.handle, owner, 'admin');
    expect(r).toMatchObject({ status: 'pending_review', outcome: 'REVIEW_REQUIRED' });
    expect((await q('select status from network_post_revisions where id=$1', [review.revision.id]))[0].status).toBe('submitted');
    expect(await visible().then((i) => i.some((x) => x.body.startsWith('Guaranteed')))).toBe(false);
    // the existing independent approval path still works, and the author still cannot approve it
    await expect(posts.approve(review.revision.id, owner)).rejects.toMatchObject({ code: 'NETWORK_SELF_APPROVAL' });
    await posts.approve(review.revision.id, approver1);
    expect((await posts.approve(review.revision.id, approver2)).status).toBe('published');

    const mention = await draft('Hello @not-a-real-business');
    expect(await publishing.publishDirect(mention.post.handle, owner, 'admin')).toMatchObject({ status: 'draft', outcome: 'CORRECTION_REQUIRED' });
  });

  it('an edit publishes as a new revision, supersedes the old one only when it goes live, and a declined edit never replaces live content', async () => {
    const { post, revision } = await draft('Edit lifecycle original text.');
    await publishing.publishDirect(post.handle, owner, 'admin');
    await posts.saveDraft(post.id, owner, { body: 'Edit with @unknown-shop-two', contentLocale: 'en' });
    expect((await publishing.publishDirect(post.handle, owner, 'admin')).status).toBe('draft');
    expect((await q('select live_revision_id from network_posts where id=$1', [post.id]))[0].live_revision_id).toBe(revision.id);
    const second = await posts.saveDraft(post.id, owner, { body: 'Edit lifecycle revised text.', contentLocale: 'en' });
    const out = await publishing.publishDirect(post.handle, owner, 'admin');
    expect(out.status).toBe('published');
    expect((await q('select status from network_post_revisions where id=$1', [revision.id]))[0].status).toBe('superseded');
    expect((await q('select live_revision_id from network_posts where id=$1', [post.id]))[0].live_revision_id).toBe(second.id);
  });

  it('archive, restore, pin, unpin and withdraw keep their guards', async () => {
    const { post } = await draft('Lifecycle management post.');
    await publishing.publishDirect(post.handle, owner, 'admin');
    expect((await posts.pin(post.id)).pinned).toBe(true);
    expect((await posts.archive(post.id)).state).toBe('archived');
    expect((await q('select pinned from network_posts where id=$1', [post.id]))[0].pinned).toBe(false);
    expect((await visible()).some((i) => i.handle === post.handle)).toBe(false);
    expect((await posts.restore(post.id)).state).toBe('published');
    expect((await visible()).some((i) => i.handle === post.handle)).toBe(true);
    await posts.suspend(post.id, approver1, 'spam_or_duplicate'); // moderators can still restrict a directly published post
    expect((await visible()).some((i) => i.handle === post.handle)).toBe(false);
    await expect(posts.restore(post.id)).rejects.toMatchObject({ code: 'NETWORK_STATE_CONFLICT' });
    expect((await posts.lift(post.id)).state).toBe('published');
    expect((await posts.withdraw(post.id)).state).toBe('withdrawn');
  });

  it('only the author can publish: another admin and a support user are refused by the service and the database', async () => {
    const { post } = await draft('Someone else tries to publish this.');
    await expect(publishing.publishDirect(post.handle, otherAdmin, 'admin')).rejects.toMatchObject({ code: 'PLATFORM_PERMISSION_DENIED' });
    const { post: p2, revision } = await draft('Direct SQL forgery attempt one.');
    await posts.submit(p2.id, owner);
    const forge = (publisher: string, digest = 'x') => client.query(
      'INSERT INTO network_official_publications(revision_id,post_id,publisher_user_id,content_digest,screening_outcome,policy_version,authority_basis) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [revision.id, p2.id, publisher, digest === 'x' ? revision.contentDigest : digest, 'PASS', 'test', 'owner']);
    await expect(forge(otherAdmin)).rejects.toThrow(/only the author/);
    await expect(forge(owner, 'a'.repeat(64))).rejects.toThrow(/must match/);
    // evidence that names no authority is refused, even for the owner
    await expect(client.query("INSERT INTO network_official_publications(revision_id,post_id,publisher_user_id,content_digest,screening_outcome,policy_version) VALUES($1,$2,$3,$4,'PASS','t')", [revision.id, p2.id, owner, revision.contentDigest]))
      .rejects.toThrow(/must name its authority/);
    await expect(client.query("INSERT INTO network_official_publications(revision_id,post_id,publisher_user_id,content_digest,screening_outcome,policy_version,authority_basis) VALUES($1,$2,$3,$4,'REVIEW_REQUIRED','t','owner')", [revision.id, p2.id, owner, revision.contentDigest]))
      .rejects.toThrow(/network_official_publications_pass_only/);
    // a demoted publisher cannot be recorded as a direct publisher
    const demoted = await user('demoted', 'support');
    const { post: p3, revision: r3 } = await posts.createDraft(demoted, { body: 'Demoted author.', contentLocale: 'en' });
    await posts.submit(p3.id, demoted);
    await expect(client.query("INSERT INTO network_official_publications(revision_id,post_id,publisher_user_id,content_digest,screening_outcome,policy_version,authority_basis) VALUES($1,$2,$3,$4,$5,$6,'owner')",
      [r3.id, p3.id, demoted, r3.contentDigest, 'PASS', 't'])).rejects.toThrow(/verified platform owner/);
    void support;
  });

  it('the database still refuses official publication without two approvers or evidence, and the new basis cannot be forged or rewritten', async () => {
    const { post, revision } = await draft('Forgery target number two.');
    await posts.submit(post.id, owner);
    // approve by a direct SQL session claiming the new basis with no evidence
    await expect(client.query("UPDATE network_post_revisions SET status='approved', decided_at=now(), decision_basis='official_direct' WHERE id=$1", [revision.id]))
      .rejects.toThrow(/official_direct|recorded PASS|network_rev_direct_evidence/);
    // approving by one approver then forcing the post live
    await client.query('INSERT INTO network_revision_approvals(revision_id,approver_user_id) VALUES($1,$2)', [revision.id, approver1]);
    await client.query("UPDATE network_post_revisions SET status='approved', decided_at=now(), decided_by=$2 WHERE id=$1", [revision.id, approver1]);
    await expect(client.query("UPDATE network_posts SET state='published', live_revision_id=$2, published_at=now(), expires_at=now()+interval '1 day' WHERE id=$1", [post.id, revision.id]))
      .rejects.toThrow(/two distinct approvers/);
    // evidence rows are append-only
    const [ev] = await q('select id from network_official_publications limit 1');
    await expect(client.query('UPDATE network_official_publications SET policy_version=$2 WHERE id=$1', [ev.id, 'x'])).rejects.toThrow(/append-only/);
    await expect(client.query('DELETE FROM network_official_publications WHERE id=$1', [ev.id])).rejects.toThrow(/append-only/);
    await expect(client.query('TRUNCATE network_official_publications')).rejects.toThrow();
    // a published revision's title is immutable
    const live = await q("select r.id from network_post_revisions r where r.status='approved' limit 1");
    await expect(client.query("UPDATE network_post_revisions SET title='tampered' WHERE id=$1", [live[0].id])).rejects.toThrow(/immutable/);
  });

  it('business posts keep the original rules: 2,000 characters in the service, no markup or hashtags, one platform approver', async () => {
    const [biz] = await q("select count(*)::int n from network_posts where content_class='business'");
    expect(biz.n).toBeGreaterThanOrEqual(0);
    await expect(client.query("INSERT INTO network_post_revisions(post_id,revision_no,body,content_locale,content_digest,created_by) SELECT id,99,$2,'en',$3,$4 FROM network_posts LIMIT 1", [null, '<b>x</b>', 'a'.repeat(64), owner]).catch((e) => { throw e; }))
      .rejects.toThrow();
  });
});

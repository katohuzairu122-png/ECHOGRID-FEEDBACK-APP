import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { auditLog, businesses, businessVerifications, partnerCapabilityApplications as applications, partnerCapabilityTerms as terms, permissions, rolePermissions, roles, userBusinessRoles, users, type PartnerCapability, type PartnerCapabilityState } from '../db/schema';
import { AppError } from '../lib/errors';

const denied=()=>new AppError('Direct business-wide authority required.',403,'PCA_CAPABILITY_AUTHORITY_REQUIRED');
const conflict=(message='Capability state or terms have changed.')=>new AppError(message,409,'PCA_CAPABILITY_CONFLICT');
const missing=()=>new AppError('Capability application not found.',404,'PCA_CAPABILITY_NOT_FOUND');
const liveStates=['pending','active','suspended'] as const;
const live=(status:PartnerCapabilityState)=>status==='pending'||status==='active'||status==='suspended';
export async function capabilityTermsDigest(text:string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
}
export function capabilityTransitionAllowed(from:PartnerCapabilityState,to:PartnerCapabilityState):boolean {
  return (from==='pending'&&(to==='active'||to==='rejected'||to==='withdrawn'))||
    (from==='active'&&(to==='suspended'||to==='withdrawn'))||(from==='suspended'&&to==='withdrawn');
}
async function authority(db:Db,businessId:string,actor:string) {
  const [row]=await db.select({id:userBusinessRoles.id}).from(userBusinessRoles)
    .innerJoin(users,eq(users.id,userBusinessRoles.userId))
    .innerJoin(roles,eq(roles.id,userBusinessRoles.roleId))
    .innerJoin(rolePermissions,eq(rolePermissions.roleId,roles.id))
    .innerJoin(permissions,eq(permissions.id,rolePermissions.permissionId))
    .where(and(eq(userBusinessRoles.businessId,businessId),eq(userBusinessRoles.userId,actor),
      isNull(userBusinessRoles.branchId),isNull(userBusinessRoles.deletedAt),
      eq(roles.businessId,businessId),isNull(roles.deletedAt),eq(users.status,'active'),eq(users.isDeleted,false),
      isNull(users.managedBusinessId),eq(permissions.key,'billing:manage'))).limit(1);
  if(!row)throw denied();
}
async function independentAdmin(db:Db,businessId:string,actor:string,acceptor:string) {
  if(actor===acceptor)throw denied();
  const [u]=await db.select({id:users.id}).from(users).where(and(eq(users.id,actor),eq(users.status,'active'),eq(users.isDeleted,false),eq(users.platformRole,'admin'))).limit(1);
  const [grant]=await db.select({id:userBusinessRoles.id}).from(userBusinessRoles).where(and(eq(userBusinessRoles.businessId,businessId),eq(userBusinessRoles.userId,actor),isNull(userBusinessRoles.deletedAt))).limit(1);
  if(!u||grant)throw denied();
}
async function requireVerifiedBusiness(db:Db,businessId:string,now:Date) {
  const [b]=await db.select({status:businesses.status,deleted:businesses.isDeleted}).from(businesses).where(eq(businesses.id,businessId)).limit(1);
  const [v]=await db.select().from(businessVerifications).where(eq(businessVerifications.businessId,businessId)).limit(1);
  if(!b||b.deleted||b.status!=='active'||!v||v.state!=='verified'||!v.verifiedAt||v.verifiedAt>now||(v.expiresAt&&v.expiresAt<=now))throw new AppError('A currently verified active business is required.',403,'PCA_CAPABILITY_VERIFICATION_REQUIRED');
}
async function currentTerms(db:Db,now:Date) {
  const [t]=await db.select().from(terms).where(isNull(terms.retiredAt)).limit(1);
  if(!t||t.effectiveAt>now||await capabilityTermsDigest(t.termsText)!==t.termsDigest)return null;
  return t;
}
const ownView=(r:typeof applications.$inferSelect)=>({id:r.id,capability:r.capability,status:r.status,termsVersion:r.termsVersion,termsDigest:r.termsDigest,acceptedAt:r.acceptedAt.toISOString(),updatedAt:r.updatedAt.toISOString()});

/** Candidate participation authority only. It never grants existing orphan
 * settlement permissions, Partner Credits, offer publication or continuity
 * eligibility. Approved immutable terms must exist independently of runtime. */
export class CapabilityEnrollmentService {
  constructor(private readonly db:Database){}
  async getTerms() {
    const t=await currentTerms(this.db,new Date());
    return t?{version:t.version,termsText:t.termsText,termsDigest:t.termsDigest,effectiveAt:t.effectiveAt.toISOString()}:null;
  }
  async ownStatus(businessId:string,actor:string) {
    await authority(this.db,businessId,actor);
    const t=await currentTerms(this.db,new Date());
    const rows=await this.db.select().from(applications).where(and(eq(applications.businessId,businessId),inArray(applications.status,[...liveStates]))).orderBy(desc(applications.acceptedAt));
    const history=await this.db.select().from(applications).where(eq(applications.businessId,businessId)).orderBy(desc(applications.acceptedAt),desc(applications.id)).limit(50);
    let verified=false;
    try {await requireVerifiedBusiness(this.db,businessId,new Date());verified=true;}catch(e){if(!(e instanceof AppError)||e.code!=='PCA_CAPABILITY_VERIFICATION_REQUIRED')throw e;}
    const effective=(capability:PartnerCapability)=>verified&&!!t&&rows.some(r=>r.capability===capability&&r.status==='active'&&r.termsVersion===t.version&&r.termsDigest===t.termsDigest);
    return {businessId,termsVersion:t?.version??null,verificationCurrent:verified,applications:rows.map(ownView),history:history.map(ownView),
      effectiveParticipation:{settlement:effective('settlement'),acquisition:effective('acquisition'),continuity:effective('settlement')&&effective('acquisition')},
      economicActivation:false,offerPublicationEnabled:false,customerContinuityEnabled:false};
  }
  async apply(input:{businessId:string;actor:string;capability:PartnerCapability;termsVersion:string;termsDigest:string}) {
    return this.db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'pca-capability:'+input.businessId},0))`);
      await authority(tx,input.businessId,input.actor);
      const now=new Date();
      await requireVerifiedBusiness(tx,input.businessId,now);
      const t=await currentTerms(tx,now);
      if(!t||t.version!==input.termsVersion||t.termsDigest!==input.termsDigest)throw conflict('Current authorized terms must be accepted.');
      const [existing]=await tx.select().from(applications).where(and(eq(applications.businessId,input.businessId),eq(applications.capability,input.capability),inArray(applications.status,[...liveStates]))).limit(1);
      if(existing){
        if(existing.status==='pending'&&existing.acceptedBy===input.actor&&existing.termsVersion===t.version&&existing.termsDigest===t.termsDigest)return {application:ownView(existing),replayed:true};
        throw conflict('Withdraw an existing participation record before making a new application.');
      }
      const [row]=await tx.insert(applications).values({businessId:input.businessId,capability:input.capability,termsVersion:t.version,termsDigest:t.termsDigest,acceptedBy:input.actor,updatedBy:input.actor,acceptedAt:now,updatedAt:now}).returning();
      if(!row)throw Error('Capability application insert failed');
      await tx.insert(auditLog).values({businessId:input.businessId,actorUserId:input.actor,action:'partner_capability.applied',entityType:'partner_capability_application',entityId:row.id,metadata:{capability:row.capability,termsVersion:t.version,termsDigest:t.termsDigest}});
      return {application:ownView(row),replayed:false};
    });
  }
  async transition(input:{businessId:string;applicationId:string;actor:string;to:'active'|'rejected'|'suspended'|'withdrawn';reasonCode?:'business_request'|'not_eligible'|'compliance_review'|'programme_exit';platform:boolean}) {
    return this.db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'pca-capability:'+input.businessId},0))`);
      const [row]=await tx.select().from(applications).where(and(eq(applications.id,input.applicationId),eq(applications.businessId,input.businessId))).for('update').limit(1);
      if(!row)throw missing();
      if(input.platform)await independentAdmin(tx,input.businessId,input.actor,row.acceptedBy);
      else {await authority(tx,input.businessId,input.actor);if(input.to!=='withdrawn')throw denied();}
      if(row.status===input.to&&row.updatedBy===input.actor)return {application:ownView(row),replayed:true};
      if(!capabilityTransitionAllowed(row.status,input.to))throw conflict();
      const now=new Date();
      if(input.to==='active'){
        await requireVerifiedBusiness(tx,input.businessId,now);
        await authority(tx,input.businessId,row.acceptedBy);
        const t=await currentTerms(tx,now);
        if(!t||row.termsVersion!==t.version||row.termsDigest!==t.termsDigest)throw conflict('Acceptance must match current terms.');
      }
      const [next]=await tx.update(applications).set({status:input.to,updatedAt:now,updatedBy:input.actor}).where(eq(applications.id,row.id)).returning();
      if(!next)throw Error('Capability transition missing');
      await tx.insert(auditLog).values({businessId:input.businessId,actorUserId:input.actor,action:'partner_capability.transitioned',entityType:'partner_capability_application',entityId:row.id,metadata:{from:row.status,to:input.to,capability:row.capability,reasonCode:input.reasonCode??null}});
      return {application:ownView(next),replayed:false};
    });
  }
  async listPending(actor:string) {
    const [admin]=await this.db.select({id:users.id}).from(users).where(and(eq(users.id,actor),eq(users.status,'active'),eq(users.isDeleted,false),eq(users.platformRole,'admin'))).limit(1);
    if(!admin)throw denied();
    const rows=await this.db.select().from(applications).where(eq(applications.status,'pending')).orderBy(applications.acceptedAt,applications.id).limit(100);
    return rows.filter(r=>live(r.status)).map(r=>({businessId:r.businessId,...ownView(r)}));
  }
}

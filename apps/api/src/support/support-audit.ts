import {sql} from 'drizzle-orm';
import type {Db} from '../db/client';
type AuditEntry={actorUserId:string;action:'support.case_transitioned'|'support.queue_viewed'|'support.appeal_decided'|'support.appeal_queue_viewed';entityType:'support_case'|'support_appeal';entityId?:string;metadata:Record<string,unknown>};
/** Uses the migration 0174 scoped, updatable view. No unrestricted audit_log grant is needed. */
export async function recordSupportAudit(db:Db,e:AuditEntry){
 await db.execute(sql`insert into gov_eng_support_audit(actor_user_id,action,entity_type,entity_id,metadata) values(${e.actorUserId}::uuid,${e.action},${e.entityType},${e.entityId??null}::uuid,${JSON.stringify(e.metadata)}::jsonb)`);
}

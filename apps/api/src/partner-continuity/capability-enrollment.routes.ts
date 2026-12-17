import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePermission } from '../middleware/require-permission';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { AppError } from '../lib/errors';
import { ok } from '../lib/response';
import { parseJsonBody } from '../lib/validate';
import { PARTNER_CAPABILITIES } from '../db/schema';
import { CapabilityEnrollmentService } from './capability-enrollment.service';

const applySchema=z.object({capability:z.enum(PARTNER_CAPABILITIES),termsVersion:z.string().regex(/^PCA-[A-Za-z0-9._-]{1,59}$/),termsDigest:z.string().regex(/^[a-f0-9]{64}$/),accepted:z.literal(true)}).strict();
const decisionSchema=z.object({to:z.enum(['active','rejected','suspended','withdrawn']),reasonCode:z.enum(['business_request','not_eligible','compliance_review','programme_exit'])}).strict();
const uuid=z.uuid();
function requireEnabled(env:Bindings){
  if(env.PCA_CAPABILITY_ENROLLMENT_ENABLED!=='true')throw new AppError('Partner capability enrollment is not enabled.',503,'PCA_CAPABILITY_DISABLED');
}

type BusinessEnv={Bindings:Bindings;Variables:AuthVariables&TenantVariables&AuditVariables};
export const partnerCapabilityRoutes=new Hono<BusinessEnv>();
partnerCapabilityRoutes.use('*',authenticate,resolveTenantContext,requireBusinessWideAccess,requirePermission('billing:manage'),async(c,next)=>{
  if(c.get('cashier')||c.get('branchId')||c.get('impersonatedBy'))throw new AppError('Direct business-wide authority required.',403,'PCA_CAPABILITY_AUTHORITY_REQUIRED');
  requireEnabled(c.env);
  c.header('Cache-Control','private, no-store');
  await next();
});
partnerCapabilityRoutes.get('/terms',async c=>{
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try{return ok(c,await new CapabilityEnrollmentService(db).getTerms());}
  finally{c.executionCtx.waitUntil(close());}
});
partnerCapabilityRoutes.get('/status',async c=>{
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try{return ok(c,await new CapabilityEnrollmentService(db).ownStatus(c.get('businessId'),c.get('userId')));}
  finally{c.executionCtx.waitUntil(close());}
});
partnerCapabilityRoutes.post('/applications',async c=>{
  const body=await parseJsonBody(c.req.raw,applySchema);
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try{
    const result=await new CapabilityEnrollmentService(db).apply({businessId:c.get('businessId'),actor:c.get('userId'),capability:body.capability,termsVersion:body.termsVersion,termsDigest:body.termsDigest});
    c.set('auditAlreadyRecorded',true);
    return ok(c,result);
  }finally{c.executionCtx.waitUntil(close());}
});
partnerCapabilityRoutes.post('/applications/:id/withdraw',async c=>{
  const id=uuid.safeParse(c.req.param('id'));
  if(!id.success)throw new AppError('Capability application not found.',404,'PCA_CAPABILITY_NOT_FOUND');
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try{
    const result=await new CapabilityEnrollmentService(db).transition({businessId:c.get('businessId'),applicationId:id.data,actor:c.get('userId'),to:'withdrawn',platform:false,reasonCode:'business_request'});
    c.set('auditAlreadyRecorded',true);
    return ok(c,result);
  }finally{c.executionCtx.waitUntil(close());}
});

type PlatformEnv={Bindings:Bindings;Variables:AuthVariables&PlatformVariables&AuditVariables};
export const platformPartnerCapabilityRoutes=new Hono<PlatformEnv>();
platformPartnerCapabilityRoutes.use('*',authenticate,requirePlatformRole(['admin']),async(c,next)=>{
  if(c.get('cashier')||c.get('impersonatedBy'))throw new AppError('Direct platform authority required.',403,'PCA_CAPABILITY_AUTHORITY_REQUIRED');
  requireEnabled(c.env);
  c.header('Cache-Control','private, no-store');
  await next();
});
platformPartnerCapabilityRoutes.get('/applications',async c=>{
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try{return ok(c,await new CapabilityEnrollmentService(db).listPending(c.get('userId')));}
  finally{c.executionCtx.waitUntil(close());}
});
platformPartnerCapabilityRoutes.post('/business/:businessId/applications/:id/decision',async c=>{
  const bid=uuid.safeParse(c.req.param('businessId')),id=uuid.safeParse(c.req.param('id'));
  if(!bid.success||!id.success)throw new AppError('Capability application not found.',404,'PCA_CAPABILITY_NOT_FOUND');
  const body=await parseJsonBody(c.req.raw,decisionSchema);
  const {db,close}=await createDb(c.env.HYPERDRIVE);
  try{
    const result=await new CapabilityEnrollmentService(db).transition({businessId:bid.data,applicationId:id.data,actor:c.get('userId'),platform:true,to:body.to,reasonCode:body.reasonCode});
    c.set('auditAlreadyRecorded',true);
    return ok(c,result);
  }finally{c.executionCtx.waitUntil(close());}
});

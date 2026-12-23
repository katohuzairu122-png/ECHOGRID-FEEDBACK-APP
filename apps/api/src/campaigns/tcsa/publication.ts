import {compileCampaign,type CampaignDefinition} from './template-registry';
export type Audience='business'|'community'|'network'|'public'|'segment';
export type Publication={id:string;merchantId:string;audience:Audience;segmentId?:string;surveyId?:string;campaign?:CampaignDefinition};
export type PublicationCapability='survey_publish'|'campaign_publish'|'campaign_trial'|'referral_ticket'|'combined_campaign'|'product_promotion';
/** TCSA-09: the metered capability of a publication. Product promotions, product trials and referral campaigns have their own Owner-approved allowances; a survey plus a campaign is combined. */
export function capabilityOf(p:Pick<Publication,'surveyId'|'campaign'>):PublicationCapability{
 const t=p.campaign?.template;
 if(t==='product_promotion')return 'product_promotion';
 if(t==='product_trial')return 'campaign_trial';
 if(t==='referral'||t==='product_referral')return 'referral_ticket';
 return p.surveyId&&p.campaign?'combined_campaign':p.campaign?'campaign_publish':'survey_publish';
}
export interface PublicationTransaction {
  authorize(actorId:string,merchantId:string):Promise<boolean>;
  consumeApprovedQuota(merchantId:string,capability:PublicationCapability,key:string):Promise<boolean>;
  ownsSurvey(merchantId:string,surveyId:string):Promise<boolean>;
  ownsSegment(merchantId:string,segmentId:string):Promise<boolean>;
  insertImmutable(p:Publication):Promise<void>;
  enqueueInPlatform(p:Publication):Promise<void>;
}
export interface PublicationStore {transaction<T>(fn:(tx:PublicationTransaction)=>Promise<T>):Promise<T>}
export async function publish(store:PublicationStore,actorId:string,input:Publication):Promise<Publication>{
 const p=structuredClone(input);
 if(!actorId||!p.id||!p.merchantId||!['business','community','network','public','segment'].includes(p.audience)||(!p.surveyId&&!p.campaign)||(p.audience==='segment')!==Boolean(p.segmentId))throw Error('invalid_publication');
 if(p.campaign){p.campaign=compileCampaign(p.campaign);if(p.campaign.terms.merchantId!==p.merchantId)throw Error('tenant_mismatch');}
 return store.transaction(async tx=>{
 if(!await tx.authorize(actorId,p.merchantId))throw Error('forbidden');
 if(p.surveyId&&!await tx.ownsSurvey(p.merchantId,p.surveyId))throw Error('survey_not_found');
 if(p.segmentId&&!await tx.ownsSegment(p.merchantId,p.segmentId))throw Error('segment_not_found');
 for(const r of p.campaign?.terms.rules??[])if(r.surveyId&&!await tx.ownsSurvey(p.merchantId,r.surveyId))throw Error('survey_not_found');
 const capability=capabilityOf(p);
 if(!await tx.consumeApprovedQuota(p.merchantId,capability,p.id))throw Error('entitlement_denied');
 await tx.insertImmutable(p);await tx.enqueueInPlatform(p);return p;
 });
}
export function externalDeliveryAllowed(consent:{optedIn:boolean;optedOut:boolean;providerEnabled:boolean}):boolean{return consent.optedIn&&!consent.optedOut&&consent.providerEnabled;}

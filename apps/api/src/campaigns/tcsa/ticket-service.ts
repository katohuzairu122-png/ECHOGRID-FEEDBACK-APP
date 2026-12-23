import {activate, redemption, selectEvidence, qualifies, validate, validateProduct, type Terms, type Ticket, type Evidence} from './policy';
export interface TicketTransaction {
  // Lock campaign first, then ticket; all methods share one database transaction.
  lockTerms(merchantId:string,campaignId:string):Promise<Terms|null>;
  lockTicket(campaignId:string,ticketId:string):Promise<Ticket|null>;
  countIssued(campaignId:string):Promise<number>;
  countHeld(campaignId:string,customerId:string):Promise<number>;
  insertTicket(ticket:Ticket):Promise<void>;
  saveTicket(ticket:Ticket):Promise<void>;
  reservedEvidence(ticket:Ticket):Promise<readonly Evidence[]>;
  // Unique merchant + purchase reference; verified by existing purchase service.
  lockPurchase(merchantId:string,purchaseId:string):Promise<{merchantId:string;branchId:string;customerId:string;currency:string;amountMinor:number;reversed:boolean}|null>;
  // Records the evidence this activation used (unique per publication + evidence); a duplicate means another ticket already used it.
  consumeEvidence(ticket:Ticket,evidence:readonly Evidence[]):Promise<void>;
  /** Net units already allocated (sales minus reversals): whole campaign and this customer. Read under the campaign lock. */
  unitsAllocated(campaignId:string,customerId:string):Promise<{total:number;customer:number}>;
  findSale(merchantId:string,key:string):Promise<ProductSale|null>;
  recordSale(sale:NewProductSale):Promise<ProductSale>;
  recordRedemption(record:{merchantId:string;purchaseId:string;ticketId:string;discountMinor:number}):Promise<void>;
}
export type NewProductSale={merchantId:string;campaignId:string;ticketId:string;customerId:string;branchId:string;actorUserId:string;units:number;regularUnitMinor:number;promoUnitMinor:number;discountMinor:number;payableMinor:number;currency:string;idempotencyKey:string};
export type ProductSale=NewProductSale&{id:string;evidenceClass:'MERCHANT_ATTESTED'};
export interface TicketStore { transaction<T>(work:(tx:TicketTransaction)=>Promise<T>):Promise<T> }
export class TicketService {
 constructor(private readonly store:TicketStore,private readonly clock:()=>number,private readonly id:()=>string){}
 claim(merchantId:string,campaignId:string,customerId:string){return this.store.transaction(async tx=>{
  const terms=await tx.lockTerms(merchantId,campaignId);const now=this.clock();
  if(!terms||terms.merchantId!==merchantId||terms.id!==campaignId||!customerId)throw Error('claim_denied');validate(terms);
  if(now<terms.starts||now>=terms.ends||await tx.countIssued(campaignId)>=terms.quantity||await tx.countHeld(campaignId,customerId)>=terms.maxHeld)throw Error('claim_denied');
  const ticket:Ticket={id:this.id(),campaignId,customerId,claimedAt:now,state:'claimed'};await tx.insertTicket(ticket);return ticket;
 });}
 activate(merchantId:string,campaignId:string,ticketId:string,customerId:string){return this.store.transaction(async tx=>{
  const terms=await tx.lockTerms(merchantId,campaignId);const ticket=await tx.lockTicket(campaignId,ticketId);
  if(!terms||terms.merchantId!==merchantId||!ticket||ticket.customerId!==customerId)throw Error('activation_denied');
  const events=await tx.reservedEvidence(ticket);const now=this.clock();const next=activate(terms,ticket,events,now);await tx.consumeEvidence(next,selectEvidence(terms,ticket.customerId,ticket.claimedAt,events.filter(e=>e.occurredAt<=now)));await tx.saveTicket(next);return next;
 });}
 /**
  * Native, merchant-attested product sale (TCSA-06-R01). Pricing, window, branch, per-customer and overall allocation and the non-purchase conditions are decided HERE
  * from the stored campaign under the campaign lock; the cashier supplies only units and the promotional price it believes applies, which must equal the campaign's.
  * The sale itself is the purchase condition. A replay of the same idempotency key returns the recorded sale.
  */
 confirmProductSale(merchantId:string,campaignId:string,ticketId:string,customerId:string,input:{branchId:string;actorUserId:string;units:number;promoUnitMinor:number;idempotencyKey:string}){return this.store.transaction(async tx=>{
  const terms=await tx.lockTerms(merchantId,campaignId);const ticket=await tx.lockTicket(campaignId,ticketId);
  const prior=await tx.findSale(merchantId,input.idempotencyKey);
  if(prior){if(prior.ticketId!==ticketId||prior.customerId!==customerId)throw Error('idempotency_conflict');return prior;}
  const now=this.clock();
  if(!terms||terms.merchantId!==merchantId||!terms.product||!ticket||ticket.customerId!==customerId||!['claimed','active'].includes(ticket.state))throw Error('redemption_denied');
  validate(terms);validateProduct(terms);const p=terms.product;
  if(now<terms.starts||now>=terms.ends||!terms.branches.includes(input.branchId)||!Number.isSafeInteger(input.units)||input.units<1||input.promoUnitMinor!==p.promoUnitMinor)throw Error('redemption_denied');
  const used=await tx.unitsAllocated(campaignId,customerId);
  if(used.total+input.units>terms.quantity||used.customer+input.units>p.maxPerCustomer)throw Error('allocation_exhausted');
  const conditions=terms.rules.filter(r=>r.kind!=='purchase');
  if(conditions.length){const sub={...terms,rules:conditions};const events=await tx.reservedEvidence(ticket);const seen=events.filter(e=>e.occurredAt<=now);
   if(!qualifies(sub,customerId,ticket.claimedAt,seen))throw Error('activation_denied');await tx.consumeEvidence(ticket,selectEvidence(sub,customerId,ticket.claimedAt,seen));}
  await tx.saveTicket({...ticket,state:'active'});await tx.saveTicket({...ticket,state:'redeemed'});
  return tx.recordSale({merchantId,campaignId,ticketId,customerId,branchId:input.branchId,actorUserId:input.actorUserId,units:input.units,regularUnitMinor:p.regularUnitMinor,promoUnitMinor:p.promoUnitMinor,discountMinor:(p.regularUnitMinor-p.promoUnitMinor)*input.units,payableMinor:p.promoUnitMinor*input.units,currency:terms.currency,idempotencyKey:input.idempotencyKey});
 });}
 redeem(merchantId:string,campaignId:string,ticketId:string,purchaseId:string,customerId:string){return this.store.transaction(async tx=>{
  const terms=await tx.lockTerms(merchantId,campaignId);const ticket=await tx.lockTicket(campaignId,ticketId);const purchase=await tx.lockPurchase(merchantId,purchaseId);
  if(!terms||terms.merchantId!==merchantId||!ticket||ticket.customerId!==customerId||!purchase||purchase.reversed)throw Error('redemption_denied');
  const result=redemption(terms,ticket,{...purchase,now:this.clock()});await tx.recordRedemption({merchantId,purchaseId,ticketId,discountMinor:result.discountMinor});await tx.saveTicket(result.ticket);return result;
 });}
}

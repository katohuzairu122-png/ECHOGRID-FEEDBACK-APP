import {activate, redemption, selectEvidence, validate, type Terms, type Ticket, type Evidence} from './policy';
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
  recordRedemption(record:{merchantId:string;purchaseId:string;ticketId:string;discountMinor:number}):Promise<void>;
}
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
 redeem(merchantId:string,campaignId:string,ticketId:string,purchaseId:string,customerId:string){return this.store.transaction(async tx=>{
  const terms=await tx.lockTerms(merchantId,campaignId);const ticket=await tx.lockTicket(campaignId,ticketId);const purchase=await tx.lockPurchase(merchantId,purchaseId);
  if(!terms||terms.merchantId!==merchantId||!ticket||ticket.customerId!==customerId||!purchase||purchase.reversed)throw Error('redemption_denied');
  const result=redemption(terms,ticket,{...purchase,now:this.clock()});await tx.recordRedemption({merchantId,purchaseId,ticketId,discountMinor:result.discountMinor});await tx.saveTicket(result.ticket);return result;
 });}
}

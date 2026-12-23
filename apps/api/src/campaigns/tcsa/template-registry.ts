import {templates,validate,validateProduct,type Terms} from './policy';
export type TemplateId=keyof typeof templates;
export type CampaignDefinition={template:TemplateId;version:number;terms:Terms};
export function compileCampaign(input:CampaignDefinition):CampaignDefinition {
 if(!Object.prototype.hasOwnProperty.call(templates,input.template)||!Number.isSafeInteger(input.version)||input.version<1) throw Error('invalid_template');
 validate(input.terms);
 const required=templates[input.template];
 const actual=new Set(input.terms.rules.map(r=>r.kind));
 if(input.template==='product_promotion'){validateProduct(input.terms);const purchase=input.terms.rules.filter(r=>r.kind==='purchase');if(purchase.length!==1||purchase[0]!.count!==1||purchase[0]!.productId!==(input.terms.product?.reference??input.terms.product?.name)||!input.terms.rules.every(r=>r.kind!=='community'))throw Error('template_rule_mismatch');}
 else if(input.terms.product)throw Error('invalid_product');
 if(input.template==='combined'){if(actual.size<2)throw Error('combined_requires_multiple_conditions');}
 else if(input.template!=='product_promotion'&&(actual.size!==required.length||required.some(k=>!actual.has(k))))throw Error('template_rule_mismatch');
 if(['product_launch','product_trial','product_validation','product_referral'].includes(input.template)&&!input.terms.rules.some(r=>r.kind==='purchase'&&r.productId))throw Error('product_required');
 if(input.template==='minimum_spend'&&!input.terms.rules.some(r=>r.kind==='purchase'&&(r.minMinor??0)>0))throw Error('minimum_spend_required');
 if(input.template==='repeat_purchase'&&!input.terms.rules.some(r=>r.kind==='purchase'&&r.count>1))throw Error('repeat_purchase_required');
 return structuredClone(input);
}

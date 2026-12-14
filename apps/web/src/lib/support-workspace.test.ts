import {describe,it,expect} from 'vitest';
import {supportUuid,supportFormReason,supportLabel} from './support-workspace';
describe('support workspace form boundary',()=>{
 it('accepts only canonical UUID shape and fixed appeal reasons',()=>{
 expect(supportUuid('123e4567-e89b-42d3-a456-426614174000')).toBe(true);
 for(const invalid of ['------------------------------------','/../private','1234',null])expect(supportUuid(invalid)).toBe(false);
 expect(supportFormReason('decision_error')).toBe('decision_error');
 expect(supportFormReason('unban')).toBeNull();
 expect(supportLabel('review_required')).toBe('review required');
 });
});

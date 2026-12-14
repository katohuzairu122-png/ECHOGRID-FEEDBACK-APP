import {describe,it,expect} from 'vitest';
import {INTENDED_UI_LOCALES} from '@echo-grid-feedback/shared-types';
import {governanceCopy,governanceLocales,governanceValue} from './governance-copy';
describe('confidential governance core labels',()=>{
 it('covers all four existing and twelve priority draft languages without changing release availability',()=>{expect(governanceLocales.sort()).toEqual([...INTENDED_UI_LOCALES].sort());for(const locale of INTENDED_UI_LOCALES){expect(governanceCopy(locale)('complaint').trim().length).toBeGreaterThan(0);expect(governanceValue(locale,'resolved').trim().length).toBeGreaterThan(0);}expect(governanceCopy('unknown')('submit')).toBe('Submit complaint');});
});

// I18N-GOV-02B. Offline tool, not imported by the application. Builds the INPUT an independent validator needs for one drafted locale (exact registry revision,
// the seven required areas, every source/translation pair) and a blank submission template. It performs no validation and produces NO validation record:
// a record exists only when an independent pass (a different run, model or tool from the drafter) fills the template in and it passes
// `toAiValidationRecord` in packages/shared-types. Usage: node --experimental-strip-types scripts/i18n-validation-packet.mjs <locale> <outDir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BATCH_2_DRAFT_LOCALES } from '../../../packages/shared-types/src/locale-registry.ts';
// Mirrors AI_VALIDATION_AREAS (packages/shared-types/src/translation-classification.ts; a unit test keeps the two equal): that module cannot be loaded by plain Node.
const AI_VALIDATION_AREAS = ['accuracy', 'grammar', 'placeholders', 'plurals', 'currency-date-number-formats', 'rtl', 'financial-and-security-wording'];
import { getReviewedLocaleRevision } from '../../../packages/shared-types/src/locale-registry.ts';

const [locale, outDir] = process.argv.slice(2);
if (!BATCH_2_DRAFT_LOCALES.includes(locale) || !outDir) { console.error('usage: i18n-validation-packet.mjs <hi|ur|fil|bn|sw|lg|tr|de|pt|ru|id|zh-Hans> <outDir>'); process.exit(2); }
const web = resolve(import.meta.dirname, '..');
const read = (p) => JSON.parse(readFileSync(resolve(web, p), 'utf8'));
const flatten = (o, prefix = '', out = {}) => { for (const [k, v] of Object.entries(o)) { const key = prefix ? `${prefix}.${k}` : k; if (v && typeof v === 'object') flatten(v, key, out); else out[key] = String(v); } return out; };

const english = {};
for (const ns of ['analytics', 'auth', 'b2b', 'branches', 'businessCommunity', 'cashier', 'common', 'dashboard', 'feedback', 'landing', 'legal', 'loyalty', 'messaging', 'notifications', 'platform']) Object.assign(english, flatten(read(`messages/en/${ns}.json`), ns));
const translated = { ...flatten(read(`localization-drafts/batch-2-entry/${locale}.json`)), ...read(`localization-drafts/batch-2-claude/${locale}.json`) };
const pairs = Object.keys(translated).sort().filter((k) => k in english).map((key) => ({ key, source: english[key], translation: translated[key] }));
const revision = getReviewedLocaleRevision(locale);

mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, `validation-packet-${locale}.json`), JSON.stringify({
  locale, revision, requiredAreas: AI_VALIDATION_AREAS, pairCount: pairs.length,
  instructions: 'Validate every pair in all required areas. List findings; the record counts only with zero open findings. This is not a native-speaker certification. The validator must be a different model or tool from the drafter and a different run.',
  submissionTemplate: { locale, revision, validator: '', draftedWith: '', draftingRun: '', validationRun: '', performedAt: '', areas: [], openFindings: null, evidence: '', notNativeSpeakerCertification: true },
  pairs,
}, null, 1) + '\n');
console.log(`${locale}: ${pairs.length} pairs, revision ${revision}. No validation was performed and no record was produced.`);

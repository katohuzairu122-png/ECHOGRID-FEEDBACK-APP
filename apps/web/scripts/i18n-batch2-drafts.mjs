// Offline Batch 2 review only. This module is not imported by the application.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import {
  BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY,
} from '../../../packages/shared-types/src/locale-registry.ts';

const sourceRoot = new URL('../messages/en/', import.meta.url);
const draftRoot = new URL('../localization-drafts/batch-2-entry/', import.meta.url);
const json = (url) => JSON.parse(readFileSync(url, 'utf8'));
const scripts = {
  Arab: /\p{Script=Arabic}/u,
  Beng: /\p{Script=Bengali}/u,
  Cyrl: /\p{Script=Cyrillic}/u,
  Deva: /\p{Script=Devanagari}/u,
  Hans: /\p{Script=Han}/u,
  Latn: /\p{Script=Latin}/u,
};
const plainText = /^[^{}<>\p{Bidi_Control}\uFFFD]+$/u;
const brand = 'Tentaship';
const customer = 'loyalty.customer';
const numericCopy = new Set([
  'auth.signup.passwordHint', 'auth.resetPassword.passwordHint', 'auth.forgotPassword.submittedBody',
  `${customer}.emailAuth.sentDescription`,
]);
const structuredCopy = new Map([
  [`${customer}.emailAuth.passwordHint`, 'min'],
  [`${customer}.emailAuth.errors.password_too_short`, 'min'],
  [`${customer}.accountRecovery.holdUntil`, 'date'],
  [`${customer}.emailAuth.registrationLegalNotice`, 'legalLinks'],
]);

// Only these explicit contracts are supported. Do not silently interpret new ICU syntax or arbitrary HTML.
function validCopy(key, value) {
  const contract = structuredCopy.get(key);
  if (!contract) return plainText.test(value);
  if (contract === 'legalLinks') {
    let text = value;
    for (const tag of ['terms', 'privacy']) {
      const pair = new RegExp(`<${tag}>([^<>{}]+)</${tag}>`);
      const match = text.match(pair);
      if (!match?.[1].trim() || text.includes(`'<${tag}>`)) return false;
      text = text.replace(pair, '$1');
    }
    return plainText.test(text);
  }
  const marker = `{${contract}}`;
  return value.includes(marker) && !value.includes(`'${marker}`) && plainText.test(value.replace(marker, ''));
}
const numbers = (value) => value.match(/\d+/g) ?? [];

function flatten(value, path = [], rows = new Map()) {
  if (typeof value === 'string') rows.set(path.join('.'), value);
  else if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) {
    for (const [key, entry] of Object.entries(value)) flatten(entry, [...path, key], rows);
  } else throw new Error(`Expected plain message or namespace at ${path.join('.')}`);
  return rows;
}

export function validateDraft(locale, draft, source) {
  const errors = [];
  try {
    const translated = flatten(draft);
    const reference = flatten(source);
    const script = scripts[LOCALE_REGISTRY[locale]?.script];
    if (!script) return [`${locale}: no offline script rule`];
    for (const [key, original] of reference) {
      const value = translated.get(key)?.trim();
      if (!value) {
        errors.push(`${locale}:${key}: missing or blank message`);
        continue;
      }
      if (!validCopy(key, original)) errors.push(`en:${key}: source does not match the offline message contract`);
      if (!validCopy(key, value)) errors.push(`${locale}:${key}: ${structuredCopy.has(key) ? 'invalid structured message' : 'invalid plain-text message'}`);
      if (value === original.trim()) errors.push(`${locale}:${key}: unchanged English`);
      if (original.includes(brand) && !value.includes(brand)) errors.push(`${locale}:${key}: missing product name`);
      if (numericCopy.has(key) && !isDeepStrictEqual(numbers(value), numbers(original))) errors.push(`${locale}:${key}: source numeric values changed`);
      if (!script.test(value.replaceAll(brand, ''))) errors.push(`${locale}:${key}: expected script absent`);
    }
    for (const key of translated.keys()) if (!reference.has(key)) errors.push(`${locale}:${key}: unexpected key outside the review scope`);
  } catch (error) {
    errors.push(`${locale}: ${error.message}`);
  }
  return errors;
}

function countSourceStrings(value) {
  if (typeof value === 'string') return 1;
  if (!value || typeof value !== 'object') return 0;
  return Object.values(value).reduce((total, entry) => total + countSourceStrings(entry), 0);
}

export function readEntryReview() {
  const messages = Object.fromEntries(readdirSync(sourceRoot).filter((name) => name.endsWith('.json')).map((name) => [
    name.slice(0, -5), json(new URL(name, sourceRoot)),
  ]));
  const scoped = { common: { language: messages.common.language }, auth: {
    loginChooser: messages.auth.loginChooser, accountChooser: messages.auth.accountChooser, login: messages.auth.login,
    signup: messages.auth.signup, chooser: messages.auth.chooser,
    forgotPassword: messages.auth.forgotPassword, resetPassword: messages.auth.resetPassword,
  }, loyalty: { customer: {
    emailAuth: messages.loyalty.customer.emailAuth, accountRecovery: messages.loyalty.customer.accountRecovery,
  } } };
  const source = json(new URL('source.en.json', draftRoot));
  const errors = [];
  if (!isDeepStrictEqual(source, scoped)) errors.push('English source changed; reconcile the reviewed snapshot and all drafts before proceeding.');
  const dossiers = BATCH_2_DRAFT_LOCALES.map((locale) => {
    const draft = json(new URL(`${locale}.json`, draftRoot));
    errors.push(...validateDraft(locale, draft, scoped));
    return { locale, draft };
  });
  const actualFiles = readdirSync(draftRoot).filter((name) => name.endsWith('.json')).sort();
  if (!isDeepStrictEqual(actualFiles, ['source.en.json', ...BATCH_2_DRAFT_LOCALES.map((locale) => `${locale}.json`)].sort())) {
    errors.push('Unexpected or missing offline draft files.');
  }
  return { errors, dossiers, scopedKeys: flatten(scoped).size, totalSourceKeys: countSourceStrings(messages) };
}

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function renderCustomerCopy(messages, namespace, marker) {
  const entries = [...flatten(messages)].map(([key, value]) => {
    const contract = structuredCopy.get(`${customer}.${namespace}.${key}`);
    let sample = escape(value);
    if (contract === 'min') sample = sample.replace('{min}', '<bdi dir="ltr">12</bdi>');
    if (contract === 'date') sample = sample.replace('{date}', '<bdi dir="ltr">2030-01-15</bdi>');
    if (contract === 'legalLinks') {
      for (const tag of ['terms', 'privacy']) {
        sample = sample.replace(`&lt;${tag}&gt;`, '<strong>').replace(`&lt;/${tag}&gt;`, '</strong>');
      }
    }
    return `<div class="copy-row"><dt><code dir="ltr">${escape(key)}</code></dt><dd>${sample}</dd></div>`;
  }).join('');
  return `<article ${marker}><h3>${escape(messages.signUpTitle ?? messages.title)}</h3><dl class="copy-grid">${entries}</dl></article>`;
}

/** Review specimen only: no login, cookies, network, runtime routes or persistence. */
export function renderEntryPreview(dossiers) {
  const cards = dossiers.map(({ locale, draft }) => {
    const def = LOCALE_REGISTRY[locale];
    const { loginChooser: signIn, accountChooser: continueAs, login, signup, chooser, forgotPassword, resetPassword } = draft.auth;
    const language = draft.common.language;
    return `<section data-locale="${locale}" lang="${locale}" dir="${def.direction}">
      <header><bdi>${escape(def.nativeName)}</bdi> · <bdi>${locale}</bdi></header>
      <h2>${escape(signIn.title)}</h2><p>${escape(signIn.description)}</p>
      <div class="options"><article><h3>${escape(signIn.businessTitle)}</h3><p>${escape(signIn.businessBody)}</p><p class="action">${escape(signIn.businessCta)}</p></article>
      <article><h3>${escape(signIn.customerTitle)}</h3><p>${escape(signIn.customerBody)}</p><p class="action">${escape(signIn.customerCta)}</p></article></div>
      <p>${escape(signIn.noAccount)} <strong>${escape(signIn.createAccount)}</strong></p>
      <hr><h3>${escape(continueAs.title)}</h3><p>${escape(continueAs.description)}</p>
      <div class="options"><article><h4>${escape(continueAs.customer)}</h4><p>${escape(continueAs.customerHint)}</p></article>
      <article><h4>${escape(continueAs.business)}</h4><p>${escape(continueAs.businessHint)}</p></article></div>
      <p>${escape(continueAs.expired)}</p><hr>
      <div class="options" data-sign-in-copy>
        <article><p>${escape(login.brandEyebrow)}</p><h3>${escape(login.brandTitle)}</h3>
          <p>${escape(login.brandDescription)}</p><ul><li>${escape(login.featureFeedback)}</li>
          <li>${escape(login.featureLoyalty)}</li><li>${escape(login.featureInsights)}</li></ul>
        </article>
        <article><p>${escape(login.formEyebrow)}</p><h3>${escape(login.title)}</h3><p>${escape(login.description)}</p>
          <dl><dt>${escape(login.emailLabel)}</dt><dd><bdi dir="ltr">review@example.test</bdi></dd>
          <dt>${escape(login.passwordLabel)}</dt><dd aria-hidden="true">••••••••</dd></dl>
          <p>${escape(login.showPassword)} · ${escape(login.hidePassword)}</p>
          <p>${escape(login.showConfirmPassword)} · ${escape(login.hideConfirmPassword)}</p>
          <p class="action">${escape(login.submit)} · ${escape(login.submitPending)}</p>
          <p>${escape(login.forgotPasswordLink)} · ${escape(login.noAccount)} ${escape(login.signupLink)}</p>
          <p>${escape(login.backHome)} · ${escape(login.supportLink)}</p>
          <p>${escape(login.legalLabel)}: ${escape(login.privacyLink)} · ${escape(login.termsLink)}</p>
          <ul class="errors"><li>${escape(login.errors.invalid_credentials)}</li>
          <li>${escape(login.errors.rate_limited)}</li><li>${escape(login.errors.unavailable)}</li></ul>
        </article>
      </div><hr>
      <div class="options" data-registration-copy>
        <article>
          <h3>${escape(chooser.title)}</h3><p>${escape(chooser.description)}</p>
          <h4>${escape(chooser.ownerTitle)}</h4><p>${escape(chooser.ownerBody)}</p><p class="action">${escape(chooser.ownerCta)}</p>
          <h4>${escape(chooser.customerTitle)}</h4><p>${escape(chooser.customerBody)}</p><p class="action">${escape(chooser.customerCta)}</p>
          <p>${escape(chooser.customerNote)}</p><p>${escape(chooser.haveAccount)} ${escape(chooser.ownerLogin)} · ${escape(chooser.customerLogin)}</p>
        </article>
        <article>
          <p>${escape(signup.businessBadge)}</p><h3>${escape(signup.title)}</h3><p>${escape(signup.description)}</p>
          <ul><li>${escape(signup.fullNameLabel)}</li><li>${escape(signup.emailLabel)}</li><li>${escape(signup.passwordLabel)}: ${escape(signup.passwordHint)}</li></ul>
          <p>${escape(signup.acceptTermsPrefix)} ${escape(signup.termsLink)} ${escape(signup.and)} ${escape(signup.privacyLink)}</p>
          <p class="action">${escape(signup.submit)} · ${escape(signup.submitPending)}</p>
          <p>${escape(signup.hasAccount)} ${escape(signup.loginLink)}</p>
          <p>${escape(signup.customerPrompt)} ${escape(signup.customerLink)}</p>
        </article>
      </div><hr>
      <div class="options" data-recovery-copy>
        <article>
          <h3>${escape(forgotPassword.title)}</h3><p>${escape(forgotPassword.description)}</p>
          <dl><dt>${escape(forgotPassword.emailLabel)}</dt><dd><bdi dir="ltr">review@example.test</bdi></dd></dl>
          <p class="action">${escape(forgotPassword.submit)} · ${escape(forgotPassword.submitPending)}</p>
          <h4>${escape(forgotPassword.submittedDescription)}</h4><p>${escape(forgotPassword.submittedBody)}</p>
          <p>${escape(forgotPassword.backToLogin)}</p>
        </article>
        <article>
          <h3>${escape(resetPassword.title)}</h3><p>${escape(resetPassword.description)}</p>
          <ul><li>${escape(resetPassword.newPasswordLabel)}</li><li>${escape(resetPassword.confirmPasswordLabel)}</li></ul>
          <p>${escape(resetPassword.passwordHint)}</p>
          <p class="action">${escape(resetPassword.submit)} · ${escape(resetPassword.submitPending)}</p>
          <p>${escape(resetPassword.successBody)} ${escape(resetPassword.successLoginLink)}</p>
          <h4>${escape(resetPassword.missingTokenDescription)}</h4><p>${escape(resetPassword.missingTokenBody)}</p>
          <p>${escape(resetPassword.requestNewLink)}</p>
        </article>
      </div><hr><h3>${escape(language.label)}</h3>
      <p>${escape(language.search)} · ${escape(language.closeSearch)}</p>
      <p>${escape(language.noMatches)}</p><p>${escape(language.saveError)}</p>
      <hr>${renderCustomerCopy(draft.loyalty.customer.emailAuth, 'emailAuth', 'data-customer-email-copy')}
      <hr>${renderCustomerCopy(draft.loyalty.customer.accountRecovery, 'accountRecovery', 'data-customer-recovery-copy')}
    </section>`;
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tentaship · Batch 2 translation review</title>
<style>
:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:#eef3f1;color:#122923}
main{max-width:72rem;margin:auto;padding:clamp(.75rem,3vw,2rem)}
section{background:#fff;border:1px solid #afc5b9;border-radius:1rem;padding:1rem;margin-block:1rem;overflow-wrap:anywhere}
.options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}
article{padding:.75rem;background:#e4f6ec;border-radius:.75rem}
dl{margin-block:.75rem}dd{margin-inline-start:0}.errors{border-inline-start:3px solid #b04c34;padding-inline-start:1.5rem}
.copy-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
.copy-row{border:1px solid currentColor;border-radius:.4rem;padding:.5rem;min-width:0}
.copy-row dt{font-size:.75rem}.copy-row dd{line-height:1.5}
@media(max-width:38rem){.copy-grid{grid-template-columns:1fr}}
.action{font-weight:700}h2,h3,h4{line-height:1.4}
@media(max-width:38rem){.options{grid-template-columns:1fr}}
@media(prefers-color-scheme:dark){body{background:#12241e;color:#f2fbf6}section{background:#1c3129;border-color:#536c60}article{background:#29483a}}
</style>
<main><h1>Tentaship · Batch 2 translation review</h1><p>Offline specimens only. Drafts are not published, not available for selection, and not linguistically reviewed. The password length and date shown below are specimens, not runtime values. Terms and privacy labels are drafts, not translated policies.</p>${cards}</main></html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = readEntryReview();
  if (report.errors.length) {
    console.error(report.errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`${report.dossiers.length} draft locales: ${report.scopedKeys}/${report.totalSourceKeys} source keys each; ${report.dossiers.length * report.scopedKeys} checked strings. No locale activated.`);
    if (process.argv[2]) writeFileSync(process.argv[2], renderEntryPreview(report.dossiers), { flag: 'wx' });
  }
}

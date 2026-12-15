import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import {
  BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY, isOwnerActivatedUnreviewed, localeSchema, resolveSupportedLocale, searchSupportedLocales,
} from '@echo-grid-feedback/shared-types';

const review = resolve(__dirname, '../../scripts/i18n-batch2-drafts.mjs');

describe('I18N-GLOBAL Batch 2 offline entry drafts', () => {
  it('reviews all twelve against the exact English source without changing availability', () => {
    const out = execFileSync(process.execPath, ['--experimental-strip-types', review], { encoding: 'utf8' });
    expect(out).toMatch(/12 draft locales: 3648\/\d+ source keys each; 43776 checked strings\. This check activates no locale\./);
    for (const code of BATCH_2_DRAFT_LOCALES) {
      const active = LOCALE_REGISTRY[code].available;
      expect(LOCALE_REGISTRY[code].readiness).toBe(active ? (isOwnerActivatedUnreviewed(code) ? 'owner-activated-unreviewed' : 'approved') : 'translation-in-development');
      expect(localeSchema.safeParse(code).success).toBe(active);
      expect(resolveSupportedLocale(code)).toBe(active ? code : 'en');
      expect(searchSupportedLocales(code).includes(code)).toBe(active);
      expect(existsSync(resolve(__dirname, '../../messages', code))).toBe(false);
    }
  });

  it('exports translated sign-in, registration and recovery copy without a functional form or outbound resources', () => {
    // The full offline preview grows with each slice; do not stream it through execFileSync's stdout limit.
    const directory = mkdtempSync(resolve(tmpdir(), 'tentaship-locale-preview-'));
    let out: string;
    try {
      const preview = resolve(directory, 'review.html');
      execFileSync(process.execPath, ['--experimental-strip-types', review, preview], { encoding: 'utf8' });
      out = readFileSync(preview, 'utf8');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }

    expect(out).toContain('<section data-locale="ur" lang="ur" dir="rtl">');
    expect(out).toContain('<bdi dir="ltr">review@example.test</bdi>');
    expect(out).toContain('default-src');
    expect(out.match(/data-sign-in-copy/g)).toHaveLength(12);
    expect(out.match(/data-registration-copy/g)).toHaveLength(12);
    expect(out.match(/data-recovery-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-email-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-recovery-copy/g)).toHaveLength(12);
    expect(out).toContain('<bdi dir="ltr">2030-01-15</bdi>');
    expect(out).toContain('<bdi dir="ltr">+12025550135</bdi>');
    expect(out).toContain('<bdi>Example Café</bdi>');
    for (const surface of ['phone-login','phone-verify','join-hub','invite','consent']) {
      expect(out.split(`data-customer-${surface}-copy`)).toHaveLength(13);
    }
    expect(out).not.toMatch(/\{(?:phone|name|businessName|branchName)\}/);
    expect(out).toContain('<bdi dir="ltr">EXAMPLE-482</bdi>');
    expect(out).not.toContain('{digest}');
    expect(out.match(/data-staff-loyalty-tiers-copy/g)).toHaveLength(12);
    expect(out.match(/data-staff-loyalty-rewards-copy/g)).toHaveLength(12);
    expect(out.match(/data-staff-loyalty-reward-form-copy/g)).toHaveLength(12);
    expect(out.match(/data-staff-campaign-dashboard-copy/g)).toHaveLength(12);
    expect(out.match(/data-loyalty-programme-overview-copy/g)).toHaveLength(12);
    expect(out.match(/data-loyalty-programme-types-copy/g)).toHaveLength(12);
    expect(out).toContain('<bdi dir="ltr">100+</bdi>');
    expect(out).not.toContain('{points}+');
    expect(out.match(/data-customer-surveys-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-settings-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-profile-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-community-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-business-dashboard-copy/g)).toHaveLength(12);
    expect(out.match(/data-reward-wallet-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-qr-page-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-loyalties-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-scan-business-copy/g)).toHaveLength(12);
    expect(out.match(/data-customer-qr-activity-copy/g)).toHaveLength(12);
    expect(out).not.toMatch(/\{(?:value|max|business)\}/);
    expect(out.match(/data-cashier-device-copy/g)).toHaveLength(12);
    expect(out.match(/data-cashier-dashboard-copy/g)).toHaveLength(12);
    expect(out.match(/data-cashier-activity-copy/g)).toHaveLength(12);
    expect(out.match(/data-cashier-admin-invitations-copy/g)).toHaveLength(12);
    expect(out.match(/data-cashier-managed-accounts-copy/g)).toHaveLength(12);
    expect(out.match(/data-cashier-login-copy/g)).toHaveLength(12);
    for (const surface of ['redeem', 'branch', 'invite']) {
      expect(out.split(`data-cashier-${surface}-copy`)).toHaveLength(13);
    }
    expect(out.match(/<bdi dir="ltr">02:30<\/bdi>/g)).toHaveLength(12);
    expect(out).not.toMatch(/\{(?:points|branch|time|code)\}/);
    expect(out.match(/data-staff-serve-copy/g)).toHaveLength(12);
    expect(out.match(/data-staff-redemption-copy/g)).toHaveLength(12);
    expect(out.match(/<bdi dir="ltr">DEMO482Q<\/bdi>/g)).toHaveLength(12);
    expect(out.match(/<bdi dir="ltr">DEMO-R48Q<\/bdi>/g)).toHaveLength(12);
    expect(out.match(/<bdi dir="ltr">\+15551234567<\/bdi>/g)).toHaveLength(24);
    expect(out).not.toMatch(/\{status\}|&lt;machine&gt;/);
    expect(out.match(/<bdi>Sam Example<\/bdi>/g)).toHaveLength(36);
    expect(out.match(/<bdi>Alex Example<\/bdi>/g)).toHaveLength(36);
    expect(out).toContain('<bdi>3</bdi>');
    expect(out).toContain('<bdi>5</bdi>');
    expect(out.match(/<bdi dir="ltr">Ctrl\/Cmd<\/bdi>/g)).toHaveLength(12);
    expect(out).not.toContain('{min}');
    expect(out).not.toContain('{date}');
    expect(out.match(/data-feedback-form-builder-copy/g)).toHaveLength(12);
    expect(out).not.toContain('{number}');
    expect(out.match(/data-loyalty-card-designer-copy/g)).toHaveLength(12);
    expect(out.match(/data-loyalty-automation-copy/g)).toHaveLength(12);
    expect(out).not.toContain('{max}');
    expect(out.match(/<bdi dir="ltr">640×480<\/bdi>/g)).toHaveLength(12);
    expect(out).not.toContain('{style}');
    expect(out).not.toContain('{threshold}');
    expect(out.match(/<bdi dir="ltr">7\.2:1<\/bdi>/g)).toHaveLength(12);
    expect(out).not.toMatch(/<(form|input|button|a|script)\b/i);
  });

  it('rejects changing the published reset lifetime and password length in draft copy', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const src={auth:{signup:{passwordHint:'At least 12 characters.'},forgotPassword:{submittedBody:'Link expires after 60 minutes.'}}};
      const draft={auth:{signup:{passwordHint:'Mindestens 8 Zeichen.'},forgotPassword:{submittedBody:'Der Link läuft nach 30 Minuten ab.'}}};
      process.stdout.write(JSON.stringify(validateDraft('de',draft,src)));`,
    ], { encoding: 'utf8' });

    expect(JSON.parse(out)).toEqual([
      'de:auth.signup.passwordHint: source numeric values changed',
      'de:auth.forgotPassword.submittedBody: source numeric values changed',
    ]);
  });

  it('requires exact placeholders and paired policy tags without allowing extra markup', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const emailAuth = {
        passwordHint: 'At least {min} characters.',
        registrationLegalNotice: 'Review <terms>Terms</terms> and <privacy>Privacy</privacy>.',
      };
      const accountRecovery = {holdUntil: 'On hold until {date}.'};
      const code = (email, recovery) => ({loyalty:{customer:{emailAuth:email,accountRecovery:recovery}}});
      const source = code(emailAuth, accountRecovery);
      const ok = code({passwordHint:'Mindestens {min} Zeichen.',
        registrationLegalNotice:'Lesen Sie <privacy>Datenschutz</privacy> und <terms>Bedingungen</terms>.'},
        {holdUntil:'Gesperrt bis {date}.'});
      const bad = code({passwordHint:'Mittlerweile {min} oder {min} Zeichen.',
        registrationLegalNotice:'Lesen Sie <terms><privacy>Text</privacy></terms> und <a>mehr</a>.'},
        {holdUntil:'Gesperrt bis {day}.'});
      process.stdout.write(JSON.stringify([validateDraft('de',ok,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.customer.emailAuth.passwordHint: invalid structured message',
      'de:loyalty.customer.emailAuth.registrationLegalNotice: invalid structured message',
      'de:loyalty.customer.accountRecovery.holdUntil: invalid structured message',
    ]]);
  });

  it('preserves full country-code examples, verification copy and names as placeholders', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const s={loyalty:{customer:{phoneVerify:{phoneHint:'Try +965 or +1.',codeDescription:'We sent a code to {phone}. It expires in 10 minutes.'},invite:{subtitle:'Invited at {branchName}.'}}}};
      const d={loyalty:{customer:{phoneVerify:{phoneHint:'Versuchen Sie 965 oder +1.',codeDescription:'Der Code für {phone} ist 15 Minuten gültig.'},invite:{subtitle:'Eingeladen bei {businessName}.'}}}};
      process.stdout.write(JSON.stringify(validateDraft('de',d,s)));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([
      'de:loyalty.customer.phoneVerify.phoneHint: source numeric values changed',
      'de:loyalty.customer.phoneVerify.codeDescription: source numeric values changed',
      'de:loyalty.customer.invite.subtitle: invalid structured message',
    ]);
  });

  it('checks locale-specific plural forms and rejects missing clauses and extra ICU syntax', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const s={common:{workspace:{unreadMessages:'{count, plural, one {# unread message} other {# unread messages}}'}}};
      const d=(unreadMessages)=>({common:{workspace:{unreadMessages}}});
      const good=validateDraft('ru',d('{count, plural, one {# сообщение} few {# сообщения} many {# сообщений} other {# сообщения}}'),s);
      const bad=validateDraft('ru',d('{count, plural, offset:1 one {# сообщение} other {# сообщений}}'),s);
      const missing=validateDraft('ru',d('{count, plural, one {# сообщение} other {# сообщений}}'),s);
      process.stdout.write(JSON.stringify([good,bad,missing]));`,
    ], { encoding: 'utf8' });
    const error = 'ru:common.workspace.unreadMessages: invalid structured message';
    expect(JSON.parse(out)).toEqual([[], [error], [error]]);
  });

  it('accepts localized survey rating argument order and rejects dropped, duplicated or changed arguments', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(ratingOf)=>({loyalty:{customer:{surveys:{take:{ratingOf}}}}});
      const source=doc('{value} of {max}');
      const results=['{max} में से {value}', 'अंक {value}', '{value} और {value} {max}', '{value} पर {maximum}']
        .map((copy)=>validateDraft('hi',doc(copy),source).some((error)=>error.includes('invalid structured message')));
      process.stdout.write(JSON.stringify(results));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([false, true, true, true]);
  });

  it('preserves cashier machine markup, example number and invariant symbol', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import { validateDraft } from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(reviewedReward,scanFieldHint,international)=>({loyalty:{staff:{serve:{
        continuation:{reviewedReward},scanFieldHint,counter:{international}
      }}}});
      const source=doc('Code: <machine>{code}</machine>. Used: {points}.','Try +15551234567.','+');
      const good=validateDraft('de',doc('Punkte: {points}. Code: <machine>{code}</machine>.','Ruf +15551234567 an.','+'),source);
      const bad=validateDraft('de',doc('Punkte: {points}. Code: <b>{code}</b>.','Ruf 15551234567 an.','-'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.staff.serve.continuation.reviewedReward: invalid structured message',
      'de:loyalty.staff.serve.scanFieldHint: source numeric values changed',
      'de:loyalty.staff.serve.counter.international: invariant symbol changed',
    ]]);
  });

  it('checks the invitation lifetime and rejects dropping its expiry placeholder', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(hoursHint,createdNote)=>({cashier:{dashboard:{invitations:{hoursHint,createdNote}}}});
      const source=doc('1 to 168 hours.','Valid until {time}.');
      const good=validateDraft('de',doc('1 bis 168 Stunden.','Gültig bis {time}.'),source);
      const bad=validateDraft('de',doc('1 bis 180 Stunden.','Gültig bis morgen.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:cashier.dashboard.invitations.hoursHint: source numeric values changed',
      'de:cashier.dashboard.invitations.createdNote: invalid structured message',
    ]]);
  });

  it('protects cashier account limits and the branch argument', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(hint,usernameHint,passwordNeeds,worksAt)=>({cashier:{dashboard:{accounts:{reauth:{hint},create:{usernameHint,passwordNeeds,worksAt}}}}});
      const source=doc('Valid for 5 minutes.','3 to 32 characters.','At least 8 characters.','Works at {branch}.');
      const good=validateDraft('de',doc('Gilt 5 Minuten.','3 bis 32 Zeichen.','Mindestens 8 Zeichen.','Arbeitet in {branch}.'),source);
      const bad=validateDraft('de',doc('Gilt 6 Minuten.','3 bis 24 Zeichen.','Mindestens 4 Zeichen.','Arbeitet dort.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:cashier.dashboard.accounts.reauth.hint: source numeric values changed',
      'de:cashier.dashboard.accounts.create.usernameHint: source numeric values changed',
      'de:cashier.dashboard.accounts.create.passwordNeeds: source numeric values changed',
      'de:cashier.dashboard.accounts.create.worksAt: invalid structured message',
    ]]);
  });

  it('checks account lifecycle names, exact role names and password length', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(changePasswordDone,CASHIER_ROLE_ALTERED,CASHIER_PASSWORD_INVALID)=>({
        cashier:{dashboard:{accounts:{actions:{changePasswordDone},errors:{CASHIER_ROLE_ALTERED,CASHIER_PASSWORD_INVALID}}}}
      });
      const source=doc('Signed out {name}.','The Cashier role changed.','Use 8 to 128 characters.');
      const good=validateDraft('de',doc('{name} wurde abgemeldet.','Die Rolle Cashier wurde geändert.','Verwenden Sie 8 bis 128 Zeichen.'),source);
      const bad=validateDraft('de',doc('Abgemeldet.','Die Rolle Kasse wurde geändert.','Verwenden Sie 8 bis 12 Zeichen.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:cashier.dashboard.accounts.actions.changePasswordDone: invalid structured message',
      'de:cashier.dashboard.accounts.errors.CASHIER_ROLE_ALTERED: fixed role name changed',
      'de:cashier.dashboard.accounts.errors.CASHIER_PASSWORD_INVALID: source numeric values changed',
    ]]);
  });

  it('preserves customer settings name limits, link lifetime and password arguments', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(invalid_name,upgradeSent,password_too_short)=>({
        loyalty:{customer:{settings:{errors:{invalid_name},upgradeSent,upgradeErrors:{password_too_short}}}}
      });
      const source=doc('Use up to 120 characters.','Open it on this device within 10 minutes.','Use at least {min} characters.');
      const good=validateDraft('de',doc('Höchstens 120 Zeichen.','Öffnen Sie den Link innerhalb von 10 Minuten auf diesem Gerät.','Mindestens {min} Zeichen.'),source);
      const bad=validateDraft('de',doc('Höchstens 12 Zeichen.','Öffnen Sie den Link innerhalb von 30 Minuten.','Mindestens acht Zeichen.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.customer.settings.errors.invalid_name: source numeric values changed',
      'de:loyalty.customer.settings.upgradeSent: source numeric values changed',
      'de:loyalty.customer.settings.upgradeErrors.password_too_short: invalid structured message',
    ]]);
  });

  it('preserves profile progress arguments, name examples and biography limit', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(completenessProgress,displayNameHint,bioHint)=>({loyalty:{customer:{profile:{
        completenessProgress,displayNameHint,bioHint
      }}}});
      const source=doc('{done} of {total} complete.',"Use only . ' - _.",'Up to 280 characters.');
      const good=validateDraft('de',doc('Von {total} sind {done} abgeschlossen.',"Nur . ' - _ zulässig.",'Höchstens 280 Zeichen.'),source);
      const bad=validateDraft('de',doc('{done} abgeschlossen.',"Nur . ' - zulässig.",'Höchstens 200 Zeichen.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.customer.profile.completenessProgress: invalid structured message',
      'de:loyalty.customer.profile.displayNameHint: display-name character examples changed',
      'de:loyalty.customer.profile.bioHint: source numeric values changed',
    ]]);
  });

  it('preserves Reward Wallet formatted numbers and separately named progress fields', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(tierNext,offerCost,progressCount)=>({loyalty:{customer:{rewardWallet:{tierNext,offerCost,progressCount}}}});
      const source=doc('{count, number} points to {name}','Costs {cost, number} points','{current} / {target} · {remaining} to go');
      const good=validateDraft('de',doc('Bis {name} fehlen {count, number} Punkte','Kostet {cost, number} Punkte','Noch {remaining}: {current} von {target}'),source);
      const bad=validateDraft('de',doc('Bis {name} fehlen {count} Punkte','Kostet {cost, date} Punkte','{current} / {target} · {target}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.customer.rewardWallet.tierNext: invalid structured message',
      'de:loyalty.customer.rewardWallet.offerCost: invalid structured message',
      'de:loyalty.customer.rewardWallet.progressCount: invalid structured message',
    ]]);
  });

  it('keeps the positive QR activity points amount intact in Urdu drafts', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(points)=>({loyalty:{customer:{qrActivity:{points}}}});
      const source=doc('+{points} points recorded');
      const good=validateDraft('ur',doc('+{points} پوائنٹس درج ہوئے'),source);
      const bad=validateDraft('ur',doc('-{points} پوائنٹس درج ہوئے'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.qrActivity.points: invalid structured message',
    ]]);
  });

  it('preserves wallet plural distinctions and the business QR image limit', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(count,imageInvalid)=>({loyalty:{customer:{wallet:{count},scanBusiness:{imageInvalid}}}});
      const source=doc('{count, plural, one {# business} other {# businesses}}','Choose an image under 10 MB.');
      const good=validateDraft('ru',doc('{count, plural, one {# компания} few {# компании} many {# компаний} other {# компании}}','Выберите изображение меньше 10 MB.'),source);
      const bad=validateDraft('ru',doc('{count, plural, one {# компания} other {# компаний}}','Выберите изображение меньше 20 МБ.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ru:loyalty.customer.wallet.count: invalid structured message',
      'ru:loyalty.customer.scanBusiness.imageInvalid: source numeric values changed',
      'ru:loyalty.customer.scanBusiness.imageInvalid: device or browser reference changed',
    ]]);
  });

  it('preserves separate stamp and points counts and permits locale-specific argument order', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(stamps,points)=>({loyalty:{customer:{businessDashboard:{programme:{stamps:{count:stamps},points:{count:points}}}}}});
      const source=doc('{stamps} of {threshold} stamps','{points} of {target} points');
      const good=validateDraft('ur',doc('{threshold} میں سے {stamps} مہریں','{target} میں سے {points} پوائنٹس'),source);
      const bad=validateDraft('ur',doc('{stamps} میں سے {stamps} مہریں','{target} پوائنٹس'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.businessDashboard.programme.stamps.count: invalid structured message',
      'ur:loyalty.customer.businessDashboard.programme.points.count: invalid structured message',
    ]]);
  });

  it('requires the milestone threshold, currency and reward arguments together', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(spend)=>({loyalty:{customer:{businessDashboard:{programme:{milestones:{step:{spend}}}}}}});
      const source=doc('At {value} {currency}: {reward}');
      const good=validateDraft('ur',doc('{value} {currency} خرچ کرنے پر: {reward}'),source);
      const bad=validateDraft('ur',doc('{value} خرچ کرنے پر: {reward}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.businessDashboard.programme.milestones.step.spend: invalid structured message',
    ]]);
  });

  it('validates streak targets and mission spend without conflating their arguments', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(day,spend)=>({loyalty:{customer:{businessDashboard:{programme:{
        streak:{progress:{day}}, missions:{objective:{spend}},
      }}}}});
      const source=doc('{streak} of {required} days in a row','{current} of {target} {currency} spent');
      const good=validateDraft('ur',doc('{required} میں سے {streak} مسلسل دن','{target} میں سے {current} {currency} خرچ'),source);
      const bad=validateDraft('ur',doc('{streak} مسلسل دن','{target} میں سے {current} خرچ'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.businessDashboard.programme.streak.progress.day: invalid structured message',
      'ur:loyalty.customer.businessDashboard.programme.missions.objective.spend: invalid structured message',
    ]]);
  });

  it('preserves multiplication and the positive sign in off-peak reward copy', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(multiplier,bonus)=>({loyalty:{customer:{businessDashboard:{programme:{offpeak:{multiplier,bonus}}}}}});
      const source=doc('{value}× points','+{points} bonus points');
      const good=validateDraft('ur',doc('{value}× پوائنٹس','+{points} بونس پوائنٹس'),source);
      const bad=validateDraft('ur',doc('{value} پوائنٹس','{points} بونس پوائنٹس'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.businessDashboard.programme.offpeak.multiplier: invalid structured message',
      'ur:loyalty.customer.businessDashboard.programme.offpeak.bonus: invalid structured message',
    ]]);
  });

  it('preserves the Community feature name and keeps points and membership status tokens', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(eyebrow,accountStatus,policyVersion)=>({loyalty:{customer:{community:{eyebrow,points:{accountStatus},membership:{policyVersion}}}}});
      const source=doc('Tentaship Community','Points account: {status}','Policy version {version}');
      const good=validateDraft('ur',doc('Tentaship Community','پوائنٹس اکاؤنٹ: {status}','پالیسی کا ورژن {version}'),source);
      const bad=validateDraft('ur',doc('Tentaship کمیونٹی','پوائنٹس اکاؤنٹ','پالیسی کا ورژن {date}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.community.eyebrow: protected feature name changed',
      'ur:loyalty.customer.community.points.accountStatus: invalid structured message',
      'ur:loyalty.customer.community.membership.policyVersion: invalid structured message',
    ]]);
  });

  it('requires the Community terms version, effective date and released award count', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(termsVersion,restored)=>({loyalty:{customer:{community:{selfService:{termsVersion,restored}}}}});
      const source=doc('Version {version} · Effective {date}','Membership restored. Eligible pending awards released: {count}.');
      const good=validateDraft('ur',doc('{date} سے نافذ · ورژن {version}','رکنیت بحال ہو گئی۔ اہل انعامات جاری ہوئے: {count}۔'),source);
      const bad=validateDraft('ur',doc('ورژن {version}','رکنیت بحال ہو گئی۔'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.community.selfService.termsVersion: invalid structured message',
      'ur:loyalty.customer.community.selfService.restored: invalid structured message',
    ]]);
  });

  it('requires locale-specific Community activity plurals and an entry count per form', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(showing)=>({loyalty:{customer:{community:{activity:{showing}}}}});
      const source=doc('{count, plural, one {# entry on this page} other {# entries on this page}}');
      const good=validateDraft('ru',doc('{count, plural, one {# запись} few {# записи} many {# записей} other {# записи}}'),source);
      const bad=validateDraft('ru',doc('{count, plural, one {# запись} few {# записи} many {записей} other {# записи}}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ru:loyalty.customer.community.activity.showing: invalid structured message',
    ]]);
  });

  it('preserves the official feed label and business name interpolation', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(official,followLabel)=>({loyalty:{customer:{community:{feed:{official,followLabel}}}}});
      const source=doc('Tentaship','Follow {name}');
      const good=validateDraft('ur',doc('Tentaship','{name} کی پیروی کریں'),source);
      const bad=validateDraft('ur',doc('Tentaship کمیونٹی','پیروی کریں'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.community.feed.official: protected feature name changed',
      'ur:loyalty.customer.community.feed.followLabel: invalid structured message',
    ]]);
  });

  it('requires the person name in follow, unfollow and block labels', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(followLabel,unfollowLabel,blockLabel)=>({loyalty:{customer:{community:{social:{people:{followLabel,unfollowLabel,blockLabel}}}}}});
      const source=doc('Follow {name}','Stop following {name}','Block {name}');
      const good=validateDraft('ur',doc('{name} کی پیروی کریں','{name} کی پیروی بند کریں','{name} کو بلاک کریں'),source);
      const bad=validateDraft('ur',doc('پیروی کریں','{name} کی پیروی بند کریں','{name} {name} کو بلاک کریں'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.community.social.people.followLabel: invalid structured message',
      'ur:loyalty.customer.community.social.people.blockLabel: invalid structured message',
    ]]);
  });

  it('preserves the permitted image formats and size limit in Community post copy', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(imageHelp)=>({loyalty:{customer:{community:{social:{compose:{imageHelp}}}}}});
      const source=doc('JPEG, PNG or WebP, up to 3 MB. It is checked and shown only after approval.');
      const good=validateDraft('ur',doc('JPEG، PNG یا WebP، زیادہ سے زیادہ 3 MB۔ تصویر منظوری کے بعد دکھائی جائے گی۔'),source);
      const bad=validateDraft('ur',doc('JPEG، PNG یا GIF، زیادہ سے زیادہ 5 MB۔ تصویر منظوری کے بعد دکھائی جائے گی۔'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    const [good, bad] = JSON.parse(out);
    expect(good).toEqual([]);
    expect(bad).toContain('ur:loyalty.customer.community.social.compose.imageHelp: source numeric values changed');
    expect(bad).toHaveLength(2);
  });

  it('preserves comment plurals and distinct sharer and author placeholders', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(comments,sharedBy,blockLabel,imageAlt)=>({loyalty:{customer:{community:{social:{post:{comments,sharedBy,blockLabel,imageAlt}}}}}});
      const source=doc('{count, plural, one {# comment} other {# comments}}','{name} shared a post by {author}','Block {name}','Picture shared by {name}');
      const plural='{count, plural, one {# комментарий} few {# комментария} many {# комментариев} other {# комментария}}';
      const good=validateDraft('ru',doc(plural,'Публикацией автора {author} делится {name}','Заблокировать {name}','Изображение от {name}'),source);
      const bad=validateDraft('ru',doc(plural.replace('few {# комментария} ',''),'{name} делится публикацией {name}','Заблокировать','Изображение'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    const [good, bad] = JSON.parse(out);
    expect(good).toEqual([]);
    expect(bad).toEqual(['comments', 'sharedBy', 'blockLabel', 'imageAlt']
      .map((key) => `ru:loyalty.customer.community.social.post.${key}: invalid structured message`));
  });

  it('renders nine distinct moderation outcomes per draft and preserves fallbacks', () => {
    for (const locale of BATCH_2_DRAFT_LOCALES) {
      const path = resolve(__dirname, '../../localization-drafts/batch-2-entry', `${locale}.json`);
      const { moderation_outcome: outcomeCopy } = JSON.parse(readFileSync(path, 'utf8')).loyalty.customer.community.social.notifications.kinds;
      const t = createTranslator({ locale, messages: { outcomeCopy }, onError: (error) => { throw error; } });
      const outcomes = ['approved', 'rejected', 'other'];
      const subjects = ['media', 'comment', 'other'];
      const variants = outcomes.flatMap((outcome) => subjects.map((subject) => t('outcomeCopy', { outcome, subject })));
      expect(new Set(variants).size).toBe(9);
      expect(variants.every((text) => text.trim() && !/[{}]/u.test(text))).toBe(true);
      expect(t('outcomeCopy', { outcome: 'unknown', subject: 'unknown' })).toBe(variants[8]);
    }
  });

  it('rejects a renamed moderation arm and omitted notification or badge names', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      import {readFileSync} from 'node:fs';
      import {resolve} from 'node:path';
      const load=(filename)=>JSON.parse(readFileSync(resolve(${JSON.stringify(resolve(__dirname, '../..'))},filename),'utf8')).loyalty.customer.community.social;
      const doc=(moderation_outcome,post_like,showLabel)=>({loyalty:{customer:{community:{social:{notifications:{kinds:{moderation_outcome,post_like}},journeys:{showLabel}}}}}});
      const data=(s)=>[s.notifications.kinds.moderation_outcome,s.notifications.kinds.post_like,s.journeys.showLabel];
      const source=doc(...data(load('localization-drafts/batch-2-entry/source.en.json')));
      const [result,like,show]=data(load('localization-drafts/batch-2-entry/ur.json'));
      const good=validateDraft('ur',doc(result,like,show),source);
      const bad=validateDraft('ur',doc(result.replace('comment {','unknown {'),like.replace('{name}',''),show.replace('{name}','')),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.community.social.notifications.kinds.moderation_outcome: invalid structured message',
      'ur:loyalty.customer.community.social.notifications.kinds.post_like: invalid structured message',
      'ur:loyalty.customer.community.social.journeys.showLabel: invalid structured message',
    ]]);
  });

  it('preserves account check-in names, points and the directional reward link', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(welcome,subtitle,viewRewards,points)=>({loyalty:{customer:{checkin:{welcome,subtitle,viewRewards},rewardCard:{points}}}});
      const source=doc('Welcome to {branchName}','{businessName} · Check in to earn loyalty points','View my rewards →','{points} pts');
      const good=validateDraft('ur',doc('{branchName} میں خوش آمدید','{businessName} · چیک اِن کریں','میرے انعامات دیکھیں ←','{points} پوائنٹس'),source);
      const bad=validateDraft('ur',doc('خوش آمدید','چیک اِن کریں','میرے انعامات دیکھیں →','پوائنٹس'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      ...['welcome', 'subtitle', 'viewRewards'].map((key) => `ur:loyalty.customer.checkin.${key}: invalid structured message`),
      'ur:loyalty.customer.rewardCard.points: invalid structured message',
    ]]);
  });

  it('requires the source restoration period and its individual deadline', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(explanation,pendingDescription)=>({loyalty:{customer:{accountDeletion:{explanation,pendingDescription}}}});
      const source=doc('Restore within 30 days. There is no automatic erasure after 30 days.','The restore window ends on {date}.');
      const good=validateDraft('ur',doc('30 دن میں بحال کریں۔ 30 دن کے بعد خودکار حذف نہیں ہوتا۔','بحالی کی مدت {date} پر ختم ہوگی۔'),source);
      const bad=validateDraft('ur',doc('31 دن میں بحال کریں۔ 30 دن کے بعد خودکار حذف نہیں ہوتا۔','بحالی کی مدت ختم ہوگی۔'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.customer.accountDeletion.explanation: source numeric values changed',
      'ur:loyalty.customer.accountDeletion.pendingDescription: invalid structured message',
    ]]);
  });

  it('protects the Growth plan name in the Business Network overview', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(planLocked)=>({b2b:{overview:{planLocked}}});
      const source=doc('Growth required');
      const good=validateDraft('ur',doc('Growth پلان درکار ہے'),source);
      const bad=validateDraft('ur',doc('Starter پلان درکار ہے'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['ur:b2b.overview.planLocked: fixed plan name changed']]);
  });

  it('preserves both access plan names and the Business Network feature name', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(title,commercialLocked,upgradeGrowth)=>({b2b:{dashboard:{title,commercialLocked,upgradeGrowth}}});
      const source=doc('Tentaship Business Network','Commercial access requires Growth or Business.','Upgrade to Growth');
      const good=validateDraft('ur',doc('Tentaship Business Network','تجارتی رسائی کے لیے Growth یا Business پلان درکار ہے۔','Growth پلان پر منتقل ہوں'),source);
      const bad=validateDraft('ur',doc('Tentaship کاروباری نیٹ ورک','تجارتی رسائی کے لیے Starter یا Business پلان درکار ہے۔','Starter پلان پر منتقل ہوں'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:b2b.dashboard.title: protected feature name changed',
      'ur:b2b.dashboard.commercialLocked: fixed plan name changed',
      'ur:b2b.dashboard.upgradeGrowth: fixed plan name changed',
    ]]);
  });

  it('keeps the exact version argument in Business Network participation terms', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(termsHeading)=>({b2b:{dashboard:{termsHeading}}});
      const source=doc('Participation terms, version {version}');
      const good=validateDraft('ur',doc('شرکت کی شرائط، ورژن {version}'),source);
      const bad=validateDraft('ur',doc('شرکت کی شرائط، ورژن {name}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['ur:b2b.dashboard.termsHeading: invalid structured message']]);
  });

  it('requires every locale plural category and the counter in each commercial unread label', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(unread)=>({b2b:{engagement:{unread}}});
      const source=doc('{count, plural, one {# unread} other {# unread}}');
      const good=validateDraft('ru',doc('{count, plural, one {# непрочитанное} few {# непрочитанных} many {# непрочитанных} other {# непрочитанного}}'),source);
      const bad=validateDraft('ru',doc('{count, plural, one {# непрочитанное} few {непрочитанных} other {# непрочитанного}}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['ru:b2b.engagement.unread: invalid structured message']]);
  });

  it('preserves the contact field argument and WhatsApp service name', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(publishField,whatsapp)=>({b2b:{engagement:{publishField,whatsapp}}});
      const source=doc('Publish {field}','WhatsApp');
      const good=validateDraft('ur',doc('{field} شائع کریں','WhatsApp'),source);
      const bad=validateDraft('ur',doc('{name} شائع کریں','واٹس ایپ'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:b2b.engagement.publishField: invalid structured message',
      'ur:b2b.engagement.whatsapp: protected feature name changed',
    ]]);
  });

  it('keeps staff account totals and visit counts plural and preserves the last-visit date', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(visits,shownOnPage,lastVisit)=>({loyalty:{staff:{accounts:{visits,shownOnPage,lastVisit}}}});
      const source=doc('{count, plural, one {# visit} other {# visits}}','{count, plural, one {# account on this page} other {# accounts on this page}}','Last visit {date}');
      const good=validateDraft('id',doc('{count, plural, other {# kunjungan}}','{count, plural, other {# akun di halaman ini}}','Kunjungan terakhir: {date}'),source);
      const bad=validateDraft('id',doc('{count, plural, other {kunjungan}}','{count, plural, one {# akun} other {# akun}}','Kunjungan terakhir: {time}'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'id:loyalty.staff.accounts.visits: invalid structured message',
      'id:loyalty.staff.accounts.shownOnPage: invalid structured message',
      'id:loyalty.staff.accounts.lastVisit: invalid structured message',
    ]]);
  });

  it('keeps the formatted business currency argument in staff earning settings', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(pointsPerCurrencyLabel)=>({loyalty:{staff:{settings:{pointsPerCurrencyLabel}}}});
      const source=doc('Points per {currency} spent');
      const good=validateDraft('ur',doc('خرچ کیے گئے ہر {currency} پر پوائنٹس'),source);
      const bad=validateDraft('ur',doc('خرچ کیے گئے ہر ڈالر پر پوائنٹس'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.staff.settings.pointsPerCurrencyLabel: invalid structured message',
    ]]);
  });

  it('preserves tier thresholds and the exact name in edit and delete copy', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(minPoints,emptyDescription,descriptionEdit,confirm)=>(
        {loyalty:{staff:{tiers:{minPoints,emptyDescription},tierForm:{descriptionEdit},deleteTier:{confirm}}}}
      );
      const source=doc('{points}+ pts','Silver at 100 pts, Gold at 500.','Update {name}.','Delete "{name}"? This cannot be undone.');
      const good=validateDraft('de',doc('{points}+ Punkte','Silber ab 100 Punkten und Gold ab 500.','Stufe „{name}“ aktualisieren.','„{name}“ löschen? Das ist endgültig.'),source);
      const bad=validateDraft('de',doc('{points} Punkte','Silber ab 110 Punkten und Gold ab 500.','Stufe aktualisieren.','Diese Stufe unwiderruflich löschen?'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.staff.tiers.minPoints: invalid structured message',
      'de:loyalty.staff.tiers.emptyDescription: source numeric values changed',
      'de:loyalty.staff.tierForm.descriptionEdit: invalid structured message',
      'de:loyalty.staff.deleteTier.confirm: invalid structured message',
    ]]);
  });

  it('preserves exactly one points price argument in staff reward copy', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(pointsCost)=>({loyalty:{staff:{rewards:{pointsCost}}}});
      const source=doc('{points} pts');
      process.stdout.write(JSON.stringify(['{points} پوائنٹس','25 پوائنٹس','{points} پوائنٹس {points}'].map(
        (copy)=>validateDraft('ur', doc(copy), source)
      )));`,
    ], { encoding: 'utf8' });
    const error = 'ur:loyalty.staff.rewards.pointsCost: invalid structured message';
    expect(JSON.parse(out)).toEqual([[], [error], [error]]);
  });

  it('retains the exact reward name in the staff edit form', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(descriptionEdit)=>({loyalty:{staff:{rewardForm:{descriptionEdit}}}});
      const source=doc('Update {name}.');
      process.stdout.write(JSON.stringify(['Perbarui hadiah “{name}”.','Perbarui hadiah.','Perbarui {reward}.'].map(
        (copy)=>validateDraft('id', doc(copy), source)
      )));`,
    ], { encoding: 'utf8' });
    const error = 'id:loyalty.staff.rewardForm.descriptionEdit: invalid structured message';
    expect(JSON.parse(out)).toEqual([[], [error], [error]]);
  });

  it('keeps campaign budget, date and unit arguments distinct and mirrors the back arrow for Urdu', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(backLink,budgetUsedOf,termValidWindow,termCooldown)=>(
        {loyalty:{staff:{campaignDashboard:{backLink,budgetUsedOf,termValidWindow,termCooldown}}}}
      );
      const source=doc('← Back to rewards','{used} of {total} used','Valid {start} – {end}','{seconds}s cooldown between redemptions');
      const good=validateDraft('ur',doc('→ انعامات پر واپس جائیں','{total} میں سے {used} خرچ ہوئے','{start} سے {end} تک مؤثر','{seconds} سیکنڈ کا انتظار'),source);
      const bad=validateDraft('ur',doc('← انعامات پر واپس جائیں','{total} میں سے {total} خرچ ہوئے','{start} سے مؤثر','{days} دن کا انتظار'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['backLink', 'budgetUsedOf', 'termValidWindow', 'termCooldown'].map(
      (key) => `ur:loyalty.staff.campaignDashboard.${key}: invalid structured message`,
    )]);
  });

  it('rejects drift in programme streak counts, off-peak hours, missions and product quantities', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(...examples)=>({loyalty:{programmes:{types:Object.fromEntries(
        examples.map((example,i)=>['LP-0'+(i+5), {example}])
      )}}});
      const source=doc('Example: visit on five consecutive days.', 'Example: extra points between 2 PM and 5 PM.', 'Example: complete 3 qualifying purchases within 7 days.', 'Example: buy five bakery products to earn a reward.');
      const good=validateDraft('id',doc('Berkunjung 5 hari berturut-turut.', 'Ekstra poin dari 14:00 hingga 17:00.', 'Selesaikan 3 pembelian dalam 7 hari.', 'Beli 5 produk toko roti.'),source);
      const bad=validateDraft('id',doc('Berkunjung 4 hari berturut-turut.', 'Ekstra poin dari 02:00 hingga 05:00.', 'Selesaikan 7 pembelian dalam 2 hari.', 'Beli 6 produk toko roti.'),source);
      process.stdout.write(JSON.stringify([good,bad]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'id:loyalty.programmes.types.LP-05.example: count example changed',
      'id:loyalty.programmes.types.LP-06.example: off-peak window changed',
      'id:loyalty.programmes.types.LP-07.example: source numeric values changed',
      'id:loyalty.programmes.types.LP-08.example: count example changed',
    ]]);
  });

  it('rejects dropped preview thresholds, repeated times and missing plural categories', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(points,lp04_spend,lp06,lp07)=>({loyalty:{programmes:{preview:{points,lines:{lp04_spend,lp06,lp07}}}}});
      const src=doc('{count, plural, one {# point} other {# points}}','Spend {n}','Between {start} and {end} on {days} days.','Mission {name}: reach {target} within {days} days.');
      const good=doc('{count, plural, one {# Punkt} other {# Punkte}}','{n} ausgeben','An {days} Tagen zwischen {start} und {end}.','Mission {name}: in {days} Tagen {target} erreichen.');
      const bad=doc('{count, plural, other {# Punkte}}','Geld ausgeben','An {days} Tagen zwischen {start} und {start}.','Mission {name}: in {days} Tagen das Ziel erreichen.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,src),validateDraft('de',bad,src)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['points', 'lines.lp04_spend', 'lines.lp06', 'lines.lp07'].map(
      (key) => `de:loyalty.programmes.preview.${key}: invalid structured message`,
    )]);
  });

  it('requires locale-specific plurals for retained programme versions', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(versions)=>({loyalty:{programmes:{history:{versions}}}});
      const source=doc('{count, plural, one {# configuration version} other {# configuration versions}} kept');
      const good=doc('{count, plural, one {# Version gespeichert} other {# Versionen gespeichert}}');
      const bad=doc('{count, plural, one {# Version gespeichert} other {Versionen gespeichert}}');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['de:loyalty.programmes.history.versions: invalid structured message']]);
  });

  it('rejects programme form drift in rates, QR, limits and currency arguments', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(pointsPerUnitHint,pointsPerCheckinHint,stampThresholdHint,minimumAmount)=>(
        {loyalty:{programmes:{form:{pointsPerUnitHint,pointsPerCheckinHint,stampThresholdHint,minimumAmount}}}}
      );
      const source=doc('Decimal, for example 1.5.','Points for each QR check-in; 0 for none.','From 2 to 50.','Minimum ({currency})');
      const good=doc('Zum Beispiel 1,5.','Punkte pro QR-Check-in, 0 ohne Punkte.','Von 2 bis 50.','Mindestbetrag ({currency})');
      const bad=doc('Zum Beispiel 15.','Punkte pro Besuch, 0 ohne Punkte.','Von 2 bis 30.','Mindestbetrag');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source), validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.programmes.form.pointsPerUnitHint: decimal rate example changed',
      'de:loyalty.programmes.form.pointsPerCheckinHint: check-in QR marker changed',
      'de:loyalty.programmes.form.stampThresholdHint: source numeric values changed',
      'de:loyalty.programmes.form.minimumAmount: invalid structured message',
    ]]);
  });

  it('preserves milestone indices, qualifying visit markers and streak limits', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(threshold,requiredPeriodsHint,graceHint,evidenceVisit)=>(
        {loyalty:{programmes:{form:{threshold,requiredPeriodsHint,graceHint,evidenceVisit}}}}
      );
      const source=doc('Milestone {n}: threshold','2 to 365.','0 means no gaps; up to 3.','A QR check-in');
      const good=doc('Meilenstein {n}: Schwelle','2 bis 365.','0 ohne Lücken, höchstens 3.','Ankunft per QR');
      const bad=doc('Schwellenwert {count}','2 bis 366.','0 ohne Lücken, höchstens 4.','Ein Besuch');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source), validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.programmes.form.threshold: invalid structured message',
      'de:loyalty.programmes.form.requiredPeriodsHint: source numeric values changed',
      'de:loyalty.programmes.form.graceHint: source numeric values changed',
      'de:loyalty.programmes.form.evidenceVisit: check-in QR marker changed',
    ]]);
  });

  it('rejects off-peak and mission drift in indices, bounds, currency and machine-readable examples', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(windowDays,bonusValueHint,currencyNote,missionKeyHint,missionDaysHint)=>(
        {loyalty:{programmes:{form:{windowDays,bonusValueHint,currencyNote,missionKeyHint,missionDaysHint}}}}
      );
      const source=doc('Days for window {n}','A multiplier from 1 to 10, or a whole number of points.','Amounts in {currency}.','Example: three-in-seven.','1 to 365.');
      const good=doc('Tage für Zeitfenster {n}','Ein Multiplikator von 1 bis 10 oder eine Ganzzahl.','Beträge in {currency}.','Beispiel: three-in-seven.','1 bis 365.');
      const bad=doc('Tage für Zeitfenster {number}','Ein Multiplikator von 1 bis 20.','Beträge in Euro.','Beispiel: drei-in-sieben.','1 bis 366.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.programmes.form.windowDays: invalid structured message',
      'de:loyalty.programmes.form.bonusValueHint: source numeric values changed',
      'de:loyalty.programmes.form.currencyNote: invalid structured message',
      'de:loyalty.programmes.form.missionKeyHint: mission name example changed',
      'de:loyalty.programmes.form.missionDaysHint: source numeric values changed',
    ]]);
  });

  it('distinguishes the canonical shard from full combined coverage', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {reportFullCoverage} from ${JSON.stringify(pathToFileURL(review).href)};
      process.stdout.write(JSON.stringify(reportFullCoverage()));`,
    ], { encoding: 'utf8' });
    const coverage = JSON.parse(out);
    expect(coverage.expected).toBe(12 * coverage.sourceKeys);
    expect(coverage.translated).toBe(12 * 3648);
    expect(coverage.remaining).toBe(coverage.expected - coverage.translated);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.programmes.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('feedback.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.cardDesigner.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.automationBuilder.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.communicationsCentre.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.rfmSegments.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.purchases.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.integrationsCentre.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.kiosk(?:Terminals|Operational)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.(?:loyaltyAnalytics|directory)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.surveys.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.customer\.(?:wallet|scanBusiness)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.customer\.(?:qrPage|qrActivity)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.rewardWallet.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.profile.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.settings.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('cashier.dashboard.invitations.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('cashier.dashboard.accounts.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('cashier.dashboard.activity.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('cashier.dashboard.sessions.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('loyalty.staff.serve.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => /^loyalty\.staff\.redeem(?:Form)?\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => /^cashier\.(redeem|branchSwitch|invite)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('cashier.login.'))).toBe(false);
    expect(coverage.gaps.some((gap: {key: string}) => gap.key.startsWith('cashier.account.'))).toBe(false);
    expect(coverage.gaps.some((gap: { structured: boolean }) => gap.structured)).toBe(true);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.businessDashboard.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.customer\.community\.(?:points|accountStatus|membership)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.community.selfService.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.customer\.community\.(?:activity|about|sections)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.community.feed.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.customer\.community\.social\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.customer\.(?:checkin|cardQr|rewardCard|shell)\./.test(gap.key))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.customer.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('b2b.overview.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('b2b.dashboard.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('b2b.conversation.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('b2b.catalogue.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('b2b.engagement.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('b2b.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key === 'loyalty.staff.title' || gap.key.startsWith('loyalty.staff.subnav.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => gap.key.startsWith('loyalty.staff.accounts.'))).toBe(false);
    expect(coverage.gaps.some((gap: { key: string }) => /^loyalty\.staff\.(?:accountDialog|settings|tiers|tierForm|deleteTier|rewards|rewardActions|rewardForm|campaignDashboard)\./.test(gap.key))).toBe(false);
    expect(coverage.allDrafted).toBe(false);
    const combined = execFileSync(process.execPath, ['--experimental-strip-types', review, '--require-complete'], { encoding: 'utf8' });
    expect(combined).toContain(`Combined full-app draft coverage: ${coverage.expected}/${coverage.expected}; 0 missing.`);
  });

  it('preserves the schedule range arguments, time zone example, and last-day marker', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(window, timeZone, monthDay)=>({loyalty:{redemptionSchedule:{window,timeZone,monthDay}}});
      const source=doc('{from} to {until} ({zone})','Time zone (for example, Asia/Kuwait)','Day of month (−1 means last day)');
      const good=doc('{from} bis {until} ({zone})','Zeitzone (zum Beispiel Asia/Kuwait)','Tag des Monats (−1 bedeutet letzter Tag)');
      const bad=doc('{from} bis {from}','Zeitzone (zum Beispiel Kuwait)','Tag des Monats (1 bedeutet letzter Tag)');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.redemptionSchedule.window: invalid structured message',
      'de:loyalty.redemptionSchedule.timeZone: device or browser reference changed',
      'de:loyalty.redemptionSchedule.monthDay: device or browser reference changed',
    ]]);
  });

  it('requires the analytics customer plural and the independently formatted total', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(cell)=>({loyalty:{loyaltyAnalytics:{cell}}});
      const source=doc('{customers, plural, one {# customer} other {# customers}} · {total}');
      const good=doc('{customers, plural, one {# Person} other {# Personen}} · {total}');
      const missing=doc('{customers, plural, one {# Person} other {# Personen}}');
      const wrong=doc('{count, plural, one {# Person} other {# Personen}} · {total}');
      process.stdout.write(JSON.stringify([good,missing,wrong].map((draft)=>validateDraft('de',draft,source))));`,
    ], { encoding: 'utf8' });
    const error = ['de:loyalty.loyaltyAnalytics.cell: invalid structured message'];
    expect(JSON.parse(out)).toEqual([[], error, error]);
  });

  it('allows the kiosk breadcrumb separator without allowing markup or different navigation labels', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(title,kiosks,pairHelp)=>({loyalty:{staff:{title,subnav:{kiosks}},kioskOperational:{pairHelp}}});
      const source=doc('Loyalty','Kiosks','Register in Loyalty > Kiosks.');
      const good=doc('Treueprogramm','Terminals','Unter Treueprogramm > Terminals registrieren.');
      const wrong=doc('Treueprogramm','Terminals','Unter Treueprogramm > Geräte registrieren.');
      const markup=doc('Treueprogramm','Terminals','Unter Treueprogramm > Terminals <em>registrieren</em>.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',wrong,source),validateDraft('de',markup,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.kioskOperational.pairHelp: kiosk pairing path differs from navigation',
    ], [
      'de:loyalty.kioskOperational.pairHelp: invalid structured message',
    ]]);
  });

  it('keeps the integration reference name and simulated-test failure argument intact', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(credentialRefPlaceholder,testFailed)=>({loyalty:{integrationsCentre:{controls:{credentialRefPlaceholder,testFailed}}}});
      const source=doc('e.g. twilio_prod_account','The synthetic test failed: {reason}.');
      const good=doc('z. B. twilio_prod_account','Die simulierte Prüfung ist fehlgeschlagen: {reason}.');
      const bad=doc('z. B. twilio_prod_account_2','Die simulierte Prüfung ist fehlgeschlagen.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.integrationsCentre.controls.credentialRefPlaceholder: credential reference example changed',
      'de:loyalty.integrationsCentre.controls.testFailed: invalid structured message',
    ]]);
  });

  it('requires purchase reversal counts, reward labels and both reason limits', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(points,revoked,reasonHint)=>({loyalty:{purchases:{result:{points},impact:{revoked},form:{reasonHint}}}});
      const source=doc('{count, plural, one {# point} other {# points}} taken back.', 'Earned reward withdrawn (not yet received): {reward}', '3 to 200 characters. It is stored with the reversal.');
      const good=doc('{count, plural, one {Abgezogen: # Punkt.} other {Abgezogen: # Punkte.}}', 'Prämie nicht ausgegeben: {reward}', '3 bis 200 Zeichen. Der Grund wird gespeichert.');
      const bad=doc('{count, plural, one {Abgezogen: # Punkt.} other {Abgezogen: Punkte.}}', 'Prämie nicht ausgegeben', '3 bis 300 Zeichen. Der Grund wird gespeichert.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.purchases.result.points: invalid structured message',
      'de:loyalty.purchases.impact.revoked: invalid structured message',
      'de:loyalty.purchases.form.reasonHint: source numeric values changed',
    ]]);
  });

  it('preserves the rule index and decimal precision in segmentation copy', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(firstPurchase,monetaryBounds)=>({loyalty:{rfmSegments:{form:{firstPurchase,monetaryBounds}}}});
      const source=doc('First purchase within days {n}', 'Spend bounds (ascending, up to 3 decimals)');
      const good=doc('Regel {n}: Tage seit dem ersten Kauf', 'Ausgabengrenzen (aufsteigend, bis zu 3 Dezimalstellen)');
      const bad=doc('Tage seit dem ersten Kauf', 'Ausgabengrenzen (aufsteigend, bis zu 2 Dezimalstellen)');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.rfmSegments.form.firstPurchase: invalid structured message',
      'de:loyalty.rfmSegments.form.monetaryBounds: source numeric values changed',
    ]]);
  });

  it('requires the SMS label and one locale-formatted count in each segment plural branch', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import { validateDraft } from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(smsSegments)=>({loyalty:{communicationsCentre:{composer:{smsSegments}}}});
      const source=doc('{n, plural, one {# SMS segment} other {# SMS segments}}');
      const good=doc('{n, plural, one {# SMS-Teil} other {# SMS-Teile}}');
      const badChannel=doc('{n, plural, one {# SMS-Teil} other {# MMS-Teile}}');
      const badArgument=doc('{count, plural, one {# SMS-Teil} other {# SMS-Teile}}');
      const badCount=doc('{n, plural, one {# SMS-Teil} other {SMS-Teile}}');
      process.stdout.write(JSON.stringify([good,badChannel,badArgument,badCount].map((draft)=>validateDraft('de',draft,source))));`,
    ], { encoding: 'utf8' });
    const error = ['de:loyalty.communicationsCentre.composer.smsSegments: invalid structured message'];
    expect(JSON.parse(out)).toEqual([[], error, error, error]);
  });

  it('preserves the SMS and WhatsApp channel names in the automation builder', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(sms,whatsapp)=>({loyalty:{automationBuilder:{channels:{sms,whatsapp}}}});
      const source=doc('SMS','WhatsApp');
      const good=doc('SMS','WhatsApp');
      const bad=doc('MMS','Whats App');
      process.stdout.write(JSON.stringify([validateDraft('ur',good,source),validateDraft('ur',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'ur:loyalty.automationBuilder.channels.sms: protected feature name changed',
      'ur:loyalty.automationBuilder.channels.whatsapp: protected feature name changed',
    ]]);
  });

  it('requires the current step count, maximum, and numbered step label arguments', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(stepCount,stepNumber)=>({loyalty:{automationBuilder:{stepCount,stepNumber}}});
      const source=doc('{count} of {max} steps','step {n}');
      const good=doc('Von {max} Schritten: {count}','Schritt {n}');
      const bad=doc('{count} von {count} Schritten','Schritt');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.automationBuilder.stepCount: invalid structured message',
      'de:loyalty.automationBuilder.stepNumber: invalid structured message',
    ]]);
  });

  it('keeps supported loyalty image formats and width then height together', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(hint,option)=>({loyalty:{cardDesigner:{assets:{hint,option}}}});
      const source=doc('Upload PNG, JPEG or WebP.','{kind} · {width}×{height}');
      const good=doc('PNG, JPEG oder WebP hochladen.','Maße {width}×{height} für {kind}');
      const bad=doc('PNG, PDF oder WebP hochladen.','Maße {height}×{width} für {kind}');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.cardDesigner.assets.hint: image format changed',
      'de:loyalty.cardDesigner.assets.option: image dimensions changed',
    ]]);
  });

  it('preserves the template name, stamp progress arguments and Tentaship attribution', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(use,previewCount,poweredBy)=>({loyalty:{cardDesigner:{starters:{use},previewCount,poweredBy}}});
      const source=doc('Use the {style} template','{stamps} of {threshold} stamps','Powered by Tentaship');
      const good=doc('Vorlage „{style}“ verwenden','Von {threshold} Stempeln: {stamps}','Bereitgestellt von Tentaship');
      const bad=doc('Vorlage verwenden','{stamps} von {stamps} Stempeln','Bereitgestellt vom Anbieter');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:loyalty.cardDesigner.starters.use: invalid structured message',
      'de:loyalty.cardDesigner.previewCount: invalid structured message',
      'de:loyalty.cardDesigner.poweredBy: missing product name',
    ]]);
  });

  it('preserves both contrast ratios and accepts reordered text and accent labels', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(contrast)=>({loyalty:{cardDesigner:{contrast}}});
      const source=doc('Readability OK. Text contrast {text}:1, accent contrast {accent}:1.');
      const good=doc('Gut lesbar. Akzentkontrast {accent}:1, Textkontrast {text}:1.');
      const bad=doc('Gut lesbar. Akzentkontrast {accent}:1, Textkontrast {text}:2.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], ['de:loyalty.cardDesigner.contrast: contrast ratio changed']]);
  });

  it('keeps the form-builder question number in both the heading and the remove action', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(questionNumber,remove)=>({feedback:{formBuilder:{questionNumber,remove}}});
      const source=doc('Question {number}','Remove question {number}');
      const good=doc('Frage {number}','Frage {number} entfernen');
      const bad=doc('Frage','Frage {number} entfernen ({number})');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:feedback.formBuilder.questionNumber: invalid structured message',
      'de:feedback.formBuilder.remove: invalid structured message',
    ]]);
  });

  it('keeps the selection count and each accessible rating and date argument exactly once', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(selectedCount,selectRowAriaLabel,multiSelectHint)=>({feedback:{staff:{selectedCount,selectRowAriaLabel,multiSelectHint}}});
      const source=doc('{count} selected','Select feedback, {rating} stars, {date}','Hold Ctrl/Cmd to select multiple');
      const good=doc('{count} ausgewählt','Rückmeldung auswählen, {date}, {rating} Sterne','Für Mehrfachauswahl Ctrl/Cmd gedrückt halten');
      const bad=doc('{count} von {count} ausgewählt','Rückmeldung auswählen, {rating} Sterne','Für Mehrfachauswahl Ctrl gedrückt halten');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:feedback.staff.selectedCount: invalid structured message',
      'de:feedback.staff.selectRowAriaLabel: invalid structured message',
      'de:feedback.staff.multiSelectHint: keyboard shortcut changed',
    ]]);
  });

  it('keeps the Community composer limits, link protocol and localized moderation reason', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(link,bodyHelp,imageHelp,rejectedBecause)=>({businessCommunity:{posts:{
        composer:{link,bodyHelp,imageHelp},rejectedBecause,
      }}});
      const source=doc('Link (https only)','Up to {max} characters.',
        'PNG, JPEG or WebP, at least 200 px, up to 3 MB.','Not approved: {reason}.');
      const good=doc('Link (nur https)','Bis zu {max} Zeichen.',
        'PNG, JPEG oder WebP, mindestens 200 px, maximal 3 MB.','Nicht genehmigt: {reason}.');
      const bad=doc('Link (nur http)','Bis zu 2000 Zeichen.',
        'PNG oder JPEG, mindestens 300 px, maximal 3 MB.','Nicht genehmigt.');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    const [good, bad] = JSON.parse(out);
    expect(good).toEqual([]);
    for (const key of ['composer.link', 'composer.bodyHelp', 'composer.imageHelp', 'rejectedBecause']) {
      expect(bad.some((error: string) => error.startsWith(`de:businessCommunity.posts.${key}:`))).toBe(true);
    }
  });

  it('preserves the Community suppression thresholds and both UTC period bounds', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const doc=(p,i,r,period)=>({businessCommunity:{participation:{suppressed:p},insights:{suppressed:i,range:r,period}}});
      const source=doc('Fewer than {min} people.','Fewer than {min} customers.','Last {days} days','{from} to {to} (UTC days)');
      const good=doc('Weniger als {min} Personen.','Weniger als {min} Kunden.','Letzte {days} Tage','{from} bis {to} (UTC-Tage)');
      const bad=doc('Weniger als 10 Personen.','Weniger als {count} Kunden.','Letzte 30 Tage','{from} bis {from} (Ortszeit)');
      process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    const [good, bad] = JSON.parse(out);
    expect(good).toEqual([]);
    for (const key of ['participation.suppressed', 'insights.suppressed', 'insights.range', 'insights.period']) {
      expect(bad.some((error: string) => error.startsWith(`de:businessCommunity.${key}: invalid structured message`))).toBe(true);
    }
  });

  it('rejects collisions across the draft shards instead of double-counting', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {readEntryReview,reportFullCoverage} from ${JSON.stringify(pathToFileURL(review).href)};
       const independent=Object.fromEntries(readEntryReview().dossiers.map(({locale})=>[locale,{'analytics.page.title':'duplicate'}]));
       try { reportFullCoverage(readEntryReview(),independent); } catch (error) { process.stdout.write(error.message); }`,
    ], { encoding: 'utf8' });
    expect(out).toContain('analytics.page.title: unknown or overlapping independent key');
  });

  it('requires the dashboard total plural, each formatted sentiment count, and both notification labels', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
       const doc=(sentimentSummary,channelAriaLabel)=>({dashboard:{overview:{sentimentSummary}},notifications:{preferences:{channelAriaLabel}}});
       const tail='{positive, number} positive, {neutral, number} neutral, {negative, number} negative.';
       const source=doc('{total, plural, one {# reply} other {# replies}}: '+tail,'{channel} notifications for {event}');
       const good=doc('{total, plural, one {# Rückmeldung} other {# Rückmeldungen}}: '+tail,'{event}: Benachrichtigungen per {channel}');
       const bad=doc('{total, plural, one {# Rückmeldung} other {# Rückmeldungen}}: '+tail.replace('{neutral, number}', '{positive, number}'),'Benachrichtigungen per {channel}');
       process.stdout.write(JSON.stringify([validateDraft('de',good,source),validateDraft('de',bad,source)]));`,
    ], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual([[], [
      'de:dashboard.overview.sentimentSummary: invalid structured message',
      'de:notifications.preferences.channelAriaLabel: invalid structured message',
    ]]);
  });

  it('rejects missing or unchanged copy, wrong script, markup, altered branding and extra keys', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const src={missing:'Search',same:'Language',brand:'New to Tentaship?',markup:'Close',plain:'Retry'};
      const draft={same:'Language',brand:'نئے ہیں؟',markup:'<img>بند',plain:'Retry please',extra:'اضافی'};
      process.stdout.write(JSON.stringify(validateDraft('ur',draft,src)));`,
    ], { encoding: 'utf8' });

    expect(JSON.parse(out)).toEqual(expect.arrayContaining([
      'ur:missing: missing or blank message',
      'ur:same: unchanged English',
      'ur:brand: missing product name',
      'ur:markup: invalid plain-text message',
      'ur:plain: expected script absent',
      'ur:extra: unexpected key outside the review scope',
    ]));
  });
});

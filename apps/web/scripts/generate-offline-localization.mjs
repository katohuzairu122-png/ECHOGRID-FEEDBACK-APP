#!/usr/bin/env node
// The offline shell is usable without a network request, even on a cache miss.
// Run with node --experimental-strip-types; add --check to verify the inlined copies.
import { readFileSync, writeFileSync } from 'node:fs';
import { LOCALE_REGISTRY, SUPPORTED_LOCALES } from '../../../packages/shared-types/src/locale-registry.ts';
import { LOCALE_COOKIE } from '../src/lib/locale-cookie.ts';

// This is copy, not a second availability setting. When a locale becomes
// publicly selectable, include qualified-review offline copy in that same
// release change and regenerate both static shells.
const offlineCopy = {
  en: ["You're offline", 'Tentaship needs a connection. Reconnect and try again.', 'Retry'],
  es: ['Sin conexión', 'Tentaship necesita conexión. Vuelve a conectarte e inténtalo de nuevo.', 'Reintentar'],
  fr: ['Vous êtes hors ligne', 'Tentaship a besoin d’une connexion. Reconnectez-vous, puis réessayez.', 'Réessayer'],
  ar: ['أنت غير متصل بالإنترنت', 'يحتاج Tentaship إلى اتصال بالإنترنت. أعد الاتصال وحاول مرة أخرى.', 'إعادة المحاولة'],
};

const copy = Object.fromEntries(SUPPORTED_LOCALES.map((locale) => {
  if (!Object.hasOwn(offlineCopy, locale)) throw new Error('Missing reviewed offline copy for public locale ' + locale);
  return [locale, [LOCALE_REGISTRY[locale].direction, ...offlineCopy[locale]]];
}));
const serialized = JSON.stringify(copy).replaceAll('<', '\\u003c');
const cookiePrefix = JSON.stringify(LOCALE_COOKIE + '=');
const script = `<script data-tentaship-offline-language>
(() => {
  const messages = ${serialized};
  let candidate;
  try {
    const preference = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(${cookiePrefix}));
    candidate = preference?.slice(${cookiePrefix}.length);
  } catch {
    // Storage may be blocked. Leave a usable English shell.
  }
  const locale = Object.prototype.hasOwnProperty.call(messages, candidate) ? candidate : 'en';
  const [direction, heading, description, retry] = messages[locale];
  document.documentElement.lang = locale;
  document.documentElement.dir = direction;
  document.title = heading + ' · Tentaship';
  for (const [name, text] of [['heading', heading], ['message', description], ['retry', retry]]) {
    const node = document.querySelector('[data-offline-' + name + ']');
    if (node) node.textContent = text;
  }
})();
</script>`;
const insertion = /<!-- BEGIN GENERATED OFFLINE LANGUAGE -->[\s\S]*?<!-- END GENERATED OFFLINE LANGUAGE -->/;
for (const path of ['offline.html', 'sw.js']) {
  const file = new URL('../public/' + path, import.meta.url);
  const prior = readFileSync(file, 'utf8');
  if (!insertion.test(prior)) throw new Error('Missing offline language region in ' + path);
  const embedded = path === 'sw.js' ? script.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${') : script;
  const next = prior.replace(insertion, () => '<!-- BEGIN GENERATED OFFLINE LANGUAGE -->\n' + embedded + '\n<!-- END GENERATED OFFLINE LANGUAGE -->');
  if (process.argv.includes('--check')) {
    if (prior !== next) throw new Error(path + ' offline language script is out of date');
  } else if (prior !== next) {
    writeFileSync(file, next);
  }
}

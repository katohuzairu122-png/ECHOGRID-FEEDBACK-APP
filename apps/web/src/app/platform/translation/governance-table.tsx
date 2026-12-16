import { useTranslations } from 'next-intl';
import type { GovernanceLanguage } from '@/lib/translation-governance-types';

/** 02F: the readiness of the drafted languages. Read-only and derived from recorded evidence by the API; a pure component so it renders identically on the server and in the browser fixture. */
export function GovernanceTable({ languages }: { languages: readonly GovernanceLanguage[] }) {
  const t = useTranslations('platform.console.translation');
  return (
    <div role="region" aria-label={t('description')} tabIndex={0} className="overflow-x-auto rounded-lg border border-neutral-300 bg-white focus-visible:outline-2 focus-visible:outline-offset-2">
      <table className="w-full min-w-[40rem] text-start text-sm">
        <thead><tr className="border-b border-neutral-300 text-neutral-700">
          <th scope="col" className="p-2 text-start font-medium">{t('colLanguage')}</th><th scope="col" className="p-2 text-start font-medium">{t('colClass')}</th>
          <th scope="col" className="p-2 text-start font-medium">{t('colRevision')}</th><th scope="col" className="p-2 text-start font-medium">{t('colCorrections')}</th>
          <th scope="col" className="p-2 text-start font-medium">{t('colReports')}</th></tr></thead>
        <tbody>{languages.map((l) => (
          <tr key={l.locale} className="border-b border-neutral-200 last:border-0">
            <th scope="row" className="p-2 text-start font-medium" dir="ltr">{l.locale}</th>
            <td className="p-2">{l.class ? t(`class.${l.class}` as 'class.AI_TRANSLATED') : '-'}</td>
            <td className="p-2" dir="ltr">{l.revision ? l.revision.slice(0, 19) : '-'}</td>
            <td className="p-2">{l.openCorrections}</td><td className="p-2">{l.openTextReports}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

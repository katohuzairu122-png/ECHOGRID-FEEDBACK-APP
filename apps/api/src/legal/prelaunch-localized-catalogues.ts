import type { InterfaceLocale } from '@echo-grid-feedback/shared-types';
import type { LocalizedLegalCatalogue } from './prelaunch-localized';
import fr from './prelaunch-localized/fr.json';
import es from './prelaunch-localized/es.json';
import ar from './prelaunch-localized/ar.json';
import hi from './prelaunch-localized/hi.json';
import ur from './prelaunch-localized/ur.json';
import fil from './prelaunch-localized/fil.json';
import bn from './prelaunch-localized/bn.json';
import sw from './prelaunch-localized/sw.json';
import lg from './prelaunch-localized/lg.json';
import tr from './prelaunch-localized/tr.json';
import de from './prelaunch-localized/de.json';
import pt from './prelaunch-localized/pt.json';
import ru from './prelaunch-localized/ru.json';
import id from './prelaunch-localized/id.json';
import zh_Hans from './prelaunch-localized/zh-Hans.json';

/** MASTER-03B: every non-English provisional catalogue (generated JSON, AI-assisted drafts). Registered once by `prelaunch-localized.ts`. */
export const LOCALIZED_CATALOGUE_SOURCES: ReadonlyArray<readonly [InterfaceLocale, LocalizedLegalCatalogue]> = [
  ['fr', fr as LocalizedLegalCatalogue],
  ['es', es as LocalizedLegalCatalogue],
  ['ar', ar as LocalizedLegalCatalogue],
  ['hi', hi as LocalizedLegalCatalogue],
  ['ur', ur as LocalizedLegalCatalogue],
  ['fil', fil as LocalizedLegalCatalogue],
  ['bn', bn as LocalizedLegalCatalogue],
  ['sw', sw as LocalizedLegalCatalogue],
  ['lg', lg as LocalizedLegalCatalogue],
  ['tr', tr as LocalizedLegalCatalogue],
  ['de', de as LocalizedLegalCatalogue],
  ['pt', pt as LocalizedLegalCatalogue],
  ['ru', ru as LocalizedLegalCatalogue],
  ['id', id as LocalizedLegalCatalogue],
  ['zh-Hans', zh_Hans as LocalizedLegalCatalogue],
];

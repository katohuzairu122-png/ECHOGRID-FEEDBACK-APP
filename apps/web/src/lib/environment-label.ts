/**
 * ENV-LABEL-01: tells staging apart from production. `APP_ENVIRONMENT` is set to "staging" ONLY in the staging Workers' [vars]
 * (wrangler.toml); production and local development leave it unset and therefore show nothing (fail-closed to "no label").
 * Presentation only: no behaviour, authorization or data path depends on it. The protected logo is never altered, only overlaid.
 */
export const STAGING_LABEL = 'STAGING';

export const isStagingEnvironment = (value: string | undefined = process.env.APP_ENVIRONMENT): boolean => value?.trim().toLowerCase() === 'staging';

/** Suffix/prefix helpers so every surface (tab title, install name, icon ribbon, banner) reads the same word. */
export const stagingTitlePrefix = (staging = isStagingEnvironment()): string => (staging ? `[${STAGING_LABEL}] ` : '');

import 'server-only';

/**
 * QUALITY-01: the web control of the "Report an issue" panel. Disabled unless exactly "true" and absent from every committed Worker config; the Owner
 * activates it together with the API control QUALITY_REPORTS_ENABLED. The panel is only a way to reach the API: every rule is enforced there.
 */
export const isQualityReportsPanelEnabled = (): boolean => process.env.QUALITY_REPORTS_ENABLED === 'true';

/** MASTER-05: the reporter's optional screenshot control. Exactly "true" AND the report control; absent from every committed Worker config until the Owner activates it with a deployed malware scanner. */
export const isQualityAttachmentsPanelEnabled = (): boolean => isQualityReportsPanelEnabled() && process.env.QUALITY_ATTACHMENTS_ENABLED === 'true';

/** Server-generated correlation; never accept caller-controlled IDs or log raw errors. */
export function createTraceId(): string { return crypto.randomUUID(); }
export function unexpectedErrorEvidence(traceId: string) {
  return { event: 'api.unexpected_error', service: 'api', traceId, status: 500 } as const;
}

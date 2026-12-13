/** GOV-ENG-05: fixed, read-only provider metadata. Not a generic proxy. */
export type InfrastructureEnv = {
  TECC_INFRA_DIAGNOSTICS_ENABLED?: string;
  TECC_CF_ACCOUNT_ID?: string;
  TECC_CF_METADATA_TOKEN?: string;
  TECC_CF_API_WORKER?: string;
  TECC_CF_WEB_WORKER?: string;
  TECC_CF_QUEUE_NAMES?: string;
};
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
type Status = 'observed' | 'unavailable' | 'not-configured';
type Metric = { status: Status; count: number | null };
const missing = (status: Status): Metric => ({ status, count: null });
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const name = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,62}$/.test(value);
const metric = (rows: unknown): Metric => Array.isArray(rows) ? { status: 'observed', count: rows.length } : missing('unavailable');
const maxBytes = 256 * 1024;

async function readMetadata(url: string, token: string, fetcher: Fetcher): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetcher(url, { method: 'GET', redirect: 'error', headers: { authorization: 'Bearer ' + token, accept: 'application/json' }, signal: controller.signal });
    if (!response.ok || !response.body) return null;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        total += next.value.byteLength;
        if (total > maxBytes) return null;
        chunks.push(next.value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return record(body) && body.success === true ? body.result : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectInfrastructure(env: InfrastructureEnv, fetcher: Fetcher = fetch) {
  const empty = (status: Status) => ({
    apiDeployments: missing(status), webDeployments: missing(status),
    apiSchedules: missing(status), webSchedules: missing(status), configuredQueuesSeen: missing(status),
    availability: 'unknown' as const, queueBacklog: 'unknown' as const,
  });
  const account = env.TECC_CF_ACCOUNT_ID;
  const token = env.TECC_CF_METADATA_TOKEN;
  const api = env.TECC_CF_API_WORKER;
  const web = env.TECC_CF_WEB_WORKER;
  const queues = env.TECC_CF_QUEUE_NAMES?.split(',') ?? [];
  if (env.TECC_INFRA_DIAGNOSTICS_ENABLED !== 'true' || !account || !/^[a-f0-9]{32}$/.test(account) || !token || !name(api) || !name(web) || api === web || !queues.length || queues.length > 10 || !queues.every(name) || new Set(queues).size !== queues.length) return empty('not-configured');
  const root = 'https://api.cloudflare.com/client/v4/accounts/' + account;
  const read = (path: string) => readMetadata(root + path, token, fetcher);
  const [ad, wd, ac, wc, q] = await Promise.all([
    read('/workers/scripts/' + api + '/deployments'), read('/workers/scripts/' + web + '/deployments'),
    read('/workers/scripts/' + api + '/schedules'), read('/workers/scripts/' + web + '/schedules'),
    read('/queues?per_page=100&page=1'),
  ]);
  const queueMetric = Array.isArray(q) && q.every((row) => record(row) && typeof row.queue_name === 'string')
    ? { status: 'observed' as const, count: new Set(q.filter((row) => queues.includes(row.queue_name)).map((row) => row.queue_name)).size }
    : missing('unavailable');
  return {
    apiDeployments: metric(record(ad) ? ad.deployments : ad),
    webDeployments: metric(record(wd) ? wd.deployments : wd),
    apiSchedules: metric(record(ac) ? ac.schedules : ac),
    webSchedules: metric(record(wc) ? wc.schedules : wc),
    configuredQueuesSeen: queueMetric,
    availability: 'unknown' as const, queueBacklog: 'unknown' as const,
  };
}

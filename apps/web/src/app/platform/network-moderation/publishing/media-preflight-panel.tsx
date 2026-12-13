'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';
import { moderationPath } from '../moderation';

type CheckResult = { kind: 'image'; width: number; height: number } | { kind: 'video'; durationMs: number };

function parseResult(value: unknown): CheckResult | null {
  if (!value || typeof value !== 'object') return null;
  const r = value as Record<string, unknown>;
  if (r.readyForPublication !== false || typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256)) return null;
  if (r.kind === 'image' && typeof r.width === 'number' && r.width > 0 && typeof r.height === 'number' && r.height > 0) {
    return { kind: 'image', width: r.width, height: r.height };
  }
  if (r.kind === 'video' && r.requiresTrustedDecode === true && typeof r.durationMs === 'number' && r.durationMs > 0 && r.durationMs <= 10000) {
    return { kind: 'video', durationMs: r.durationMs };
  }
  return null;
}

export function MediaPreflightPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);

  async function check() {
    if (!file || busy) return;
    setResult(null); setError('');
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'];
    const cap = (file.type === 'video/mp4' ? 5 : 3) * 1024 * 1024;
    if (!allowed.includes(file.type) || file.size === 0 || file.size > cap) {
      setError('Choose a supported, non-empty file within the technical size limit.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${moderationPath}/publishing/media-preflight`, {
        method: 'POST', headers: { 'Content-Type': file.type }, body: file, cache: 'no-store', signal: AbortSignal.timeout(20000),
      });
      const envelope = await response.json().catch(() => null) as { result?: unknown; error?: string } | null;
      const checked = response.ok ? parseResult(envelope?.result) : null;
      if (!checked) setError(envelope?.error ?? 'The media check could not be confirmed.');
      else setResult(checked);
    } catch {
      setError('The media check could not be confirmed.');
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="media-preflight-title" className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3">
      <h3 id="media-preflight-title" className="font-medium">Check media (not an attachment)</h3>
      <p id="media-preflight-help" className="text-sm text-neutral-600">JPEG, PNG or WebP up to 3 MiB; MP4 up to 5 MiB and ten seconds. These are technical check limits, not storage allowances. Nothing is saved, attached or published.</p>
      <label htmlFor="official-media-file" className="block text-sm font-medium">Choose media</label>
      <input id="official-media-file" type="file" accept="image/jpeg,image/png,image/webp,video/mp4" disabled={busy} aria-describedby="media-preflight-help"
        onChange={(event) => { setFile(event.target.files?.[0] ?? null); setResult(null); setError(''); }} className="block w-full text-sm" />
      {file && <p className="break-all text-sm">{file.name} · {Math.ceil(file.size / 1024)} KiB</p>}
      <Button type="button" variant="outline" onClick={check} disabled={!file || busy}>{busy ? 'Checking…' : 'Check selected file'}</Button>
      <div role="status" aria-live="polite" className="text-sm">
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {result && <p>{result.kind === 'image' ? `Image preflight passed: ${result.width} × ${result.height} pixels.` : `MP4 timing preflight passed: ${result.durationMs / 1000} seconds. Trusted decoding is still required.`} This file is not attached or ready to publish.</p>}
      </div>
    </section>
  );
}

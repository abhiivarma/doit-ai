import zlib from 'node:zlib';
import { budgetGuard } from '@/lib/server/budget';
import { validateServerBufferSignature } from '@/lib/server/files';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';

const MAX_OCR_BYTES = 8 * 1024 * 1024;

function extractMarkdownFromZip(zipBuf: Buffer): string[] {
  const texts: string[] = [];
  let offset = 0;
  // Walk local file headers (PK\x03\x04) cleanly without external zip deps
  while (offset + 30 < zipBuf.length) {
    if (
      zipBuf[offset] !== 0x50 ||
      zipBuf[offset + 1] !== 0x4b ||
      zipBuf[offset + 2] !== 0x03 ||
      zipBuf[offset + 3] !== 0x04
    ) {
      break;
    }
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.toString('utf8', offset + 30, offset + 30 + nameLen).toLowerCase();
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuf.length || compSize === 0) break;

    if (name.endsWith('.md') || name.endsWith('.txt') || name.endsWith('.json')) {
      try {
        const raw = zipBuf.subarray(dataStart, dataEnd);
        const inflated = method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? raw : null;
        if (inflated) {
          const text = inflated.toString('utf8').trim();
          if (text) texts.push(text);
        }
      } catch {
        // skip unreadable entry
      }
    }
    offset = dataEnd;
  }
  return texts;
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 12)) {
    return apiFailure('RATE_LIMITED', 'OCR rate limit reached', requestId, 429, true);
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiFailure('INVALID_INPUT', 'Expected multipart/form-data', requestId, 400);
  }

  const file = formData.get('file');
  const confirmedCloudOcr = formData.get('confirmCloudOcr') === 'true';

  if (!(file instanceof Blob)) {
    return apiFailure('INVALID_INPUT', 'Missing uploaded document or image', requestId, 400);
  }
  if (file.size === 0 || file.size > MAX_OCR_BYTES) {
    return apiFailure('INVALID_INPUT', 'File must be <= 8 MB', requestId, 400);
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const sig = validateServerBufferSignature(buf, file.type || 'application/octet-stream');
  if (!sig.valid || sig.kind === 'audio') {
    return apiFailure('INVALID_INPUT', sig.reason ?? 'Only PDF, JPEG, PNG, or WEBP files are supported.', requestId, 400);
  }

  if (!confirmedCloudOcr) {
    return apiFailure(
      'INVALID_INPUT',
      'Cloud OCR requires explicit learner confirmation before processing.',
      requestId,
      400
    );
  }

  const snap = budgetGuard.getSnapshot();
  if (process.env.ENABLE_CLOUD_OCR !== 'true' || !snap.aiEnabled || !snap.hasKey) {
    return apiFailure(
      'NO_CREDITS',
      'Cloud OCR (Sarvam Document AI) is disabled under ₹0 local mode. Please use digital PDF extraction or manual/pasted text.',
      requestId,
      503,
      false
    );
  }

  const est = budgetGuard.estimateUpperBoundInr('doc_ai', { pages: 1 });
  const reservation = budgetGuard.tryReserve(requestId, est);
  if (!reservation.allowed) {
    return apiFailure('NO_CREDITS', 'Free credit limit reached for Cloud OCR.', requestId, 402, false);
  }

  try {
    const ext = sig.kind === 'jpeg' ? 'jpg' : sig.kind;
    const filename = (file as File).name || `upload.${ext}`;
    const form = new FormData();
    form.append('file', new Blob([buf], { type: file.type || `image/${ext}` }), filename);
    form.append('language', 'en-IN');
    form.append('output_format', 'md');

    const startRes = await fetch('https://api.sarvam.ai/doc-ai/v1/job/parse', {
      method: 'POST',
      headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });

    if (!startRes.ok) {
      budgetGuard.release(requestId);
      return apiFailure('UPSTREAM_ERROR', 'Sarvam Document AI job submission failed.', requestId, 502, true);
    }

    const startJson = (await startRes.json()) as { job_id?: string };
    const jobId = startJson.job_id;
    if (!jobId) {
      budgetGuard.release(requestId);
      return apiFailure('UPSTREAM_ERROR', 'Missing Document AI job handle.', requestId, 502, true);
    }

    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((r) => setTimeout(r, 1100));
      const statusRes = await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`, {
        headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
        signal: AbortSignal.timeout(8_000),
      });
      if (!statusRes.ok) continue;
      const statusJson = (await statusRes.json()) as { status?: string };
      if (statusJson.status === 'completed' || statusJson.status === 'partially_completed') {
        const pages: Array<{ page: number; text: string; uncertain: boolean }> = [];

        const resultRes = await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/results`, {
          headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
          signal: AbortSignal.timeout(8_000),
        });
        if (resultRes.ok) {
          const rj = (await resultRes.json()) as {
            pages?: Array<{ page?: number; text?: string; markdown?: string }>;
            markdown?: string;
            text?: string;
          };
          if (Array.isArray(rj.pages)) {
            rj.pages.forEach((p, idx) => {
              const t = (p.markdown ?? p.text ?? '').trim();
              if (t) pages.push({ page: p.page ?? idx + 1, text: t, uncertain: t.length < 15 });
            });
          } else if (rj.markdown || rj.text) {
            const t = (rj.markdown ?? rj.text ?? '').trim();
            if (t) pages.push({ page: 1, text: t, uncertain: t.length < 15 });
          }
        }

        if (pages.length === 0) {
          const dlRes = await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/download-url`, {
            headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
            signal: AbortSignal.timeout(8_000),
          });
          if (dlRes.ok) {
            const dlJson = (await dlRes.json()) as { download_url?: string; url?: string };
            const dlUrl = dlJson.download_url || dlJson.url;
            if (dlUrl) {
              const binRes = await fetch(dlUrl, { signal: AbortSignal.timeout(10_000) });
              if (binRes.ok) {
                const binBuf = Buffer.from(await binRes.arrayBuffer());
                const mdTexts = extractMarkdownFromZip(binBuf);
                mdTexts.forEach((t, idx) => {
                  pages.push({ page: idx + 1, text: t, uncertain: t.length < 15 });
                });
              }
            }
          }
        }

        if (pages.length > 0) {
          budgetGuard.reconcile(requestId, est);
          return apiSuccess({ mode: 'live_sarvam' as const, pages }, requestId);
        }
        break;
      }
      if (statusJson.status === 'failed' || statusJson.status === 'rejected') break;
    }

    budgetGuard.release(requestId);
    return apiFailure(
      'UPSTREAM_TIMEOUT',
      'Document AI could not read text from this image cleanly. Try cropping closer or typing key points below.',
      requestId,
      502,
      true
    );
  } catch {
    budgetGuard.release(requestId);
    return apiFailure('UPSTREAM_ERROR', 'Cloud OCR failed. Use manual paste or digital PDF instead.', requestId, 502, true);
  }
}

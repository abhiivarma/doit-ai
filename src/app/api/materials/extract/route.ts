import { budgetGuard } from '@/lib/server/budget';
import { extractSarvamPagesFromZip, type ParsedDocAiPage } from '@/lib/server/docAiZip';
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

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 40)) {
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
  const rawLang = String(formData.get('language') ?? 'en-IN');
  const targetLanguage = rawLang === 'te-IN' ? 'te-IN' : 'en-IN';

  if (!(file instanceof Blob)) {
    return apiFailure('INVALID_INPUT', 'Missing uploaded document or image', requestId, 400);
  }
  if (file.size === 0 || file.size > MAX_OCR_BYTES) {
    return apiFailure('INVALID_INPUT', 'File must be <= 8 MB', requestId, 400);
  }

  const filename = (file as File).name || 'upload.pdf';
  const buf = Buffer.from(await file.arrayBuffer());
  const sig = validateServerBufferSignature(buf, file.type || 'application/octet-stream', filename);
  if (!sig.valid || sig.kind === 'audio') {
    return apiFailure(
      'INVALID_INPUT',
      sig.reason ?? 'Supported Sarvam Document Reader formats: PDF, DOCX, ZIP, JPEG, PNG, WEBP, or TIFF.',
      requestId,
      400
    );
  }

  if (!confirmedCloudOcr) {
    return apiFailure(
      'INVALID_INPUT',
      'Sarvam Document Reader requires explicit confirmation before processing.',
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
    const mimeByKind: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      tiff: 'image/tiff',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      zip: 'application/zip',
    };
    const ext = sig.kind === 'jpeg' ? 'jpg' : sig.kind;
    const uploadName = filename.includes('.') ? filename : `upload.${ext}`;
    const form = new FormData();
    form.append('file', new Blob([buf], { type: file.type || mimeByKind[sig.kind] || 'application/octet-stream' }), uploadName);
    form.append('language', targetLanguage);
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

    for (let attempt = 0; attempt < 35; attempt += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      const statusRes = await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`, {
        headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
        signal: AbortSignal.timeout(8_000),
      });
      if (!statusRes.ok) continue;
      const statusJson = (await statusRes.json()) as {
        status?: string;
        job_state?: string;
        usage?: { pages_processed?: number };
      };
      const jobState = (statusJson.status ?? statusJson.job_state ?? '').toLowerCase();

      if (jobState === 'completed' || jobState === 'partially_completed') {
        let pages: ParsedDocAiPage[] = [];

        const dlRes = await fetch(`https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/download-url`, {
          headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
          signal: AbortSignal.timeout(8_000),
        });
        if (dlRes.ok) {
          const dlJson = (await dlRes.json()) as { download_url?: string; url?: string };
          const dlUrl = dlJson.download_url || dlJson.url;
          if (dlUrl) {
            const binRes = await fetch(dlUrl, { signal: AbortSignal.timeout(12_000) });
            if (binRes.ok) {
              const binBuf = Buffer.from(await binRes.arrayBuffer());
              pages = extractSarvamPagesFromZip(binBuf);
            }
          }
        }

        if (pages.length === 0) {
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
        }

        if (pages.length > 0) {
          const actualPages = Math.max(1, statusJson.usage?.pages_processed ?? pages.length);
          budgetGuard.reconcile(
            requestId,
            budgetGuard.estimateUpperBoundInr('doc_ai', { pages: actualPages })
          );
          return apiSuccess({ mode: 'live_sarvam' as const, pages }, requestId);
        }
        break;
      }
      if (jobState === 'failed' || jobState === 'rejected') break;
    }

    budgetGuard.release(requestId);
    return apiFailure(
      'UPSTREAM_TIMEOUT',
      'Sarvam Document Reader could not extract text cleanly from this file. Try cropping closer or pasting key points.',
      requestId,
      502,
      true
    );
  } catch {
    budgetGuard.release(requestId);
    return apiFailure('UPSTREAM_ERROR', 'Sarvam Document Reader failed. Use manual paste or local PDF instead.', requestId, 502, true);
  }
}

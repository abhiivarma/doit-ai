import { budgetGuard } from '@/lib/server/budget';
import { toSarvamTtsLanguage } from '@/lib/i18n/languages';
import { extractSarvamPagesFromZip, type ParsedDocAiPage } from '@/lib/server/docAiZip';
import { validateServerBufferSignature } from '@/lib/server/files';
import { fetchSarvamWithRetry } from '@/lib/server/sarvam';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';

const MAX_OCR_BYTES = 8 * 1024 * 1024;
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_OCR_BYTES + 512 * 1024;
const POLL_DEADLINE_MS = 38_000;

interface DocAiResultBlock {
  reading_order?: number;
  text?: string;
  markdown?: string;
  content?: string;
  html?: string;
}

interface DocAiResultPage {
  page?: number;
  page_num?: number;
  text?: string;
  markdown?: string;
  blocks?: DocAiResultBlock[];
}

function stripSimpleHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/**
 * Wraps fetchSarvamWithRetry with outer retry resilience for transient socket resets,
 * connect timeouts (UND_ERR_CONNECT_TIMEOUT), HTTP 429/500/502/503/504, and request abort signals.
 */
async function callDocAiWithResilience(
  url: string,
  init: RequestInit | (() => RequestInit),
  opts: {
    outerAttempts?: number;
    innerAttempts?: number;
    perAttemptTimeoutMs: number;
    clientSignal?: AbortSignal;
  }
): Promise<Response> {
  const outerAttempts = opts.outerAttempts ?? 2;
  let lastError: unknown;

  for (let outer = 0; outer < outerAttempts; outer += 1) {
    if (opts.clientSignal?.aborted) {
      throw new Error('CLIENT_ABORTED');
    }

    try {
      const res = await fetchSarvamWithRetry(
        url,
        init,
        opts.innerAttempts ?? 2,
        opts.perAttemptTimeoutMs
      );
      if (!isRetryableHttpStatus(res.status) || outer === outerAttempts - 1) {
        return res;
      }
    } catch (err) {
      lastError = err;
      if (opts.clientSignal?.aborted || outer === outerAttempts - 1) {
        throw err;
      }
    }

    const backoffMs = 350 * (outer + 1) + Math.floor(Math.random() * 150);
    await new Promise((r) => setTimeout(r, backoffMs));
  }

  throw lastError instanceof Error ? lastError : new Error('SARVAM_DOC_AI_NETWORK_ERROR');
}

function parseDocAiResultsJson(rj: {
  pages?: DocAiResultPage[];
  markdown?: string;
  text?: string;
}): ParsedDocAiPage[] {
  const pages: ParsedDocAiPage[] = [];

  if (Array.isArray(rj.pages)) {
    rj.pages.forEach((p, idx) => {
      const pageNum =
        typeof p.page_num === 'number'
          ? p.page_num
          : typeof p.page === 'number'
            ? p.page
            : idx + 1;

      let text = (p.markdown ?? p.text ?? '').trim();
      if (!text && Array.isArray(p.blocks) && p.blocks.length > 0) {
        const sortedBlocks = [...p.blocks].sort(
          (a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0)
        );
        text = sortedBlocks
          .map((b) => {
            const direct = b.markdown ?? b.text ?? b.content;
            if (typeof direct === 'string' && direct.trim()) return direct.trim();
            if (typeof b.html === 'string' && b.html.trim()) return stripSimpleHtml(b.html);
            return '';
          })
          .filter(Boolean)
          .join('\n')
          .trim();
      }

      if (text) {
        pages.push({ page: pageNum, text, uncertain: text.length < 15 });
      }
    });
  }

  if (pages.length === 0 && (rj.markdown || rj.text)) {
    const t = (rj.markdown ?? rj.text ?? '').trim();
    if (t) {
      pages.push({ page: 1, text: t, uncertain: t.length < 15 });
    }
  }

  return pages.sort((a, b) => a.page - b.page);
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 40)) {
    return apiFailure('RATE_LIMITED', 'OCR rate limit reached', requestId, 429, true);
  }

  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_ENVELOPE_BYTES) {
      return apiFailure('INVALID_INPUT', 'File must be <= 8 MB', requestId, 400);
    }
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
  const targetLanguage = toSarvamTtsLanguage(rawLang);

  if (!(file instanceof Blob)) {
    return apiFailure('INVALID_INPUT', 'Missing uploaded document or image', requestId, 400);
  }
  if (file.size === 0 || file.size > MAX_OCR_BYTES) {
    return apiFailure('INVALID_INPUT', 'File must be <= 8 MB', requestId, 400);
  }

  const rawFilename = (file as File).name || 'upload.pdf';
  const buf = Buffer.from(await file.arrayBuffer());
  const sig = validateServerBufferSignature(buf, file.type || 'application/octet-stream', rawFilename);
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

  const apiKey = process.env.SARVAM_API_KEY!;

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
    const baseName = rawFilename.replace(/\.[^.]+$/, '') || 'upload';
    const hasExpectedExt =
      (sig.kind === 'jpeg' && /\.(jpe?g)$/i.test(rawFilename)) ||
      (sig.kind === 'tiff' && /\.(tiff?)$/i.test(rawFilename)) ||
      rawFilename.toLowerCase().endsWith(`.${ext}`);
    const uploadName = hasExpectedExt ? rawFilename : `${baseName}.${ext}`;
    const canonicalMime = mimeByKind[sig.kind] || file.type || 'application/octet-stream';
    const payloadBytes = new Uint8Array(buf);

    const startRes = await callDocAiWithResilience(
      'https://api.sarvam.ai/doc-ai/v1/job/parse',
      () => {
        const parseForm = new FormData();
        parseForm.append('file', new Blob([payloadBytes], { type: canonicalMime }), uploadName);
        parseForm.append('language', targetLanguage);
        parseForm.append('output_format', 'md');
        return {
          method: 'POST',
          headers: { 'api-subscription-key': apiKey },
          body: parseForm,
        };
      },
      {
        outerAttempts: 3,
        innerAttempts: 2,
        perAttemptTimeoutMs: 15_000,
        clientSignal: req.signal,
      }
    );

    if (!startRes.ok) {
      budgetGuard.release(requestId);
      return apiFailure(
        startRes.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
        `Sarvam Document AI job submission failed (HTTP ${startRes.status}).`,
        requestId,
        startRes.status === 429 ? 429 : 502,
        isRetryableHttpStatus(startRes.status)
      );
    }

    let startJson: { job_id?: string } = {};
    try {
      startJson = (await startRes.json()) as { job_id?: string };
    } catch {
      budgetGuard.release(requestId);
      return apiFailure('UPSTREAM_ERROR', 'Invalid Document AI job response.', requestId, 502, true);
    }

    const jobId = startJson.job_id;
    if (!jobId) {
      budgetGuard.release(requestId);
      return apiFailure('UPSTREAM_ERROR', 'Missing Document AI job handle.', requestId, 502, true);
    }

    const pollDeadline = Date.now() + POLL_DEADLINE_MS;
    let terminalFailureState: string | null = null;

    for (let attempt = 0; Date.now() < pollDeadline; attempt += 1) {
      if (req.signal?.aborted) {
        budgetGuard.release(requestId);
        return apiFailure('UPSTREAM_TIMEOUT', 'Upload request was cancelled.', requestId, 408, true);
      }

      const sleepMs = attempt === 0 ? 450 : attempt < 4 ? 700 : 1100;
      await new Promise((r) => setTimeout(r, sleepMs));

      let statusJson: {
        status?: string;
        job_state?: string;
        usage?: { pages_processed?: number };
      } | null = null;

      try {
        const statusRes = await fetchSarvamWithRetry(
          `https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`,
          {
            headers: { 'api-subscription-key': apiKey },
          },
          2,
          10_000
        );
        if (!statusRes.ok) continue;
        statusJson = (await statusRes.json()) as {
          status?: string;
          job_state?: string;
          usage?: { pages_processed?: number };
        };
      } catch {
        // Never abort the polling loop on a single transient network/timeout blip
        continue;
      }

      const jobState = (statusJson.status ?? statusJson.job_state ?? '').toLowerCase();

      if (jobState === 'completed' || jobState === 'partially_completed') {
        let pages: ParsedDocAiPage[] = [];

        try {
          const dlRes = await callDocAiWithResilience(
            `https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/download-url`,
            {
              headers: { 'api-subscription-key': apiKey },
            },
            {
              outerAttempts: 2,
              innerAttempts: 2,
              perAttemptTimeoutMs: 10_000,
              clientSignal: req.signal,
            }
          );
          if (dlRes.ok) {
            const dlJson = (await dlRes.json()) as {
              download_url?: string;
              url?: string;
              headers?: Record<string, string>;
            };
            const dlUrl = dlJson.download_url || dlJson.url;
            if (dlUrl) {
              let isSafeHttps = false;
              try {
                isSafeHttps = new URL(dlUrl).protocol === 'https:';
              } catch {
                isSafeHttps = false;
              }
              if (isSafeHttps) {
                const extraHeaders =
                  dlJson.headers && typeof dlJson.headers === 'object' ? dlJson.headers : undefined;
                const binRes = await callDocAiWithResilience(
                  dlUrl,
                  () => (extraHeaders ? { headers: extraHeaders } : {}),
                  {
                    outerAttempts: 2,
                    innerAttempts: 2,
                    perAttemptTimeoutMs: 16_000,
                    clientSignal: req.signal,
                  }
                );
                if (binRes.ok) {
                  const binBuf = Buffer.from(await binRes.arrayBuffer());
                  pages = extractSarvamPagesFromZip(binBuf);
                }
              }
            }
          }
        } catch {
          // Fall through cleanly to /results endpoint
        }

        if (pages.length === 0) {
          try {
            const resultRes = await callDocAiWithResilience(
              `https://api.sarvam.ai/doc-ai/v1/job/${encodeURIComponent(jobId)}/results`,
              {
                headers: { 'api-subscription-key': apiKey },
              },
              {
                outerAttempts: 2,
                innerAttempts: 2,
                perAttemptTimeoutMs: 12_000,
                clientSignal: req.signal,
              }
            );
            if (resultRes.ok) {
              const rj = (await resultRes.json()) as {
                pages?: DocAiResultPage[];
                markdown?: string;
                text?: string;
              };
              pages = parseDocAiResultsJson(rj);
            }
          } catch {
            // Handled below cleanly
          }
        }

        if (pages.length > 0) {
          const actualPages = Math.max(1, Number(statusJson.usage?.pages_processed) || pages.length);
          budgetGuard.reconcile(
            requestId,
            budgetGuard.estimateUpperBoundInr('doc_ai', { pages: actualPages })
          );
          return apiSuccess({ mode: 'live_sarvam' as const, pages }, requestId);
        }

        budgetGuard.release(requestId);
        return apiFailure(
          'UPSTREAM_ERROR',
          'Sarvam Document Reader completed but found no readable text in this file. Try cropping closer or pasting key points.',
          requestId,
          422,
          false
        );
      }

      if (jobState === 'failed' || jobState === 'rejected') {
        terminalFailureState = jobState;
        break;
      }
    }

    budgetGuard.release(requestId);
    return apiFailure(
      terminalFailureState ? 'UPSTREAM_ERROR' : 'UPSTREAM_TIMEOUT',
      terminalFailureState
        ? 'Sarvam Document Reader could not extract text cleanly from this file. Try cropping closer or pasting key points.'
        : 'Sarvam Document Reader timed out while reading this file. Please retry or paste key points below.',
      requestId,
      502,
      true
    );
  } catch (err) {
    budgetGuard.release(requestId);
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' ||
        err.message.includes('TIMEOUT') ||
        err.message.includes('ABORTED'));
    return apiFailure(
      isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR',
      isTimeout
        ? 'Sarvam Document Reader connection timed out. Retry upload or paste key points below.'
        : 'Sarvam Document Reader failed. Use manual paste or local PDF instead.',
      requestId,
      502,
      true
    );
  }
}

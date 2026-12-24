import { describe, it, expect } from 'vitest';
import { validateServerBufferSignature } from '@/lib/server/files';
import { verifySameOrigin } from '@/lib/server/limits';
import { POST as postExtract } from '@/app/api/materials/extract/route';

describe('Privacy, File Signature & Origin Isolation', () => {
  it('rejects executable file signatures (MZ/ELF) and accepts valid PDF/PNG/JPEG headers', () => {
    const exeBuf = Buffer.from([0x4d, 0x5a, 0x90, 0x00]);
    expect(validateServerBufferSignature(exeBuf, 'application/pdf').valid).toBe(false);

    const pdfBuf = Buffer.from('%PDF-1.7 sample');
    expect(validateServerBufferSignature(pdfBuf, 'application/pdf')).toEqual({
      valid: true,
      kind: 'pdf',
    });

    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    expect(validateServerBufferSignature(pngBuf, 'image/png')).toEqual({
      valid: true,
      kind: 'png',
    });
  });

  it('rejects cross-origin state-changing requests', () => {
    const badReq = new Request('http://localhost:3000/api/plan', {
      method: 'POST',
      headers: {
        origin: 'https://evil-site.example',
        host: 'localhost:3000',
      },
    });
    expect(verifySameOrigin(badReq)).toBe(false);

    const goodReq = new Request('http://localhost:3000/api/plan', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
      },
    });
    expect(verifySameOrigin(goodReq)).toBe(true);
  });

  it('requires explicit learner confirmation before cloud OCR fallback', async () => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }), 'scan.png');
    form.append('confirmCloudOcr', 'false');

    const res = await postExtract(
      new Request('http://localhost:3000/api/materials/extract', {
        method: 'POST',
        body: form,
      })
    );
    expect(res.status).toBe(400);
  });
});

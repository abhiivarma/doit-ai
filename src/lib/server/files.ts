import 'server-only';

export function validateServerBufferSignature(
  buf: Buffer,
  declaredMime: string
): { valid: boolean; kind: 'pdf' | 'png' | 'jpeg' | 'webp' | 'audio' | 'invalid'; reason?: string } {
  if (buf.length === 0) {
    return { valid: false, kind: 'invalid', reason: 'Empty file buffer' };
  }
  // Reject Windows PE / Linux ELF executables
  if ((buf[0] === 0x4d && buf[1] === 0x5a) || (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46)) {
    return { valid: false, kind: 'invalid', reason: 'Executable binaries are disallowed' };
  }
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return { valid: true, kind: 'pdf' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { valid: true, kind: 'png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, kind: 'jpeg' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return { valid: true, kind: 'webp' };
  }
  if (declaredMime.startsWith('audio/') || declaredMime === 'video/webm') {
    return { valid: true, kind: 'audio' };
  }
  return { valid: false, kind: 'invalid', reason: 'Unrecognized file signature' };
}

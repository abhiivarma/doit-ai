import 'server-only';

export type SupportedUploadKind = 'pdf' | 'png' | 'jpeg' | 'webp' | 'tiff' | 'docx' | 'zip' | 'audio' | 'invalid';

function hasMachOOrScriptPrefix(buf: Buffer): boolean {
  if (buf.length >= 4) {
    const w0 = buf.readUInt32BE(0);
    if (
      w0 === 0xfeedface ||
      w0 === 0xfeedfacf ||
      w0 === 0xcefaedfe ||
      w0 === 0xcffaedfe ||
      w0 === 0xcafebabe
    ) {
      return true;
    }
  }
  const head = buf.subarray(0, Math.min(buf.length, 32)).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('#!') || head.startsWith('<html') || head.startsWith('<!doctype') || head.startsWith('<script') || head.startsWith('<?php');
}

function isValidAudioSignature(buf: Buffer): boolean {
  if (buf.length < 2) return false;
  // WAV: RIFF....WAVE
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x41 && buf[10] === 0x56 && buf[11] === 0x45
  ) {
    return true;
  }
  // WebM / Matroska EBML
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return true;
  }
  // OGG / Opus
  if (buf.length >= 4 && buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) {
    return true;
  }
  // FLAC
  if (buf.length >= 4 && buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61 && buf[3] === 0x43) {
    return true;
  }
  // MP3 (ID3 tag or MPEG audio frame sync)
  if (
    (buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) ||
    (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
  ) {
    return true;
  }
  // MP4 / M4A (....ftyp) or AAC ADTS (FF F1 / FF F9)
  if (
    (buf.length >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) ||
    (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0)
  ) {
    return true;
  }
  return false;
}

export function validateServerBufferSignature(
  buf: Buffer,
  declaredMime: string,
  filename = ''
): { valid: boolean; kind: SupportedUploadKind; reason?: string } {
  if (buf.length === 0) {
    return { valid: false, kind: 'invalid', reason: 'Empty file buffer' };
  }
  // Reject Windows PE / Linux ELF / macOS Mach-O executables and HTML/script payloads
  if (
    (buf[0] === 0x4d && buf[1] === 0x5a) ||
    (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) ||
    hasMachOOrScriptPrefix(buf)
  ) {
    return { valid: false, kind: 'invalid', reason: 'Executable or script payloads are disallowed' };
  }
  if (buf.length >= 5 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d) {
    return { valid: true, kind: 'pdf' };
  }
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    if (buf.length >= 8 && (buf[4] !== 0x0d || buf[5] !== 0x0a || buf[6] !== 0x1a || buf[7] !== 0x0a)) {
      return { valid: false, kind: 'invalid', reason: 'Corrupted PNG signature' };
    }
    return { valid: true, kind: 'png' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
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
  // TIFF: II*\0 or MM\0*
  if (
    buf.length >= 4 &&
    ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))
  ) {
    return { valid: true, kind: 'tiff' };
  }
  // ZIP container (PK\x03\x04): distinguish .docx Word documents vs image archive .zip
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const lowerName = filename.toLowerCase();
    const isDocx =
      lowerName.endsWith('.docx') ||
      declaredMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    return { valid: true, kind: isDocx ? 'docx' : 'zip' };
  }
  if (declaredMime.startsWith('audio/') || declaredMime === 'video/webm') {
    if (isValidAudioSignature(buf)) {
      return { valid: true, kind: 'audio' };
    }
    return { valid: false, kind: 'invalid', reason: 'Unrecognized audio container signature' };
  }
  return { valid: false, kind: 'invalid', reason: 'Unrecognized file signature' };
}

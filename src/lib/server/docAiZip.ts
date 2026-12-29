import 'server-only';
import zlib from 'node:zlib';

export interface ParsedDocAiPage {
  page: number;
  text: string;
  uncertain: boolean;
}

const MAX_ENTRY_UNCOMPRESSED_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 8 * 1024 * 1024;

function stripBasicHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function inflateZipSlice(raw: Buffer, method: number): Buffer | null {
  if (method === 0) {
    return raw.length <= MAX_ENTRY_UNCOMPRESSED_BYTES ? raw : null;
  }
  if (method === 8) {
    return zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_UNCOMPRESSED_BYTES });
  }
  return null;
}

function isReadableDocEntry(name: string): boolean {
  return (
    name.endsWith('.md') ||
    name.endsWith('.txt') ||
    name.endsWith('.json') ||
    name.endsWith('.html') ||
    name.endsWith('.htm')
  );
}

function readZipEntries(zipBuf: Buffer): Array<{ name: string; content: string }> {
  const entries: Array<{ name: string; content: string }> = [];
  if (zipBuf.length < 22) return entries;

  const eocdOffset = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let totalInflatedBytes = 0;

  if (eocdOffset >= 0 && eocdOffset + 22 <= zipBuf.length) {
    const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
    const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
    const cdEnd = cdOffset < zipBuf.length ? Math.min(zipBuf.length, cdOffset + cdSize) : 0;
    let pos = cdOffset;

    while (pos >= 0 && pos + 46 <= cdEnd) {
      if (zipBuf.readUInt32LE(pos) !== 0x02014b50) break;
      const method = zipBuf.readUInt16LE(pos + 10);
      const compSize = zipBuf.readUInt32LE(pos + 20);
      const uncompSize = zipBuf.readUInt32LE(pos + 24);
      const nameLen = zipBuf.readUInt16LE(pos + 28);
      const extraLen = zipBuf.readUInt16LE(pos + 30);
      const commLen = zipBuf.readUInt16LE(pos + 32);
      const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);

      if (pos + 46 + nameLen > zipBuf.length) break;
      const name = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen).toLowerCase();

      if (
        compSize > 0 &&
        compSize <= MAX_ENTRY_UNCOMPRESSED_BYTES &&
        uncompSize <= MAX_ENTRY_UNCOMPRESSED_BYTES &&
        localHeaderOffset + 30 <= zipBuf.length &&
        zipBuf.readUInt32LE(localHeaderOffset) === 0x04034b50
      ) {
        const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
        const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const dataEnd = dataStart + compSize;
        if (dataStart >= 0 && dataEnd <= zipBuf.length && isReadableDocEntry(name)) {
          try {
            const raw = zipBuf.subarray(dataStart, dataEnd);
            const inflated = inflateZipSlice(raw, method);
            if (inflated) {
              totalInflatedBytes += inflated.length;
              if (totalInflatedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) break;
              const content = inflated.toString('utf8').trim();
              if (content) entries.push({ name, content });
            }
          } catch {
            // skip corrupt or oversized compressed entry
          }
        }
      }

      pos += 46 + nameLen + extraLen + commLen;
    }
    return entries;
  }

  // Fallback local-header walk when Central Directory EOCD is absent
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    if (zipBuf.readUInt32LE(offset) !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const uncompSize = zipBuf.readUInt32LE(offset + 22);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    if (offset + 30 + nameLen > zipBuf.length) break;

    const name = zipBuf.toString('utf8', offset + 30, offset + 30 + nameLen).toLowerCase();
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuf.length || compSize === 0) break;

    if (
      compSize <= MAX_ENTRY_UNCOMPRESSED_BYTES &&
      uncompSize <= MAX_ENTRY_UNCOMPRESSED_BYTES &&
      isReadableDocEntry(name)
    ) {
      try {
        const raw = zipBuf.subarray(dataStart, dataEnd);
        const inflated = inflateZipSlice(raw, method);
        if (inflated) {
          totalInflatedBytes += inflated.length;
          if (totalInflatedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) break;
          const content = inflated.toString('utf8').trim();
          if (content) entries.push({ name, content });
        }
      } catch {
        // skip corrupt or oversized compressed entry
      }
    }
    offset = dataEnd;
  }

  return entries;
}

/**
 * Extracts ordered pages from a Sarvam Document AI ZIP archive, supporting streaming
 * data-descriptor ZIP headers (`flags & 0x08`) via Central Directory offsets.
 */
export function extractSarvamPagesFromZip(zipBuf: Buffer): ParsedDocAiPage[] {
  const entries = readZipEntries(zipBuf);
  if (entries.length === 0) return [];

  // 1. Prefer structured metadata/page_NNN.json blocks sorted by page_num + reading_order
  const metaPages: ParsedDocAiPage[] = [];
  for (const entry of entries) {
    if (!entry.name.includes('metadata/page_') || !entry.name.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(entry.content) as {
        page_num?: number;
        blocks?: Array<{
          reading_order?: number;
          text?: string;
          markdown?: string;
          content?: string;
          html?: string;
        }>;
      };
      const pageNum = typeof parsed.page_num === 'number' ? parsed.page_num : metaPages.length + 1;
      const blocks = Array.isArray(parsed.blocks) ? [...parsed.blocks] : [];
      blocks.sort((a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0));
      const joined = blocks
        .map((b) => {
          const direct = b.markdown ?? b.text ?? b.content;
          if (typeof direct === 'string' && direct.trim()) return direct.trim();
          if (typeof b.html === 'string' && b.html.trim()) return stripBasicHtml(b.html);
          return '';
        })
        .filter(Boolean)
        .join('\n')
        .trim();
      if (joined) {
        metaPages.push({ page: pageNum, text: joined, uncertain: joined.length < 15 });
      }
    } catch {
      // ignore malformed page json
    }
  }
  if (metaPages.length > 0) {
    return metaPages.sort((a, b) => a.page - b.page);
  }

  // 2. Fallback to Markdown / plain-text entries (ignoring manifest.json)
  const docFiles = entries
    .filter((e) => !e.name.endsWith('manifest.json') && (e.name.endsWith('.md') || e.name.endsWith('.txt')))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const mdPages: ParsedDocAiPage[] = [];
  docFiles.forEach((doc, idx) => {
    const clean = doc.content.trim();
    if (clean) {
      mdPages.push({ page: idx + 1, text: clean, uncertain: clean.length < 15 });
    }
  });
  if (mdPages.length > 0) {
    return mdPages;
  }

  // 3. Final fallback to HTML entries if only HTML was emitted
  const htmlFiles = entries
    .filter((e) => e.name.endsWith('.html') || e.name.endsWith('.htm'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const htmlPages: ParsedDocAiPage[] = [];
  htmlFiles.forEach((doc, idx) => {
    const clean = stripBasicHtml(doc.content);
    if (clean) {
      htmlPages.push({ page: idx + 1, text: clean, uncertain: clean.length < 15 });
    }
  });
  return htmlPages;
}

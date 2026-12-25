import 'server-only';
import zlib from 'node:zlib';

export interface ParsedDocAiPage {
  page: number;
  text: string;
  uncertain: boolean;
}

function readZipEntries(zipBuf: Buffer): Array<{ name: string; content: string }> {
  const entries: Array<{ name: string; content: string }> = [];
  const eocdOffset = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));

  if (eocdOffset >= 0) {
    const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
    const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
    let pos = cdOffset;

    while (pos + 46 <= cdOffset + cdSize && pos + 46 <= zipBuf.length) {
      if (zipBuf.readUInt32LE(pos) !== 0x02014b50) break;
      const method = zipBuf.readUInt16LE(pos + 10);
      const compSize = zipBuf.readUInt32LE(pos + 20);
      const nameLen = zipBuf.readUInt16LE(pos + 28);
      const extraLen = zipBuf.readUInt16LE(pos + 30);
      const commLen = zipBuf.readUInt16LE(pos + 32);
      const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);
      const name = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen).toLowerCase();

      if (
        compSize > 0 &&
        localHeaderOffset + 30 <= zipBuf.length &&
        zipBuf.readUInt32LE(localHeaderOffset) === 0x04034b50
      ) {
        const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
        const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const dataEnd = dataStart + compSize;
        if (dataEnd <= zipBuf.length && (name.endsWith('.md') || name.endsWith('.txt') || name.endsWith('.json'))) {
          try {
            const raw = zipBuf.subarray(dataStart, dataEnd);
            const inflated = method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? raw : null;
            if (inflated) {
              const content = inflated.toString('utf8').trim();
              if (content) entries.push({ name, content });
            }
          } catch {
            // skip corrupt compressed entry
          }
        }
      }

      pos += 46 + nameLen + extraLen + commLen;
    }
    return entries;
  }

  // Fallback local-header walk when Central Directory EOCD is absent
  let offset = 0;
  while (offset + 30 < zipBuf.length) {
    if (zipBuf.readUInt32LE(offset) !== 0x04034b50) break;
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
          const content = inflated.toString('utf8').trim();
          if (content) entries.push({ name, content });
        }
      } catch {
        // skip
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
        blocks?: Array<{ reading_order?: number; text?: string; markdown?: string; content?: string }>;
      };
      const pageNum = typeof parsed.page_num === 'number' ? parsed.page_num : metaPages.length + 1;
      const blocks = Array.isArray(parsed.blocks) ? [...parsed.blocks] : [];
      blocks.sort((a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0));
      const joined = blocks
        .map((b) => String(b.markdown ?? b.text ?? b.content ?? '').trim())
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
  return mdPages;
}

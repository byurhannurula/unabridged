import { XMLParser } from 'fast-xml-parser';
import { normalizeUrl, parseOptions, type FeedOptions } from '../service/options.ts';

export type ImportCandidate = {
  title: string | null;
  /** The original feed, with any full-text proxy wrapper removed. */
  source: string;
  options: FeedOptions | null;
  /** The URL as it appeared in the OPML file. */
  original: string;
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  isArray: (name) => name === 'outline',
});

type Outline = { outline?: Outline[]; xmlUrl?: string; text?: string; title?: string };

function walk(outlines: Outline[] | undefined, out: Outline[]): void {
  for (const outline of outlines ?? []) {
    if (outline.xmlUrl) out.push(outline);
    walk(outline.outline, out);
  }
}

/**
 * Read feeds from an OPML export. Full-Text RSS wrapper URLs (`makefulltextfeed.php?url=…`, from any host)
 * are unwrapped to their source feed and options, so a reader's export can be moved here in one step.
 */
export function parseOpml(xml: string): ImportCandidate[] {
  const doc = parser.parse(xml) as { opml?: { body?: { outline?: Outline[] } } };
  const found: Outline[] = [];
  walk(doc.opml?.body?.outline, found);
  const candidates: ImportCandidate[] = [];
  for (const outline of found) {
    const original = outline.xmlUrl!.trim();
    let url: URL;
    try {
      url = new URL(original);
    } catch {
      continue;
    }
    const wrapped = url.pathname.endsWith('/makefulltextfeed.php') && url.searchParams.get('url');
    try {
      candidates.push({
        title: outline.title ?? outline.text ?? null,
        source: normalizeUrl(wrapped || original),
        options: wrapped ? parseOptions(url.searchParams) : null,
        original,
      });
    } catch {
      continue;
    }
  }
  return candidates;
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeAttr(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return XML_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function escapeAttr(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&${Object.keys(XML_ENTITIES).find((k) => XML_ENTITIES[k] === c)};`);
}

/**
 * Swap feed addresses in an OPML file and leave everything else as it was: folders, names, order and
 * the reader's own attributes. `replace` maps an address as read from the file to its new address.
 */
export function rewriteOpml(xml: string, replace: Map<string, string>): string {
  return xml.replace(
    /(\bxmlUrl\s*=\s*)(["'])((?:(?!\2)[\s\S])*)\2/g,
    (match, prefix: string, quote: string, raw: string) => {
      const next = replace.get(decodeAttr(raw).trim());
      return next ? `${prefix}${quote}${escapeAttr(next)}${quote}` : match;
    },
  );
}

export function buildOpml(title: string, feeds: { title: string; xmlUrl: string; htmlUrl: string | null }[]): string {
  const lines = feeds.map(
    (f) =>
      `    <outline type="rss" text="${escapeAttr(f.title)}" title="${escapeAttr(f.title)}" xmlUrl="${escapeAttr(f.xmlUrl)}"${
        f.htmlUrl ? ` htmlUrl="${escapeAttr(f.htmlUrl)}"` : ''
      }/>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    `  <head><title>${escapeAttr(title)}</title></head>`,
    '  <body>',
    ...lines,
    '  </body>',
    '</opml>',
    '',
  ].join('\n');
}

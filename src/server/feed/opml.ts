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

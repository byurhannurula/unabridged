import { XMLBuilder, XMLParser } from 'fast-xml-parser';

export type FeedItem = {
  guid: string;
  url: string;
  title: string;
  published: string | null;
  author: string | null;
  summary: string | null;
  content: string | null;
  categories: string[];
  enclosures: { url: string; type: string | null; length: string | null }[];
  /** Discussion page, when the link goes to the shared article instead (Reddit). */
  comments?: string;
  /** Media RSS fields, set by YouTube, Mastodon and podcast feeds. */
  media?: FeedMedia;
};

export type FeedMedia = { videoId: string | null; thumbnail: string | null; description: string | null };

export type ParsedFeed = {
  format: 'rss' | 'atom' | 'rdf' | 'json';
  title: string;
  siteUrl: string | null;
  description: string | null;
  items: FeedItem[];
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: false,
  htmlEntities: true,
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  isArray: (name) => ['item', 'entry', 'link', 'category', 'enclosure', 'author', 'media:content'].includes(name),
});

type Node = unknown;

type Ordered = Record<string, unknown>[];

// Mixed text and tags lose their order in the normal parse, so xhtml content comes from an ordered one.
const orderedParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: false,
  htmlEntities: true,
});
const orderedBuilder = new XMLBuilder({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '@_' });

function childrenOf(nodes: Ordered, tag: string): Ordered[] {
  return nodes.filter((node) => tag in node).map((node) => node[tag] as Ordered);
}

function xhtmlOf(entry: Ordered, tag: string): string | undefined {
  const node = entry.find((n) => tag in n && (n[':@'] as Record<string, string> | undefined)?.['@_type'] === 'xhtml');
  if (!node) return undefined;
  const inner = node[tag] as Ordered;
  // The required wrapper <div> only carries the namespace; its children are the content.
  const body = childrenOf(inner, 'div')[0] ?? inner;
  return String(orderedBuilder.build(body)).trim() || undefined;
}

/** Atom type="xhtml" bodies, by entry position. Most feeds use type="html", so this parse is rare. */
function atomXhtml(xml: string): { content?: string; summary?: string }[] {
  if (!/type\s*=\s*["']xhtml["']/i.test(xml)) return [];
  const root = orderedParser.parse(xml) as Ordered;
  const feed = childrenOf(root, 'feed')[0] ?? [];
  return childrenOf(feed, 'entry').map((entry) => ({
    content: xhtmlOf(entry, 'content'),
    summary: xhtmlOf(entry, 'summary'),
  }));
}

function text(node: Node): string | null {
  if (node === undefined || node === null) return null;
  if (typeof node === 'string' || typeof node === 'number') return String(node).trim() || null;
  if (Array.isArray(node)) return text(node[0]);
  if (typeof node === 'object') {
    const record = node as Record<string, Node>;
    if ('#text' in record) return text(record['#text']);
    if ('name' in record) return text(record.name);
  }
  return null;
}

function attr(node: Node, name: string): string | null {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    const value = (node as Record<string, Node>)[`@_${name}`];
    return typeof value === 'string' ? value : null;
  }
  return null;
}

function list(node: Node): Node[] {
  if (node === undefined || node === null) return [];
  return Array.isArray(node) ? node : [node];
}

function resolve(href: string | null, base: string | null): string | null {
  if (!href) return null;
  try {
    return new URL(href.trim(), base ?? undefined).href;
  } catch {
    return href.trim();
  }
}

function atomLink(links: Node, base: string | null): string | null {
  const all = list(links);
  const alternate = all.find((link) => !attr(link, 'rel') || attr(link, 'rel') === 'alternate') ?? all[0];
  return resolve(attr(alternate, 'href') ?? text(alternate), base);
}

export class FeedParseError extends Error {}

export function parseFeed(xml: string, feedUrl: string): ParsedFeed {
  if (xml.trimStart().startsWith('{')) return parseJsonFeed(xml, feedUrl);
  let doc: Record<string, Node>;
  try {
    doc = parser.parse(xml) as Record<string, Node>;
  } catch (error) {
    throw new FeedParseError(`Invalid XML: ${(error as Error).message}`);
  }

  const rss = doc.rss as Record<string, Node> | undefined;
  if (rss?.channel) {
    const channel = (Array.isArray(rss.channel) ? rss.channel[0] : rss.channel) as Record<string, Node>;
    const siteUrl = resolve(text(list(channel.link).find((l) => typeof l === 'string') ?? channel.link), feedUrl);
    return {
      format: 'rss',
      title: text(channel.title) ?? feedUrl,
      siteUrl,
      description: text(channel.description),
      items: list(channel.item).map((item) => rssItem(item as Record<string, Node>, siteUrl ?? feedUrl)),
    };
  }

  const atom = doc.feed as Record<string, Node> | undefined;
  if (atom) {
    const xhtml = atomXhtml(xml);
    const siteUrl = atomLink(atom.link, feedUrl);
    return {
      format: 'atom',
      title: text(atom.title) ?? feedUrl,
      siteUrl,
      description: text(atom.subtitle),
      items: list(atom.entry).map((entry, i) => atomEntry(entry as Record<string, Node>, siteUrl ?? feedUrl, xhtml[i])),
    };
  }

  const rdf = doc['rdf:RDF'] as Record<string, Node> | undefined;
  if (rdf) {
    const channel = rdf.channel as Record<string, Node> | undefined;
    const siteUrl = resolve(text(channel?.link), feedUrl);
    return {
      format: 'rdf',
      title: text(channel?.title) ?? feedUrl,
      siteUrl,
      description: text(channel?.description),
      items: list(rdf.item).map((item) => rssItem(item as Record<string, Node>, siteUrl ?? feedUrl)),
    };
  }

  throw new FeedParseError('Not an RSS, Atom, RDF or JSON feed');
}

type JsonFeedItem = {
  id?: string | number;
  url?: string;
  external_url?: string;
  title?: string;
  content_html?: string;
  content_text?: string;
  summary?: string;
  date_published?: string;
  authors?: { name?: string }[];
  author?: { name?: string };
  tags?: string[];
  image?: string;
};

/** JSON Feed 1.x: https://www.jsonfeed.org/version/1.1/ */
function parseJsonFeed(json: string, feedUrl: string): ParsedFeed {
  let doc: { version?: string; title?: string; home_page_url?: string; description?: string; items?: JsonFeedItem[] };
  try {
    doc = JSON.parse(json);
  } catch (error) {
    throw new FeedParseError(`Invalid JSON: ${(error as Error).message}`);
  }
  if (!doc.version?.includes('jsonfeed.org')) throw new FeedParseError('Not a JSON Feed');
  const base = doc.home_page_url ?? feedUrl;
  return {
    format: 'json',
    title: doc.title ?? feedUrl,
    siteUrl: resolve(doc.home_page_url ?? null, feedUrl),
    description: doc.description ?? null,
    items: (doc.items ?? []).map((item) => {
      const url = resolve(item.url ?? item.external_url ?? null, base) ?? '';
      const author =
        item.authors
          ?.map((a) => a.name)
          .filter(Boolean)
          .join(', ') ||
        item.author?.name ||
        null;
      return {
        guid: String(item.id ?? url),
        url,
        title: item.title ?? '',
        published: item.date_published ?? null,
        author,
        summary: item.summary ?? null,
        content: item.content_html ?? (item.content_text ? `<p>${escapeHtml(item.content_text)}</p>` : null),
        categories: item.tags ?? [],
        enclosures: [],
      };
    }),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
}

function mediaOf(node: Record<string, Node>): FeedMedia | undefined {
  const group = (node['media:group'] as Record<string, Node> | undefined) ?? node;
  const thumbnail = attr(list(group['media:thumbnail'])[0], 'url');
  const description = text(group['media:description']);
  const videoId = text(node['yt:videoId']);
  return thumbnail || description || videoId ? { videoId, thumbnail, description } : undefined;
}

function rssItem(item: Record<string, Node>, base: string): FeedItem {
  const link = list(item.link).map(text).find(Boolean) ?? null;
  const guidNode = item.guid;
  const guid = text(guidNode);
  const permalink = attr(guidNode, 'isPermaLink') !== 'false' && guid?.startsWith('http') ? guid : null;
  const url = resolve(link ?? permalink ?? (item['@_rdf:about'] as string) ?? null, base) ?? '';
  const comments = resolve(text(item.comments), base);
  return {
    guid: guid ?? url,
    url,
    ...(comments && comments !== url ? { comments } : {}),
    title: text(item.title) ?? '',
    published: text(item.pubDate) ?? text(item['dc:date']) ?? null,
    author: text(item['dc:creator']) ?? text(item.author) ?? null,
    summary: text(item.description),
    content: text(item['content:encoded']),
    categories: list(item.category)
      .map(text)
      .filter((c): c is string => Boolean(c)),
    enclosures: list(item.enclosure)
      .map((e) => ({ url: resolve(attr(e, 'url'), base) ?? '', type: attr(e, 'type'), length: attr(e, 'length') }))
      .filter((e) => e.url),
    media: mediaOf(item),
  };
}

function atomEntry(
  entry: Record<string, Node>,
  base: string,
  xhtml: { content?: string; summary?: string } = {},
): FeedItem {
  const url = atomLink(entry.link, base) ?? '';
  const authors = list(entry.author).map(text).filter(Boolean);
  return {
    guid: text(entry.id) ?? url,
    url,
    title: text(entry.title) ?? '',
    published: text(entry.published) ?? text(entry.updated) ?? null,
    author: authors.join(', ') || null,
    summary: xhtml.summary ?? text(entry.summary),
    content: xhtml.content ?? text(entry.content),
    categories: list(entry.category)
      .map((c) => attr(c, 'term') ?? text(c))
      .filter((c): c is string => Boolean(c)),
    enclosures: list(entry.link)
      .filter((l) => attr(l, 'rel') === 'enclosure')
      .map((l) => ({ url: resolve(attr(l, 'href'), base) ?? '', type: attr(l, 'type'), length: attr(l, 'length') }))
      .filter((e) => e.url),
    media: mediaOf(entry),
  };
}

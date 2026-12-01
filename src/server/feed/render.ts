import type { FeedItem } from './parse.ts';

export type OutputItem = FeedItem & {
  fullContent: string | null;
  /** Thumbnail for readers: the article's lead image, else the feed's own media thumbnail. */
  image: string | null;
  extraction: 'siteconfig' | 'readability' | 'feed' | 'media' | 'none' | 'pending';
};

export type OutputFeed = {
  title: string;
  siteUrl: string | null;
  description: string | null;
  selfUrl: string;
  /** Keep the short excerpt in <description>; the full text goes only in <content:encoded>. */
  summary: boolean;
  items: OutputItem[];
};

function esc(value: string): string {
  return value.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
}

function cdata(value: string): string {
  return `<![CDATA[${value.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
}

// Strip characters that are illegal in XML 1.0; one stray control byte makes FreshRSS reject the whole feed.
function clean(value: string): string {
  // oxlint-disable-next-line no-control-regex -- matching control characters is the point here
  return value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
}

const EXCERPT_CHARS = 320;

function excerpt(item: OutputItem): string {
  const source = item.summary ?? item.fullContent ?? '';
  const text = source
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= EXCERPT_CHARS) return text;
  return `${text.slice(0, text.lastIndexOf(' ', EXCERPT_CHARS)).trimEnd()}…`;
}

function isoDate(value: string | null): string | undefined {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

function rfc822(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toUTCString();
}

export function renderRss(feed: OutputFeed): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">',
    '<channel>',
    `<title>${esc(clean(feed.title))}</title>`,
    `<link>${esc(feed.siteUrl ?? feed.selfUrl)}</link>`,
    `<description>${esc(clean(feed.description ?? feed.title))}</description>`,
    `<atom:link rel="self" type="application/rss+xml" href="${esc(feed.selfUrl)}"/>`,
    '<generator>Unabridged</generator>',
  ];
  for (const item of feed.items) {
    const body = clean(item.fullContent ?? item.content ?? item.summary ?? '');
    out.push('<item>');
    out.push(`<title>${esc(clean(item.title))}</title>`);
    if (item.url) out.push(`<link>${esc(item.url)}</link>`);
    if (item.comments) out.push(`<comments>${esc(item.comments)}</comments>`);
    out.push(`<guid isPermaLink="${item.guid === item.url}">${esc(clean(item.guid || item.url))}</guid>`);
    const date = rfc822(item.published);
    if (date) out.push(`<pubDate>${date}</pubDate>`);
    if (item.author) out.push(`<dc:creator>${esc(clean(item.author))}</dc:creator>`);
    for (const category of item.categories) out.push(`<category>${esc(clean(category))}</category>`);
    if (item.image) out.push(`<media:thumbnail url="${esc(item.image)}"/>`);
    for (const e of item.enclosures) {
      out.push(
        `<enclosure url="${esc(e.url)}"${e.type ? ` type="${esc(e.type)}"` : ''} length="${esc(e.length ?? '0')}"/>`,
      );
    }
    out.push(`<description>${cdata(feed.summary ? clean(excerpt(item)) : body)}</description>`);
    out.push(`<content:encoded>${cdata(body)}</content:encoded>`);
    out.push('</item>');
  }
  out.push('</channel>', '</rss>');
  return out.join('\n');
}

export function renderJson(feed: OutputFeed): string {
  return JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    title: feed.title,
    home_page_url: feed.siteUrl,
    feed_url: feed.selfUrl,
    description: feed.description,
    items: feed.items.map((item) => ({
      id: item.guid || item.url,
      url: item.url,
      title: item.title,
      content_html: item.fullContent ?? item.content ?? item.summary ?? '',
      summary: feed.summary ? excerpt(item) : item.summary,
      date_published: isoDate(item.published),
      authors: item.author ? [{ name: item.author }] : undefined,
      tags: item.categories,
      image: item.image ?? undefined,
      _unabridged: { extraction: item.extraction },
    })),
  });
}

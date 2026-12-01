import { Readability } from '@mozilla/readability';
import { config } from '../config.ts';
import { httpGet, HttpError } from '../http.ts';
import type { SiteConfig } from '../siteconfig/parse.ts';
import { resolveConfig } from '../siteconfig/store.ts';
import { cleanFragment, fixLazyImages } from './clean.ts';
import { isTextual, mediaContent, mediaFromType, mediaFromUrl } from './media.ts';
import {
  normalize,
  parseDocument,
  removeNode,
  selectNodes,
  selectString,
  textLength,
  wordCount,
  type Doc,
} from './dom.ts';

export type ExtractMethod = 'siteconfig' | 'readability' | 'jsonld' | 'feed' | 'media' | 'none';

export type ExtractResult = {
  url: string;
  finalUrl: string;
  title: string | null;
  author: string | null;
  published: string | null;
  content: string | null;
  /** Lead image (og:image and similar), for reader thumbnails. */
  image: string | null;
  language: string | null;
  method: ExtractMethod;
  ruleFiles: string[];
  pages: number;
  wordCount: number;
  httpStatus: number | null;
  durationMs: number;
  error: string | null;
  steps: string[];
};

const MIN_TEXT = 200;

function applyReplacements(html: string, rules: SiteConfig): string {
  let out = html;
  for (const { find, replace } of rules.replace) out = out.split(find).join(replace);
  // Some sites separate paragraphs with <br><br> instead of <p>.
  if (rules.convertDoubleBrTags) out = out.replace(/(?:<br\s*\/?>\s*){2,}/gi, '</p><p>');
  return out;
}

function stripByConfig(doc: Doc, rules: SiteConfig): void {
  const exprs = [
    ...rules.strip,
    ...rules.stripIdOrClass.map((s) => {
      const v = s.replace(/'/g, '');
      return `//*[contains(concat(' ',normalize-space(@class),' '),' ${v} ') or contains(@class,'${v}') or @id='${v}']`;
    }),
    ...rules.stripImageSrc.map((s) => `//img[contains(@src,'${s.replace(/'/g, '')}')]`),
    ...rules.stripAttr,
    "//*[contains(translate(@style,' ',''),'display:none')]",
  ];
  for (const expr of exprs) for (const node of selectNodes(expr, doc)) removeNode(node);
  for (const { tag, xpath } of rules.wrapIn) {
    for (const node of selectNodes(xpath, doc)) {
      const wrapper = doc.createElement(tag);
      node.parentNode?.replaceChild(wrapper, node);
      wrapper.appendChild(node);
    }
  }
  for (const expr of rules.dissolve) {
    for (const node of selectNodes(expr, doc)) {
      const el = node as Element;
      el.replaceWith?.(...Array.from(el.childNodes));
    }
  }
}

function firstString(exprs: string[], doc: Doc): string | null {
  for (const expr of exprs) {
    const value = selectString(expr, doc);
    if (value) return value;
  }
  return null;
}

function bodyByConfig(doc: Doc, rules: SiteConfig): Element | null {
  for (const expr of rules.body) {
    const nodes = selectNodes(expr, doc).filter((n) => n.nodeType === 1) as Element[];
    if (!nodes.length) continue;
    const container = doc.createElement('div');
    for (const node of nodes) container.appendChild(node);
    if (normalize(container.textContent ?? '').length > 0 || container.querySelector('img, video, iframe'))
      return container;
  }
  return null;
}

function linkFrom(doc: Doc, exprs: string[], base: string): string | null {
  for (const expr of exprs) {
    const node = selectNodes(expr, doc)[0] as (Element & Attr) | undefined;
    const href = node ? (node.nodeType === 2 ? node.value : node.getAttribute('href')) : null;
    if (href) {
      try {
        return new URL(href, base).href;
      } catch {
        continue;
      }
    }
  }
  return null;
}

type JsonLdArticle = {
  body: string | null;
  author: string | null;
  published: string | null;
  headline: string | null;
  image: string | null;
};

function ldImage(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === 'string') return first;
  const url = (first as Record<string, unknown> | undefined)?.url;
  return typeof url === 'string' ? url : null;
}

function jsonLd(doc: Doc): JsonLdArticle {
  const found: JsonLdArticle = { body: null, author: null, published: null, headline: null, image: null };
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const data = JSON.parse(script.textContent ?? '');
      const queue: unknown[] = Array.isArray(data) ? [...data] : [data];
      while (queue.length) {
        const item = queue.shift() as Record<string, unknown> | null;
        if (!item || typeof item !== 'object') continue;
        if (Array.isArray(item['@graph'])) queue.push(...(item['@graph'] as unknown[]));
        const type = String(item['@type'] ?? '');
        if (!/Article|BlogPosting|NewsArticle|Report/i.test(type)) continue;
        found.headline ??= typeof item.headline === 'string' ? item.headline : null;
        found.published ??= typeof item.datePublished === 'string' ? item.datePublished : null;
        found.image ??= ldImage(item.image);
        const author = Array.isArray(item.author) ? item.author[0] : item.author;
        found.author ??=
          typeof author === 'string'
            ? author
            : (((author as Record<string, unknown> | undefined)?.name as string) ?? null);
        if (typeof item.articleBody === 'string' && item.articleBody.length > (found.body?.length ?? 0))
          found.body = item.articleBody;
      }
    } catch {
      continue;
    }
  }
  return found;
}

function metaContent(doc: Doc, names: string[]): string | null {
  for (const name of names) {
    const el = doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    const value = el?.getAttribute('content');
    if (value) return normalize(value);
  }
  return null;
}

function readability(doc: Doc): { content: string; title: string | null; byline: string | null } | null {
  fixLazyImages(doc);
  try {
    const article = new Readability(doc as never, { charThreshold: 300, keepClasses: false }).parse();
    if (!article?.content) return null;
    return { content: article.content, title: article.title ?? null, byline: article.byline ?? null };
  } catch {
    return null;
  }
}

function absoluteUrl(value: string | null, base: string): string | null {
  if (!value) return null;
  try {
    return new URL(value, base).href;
  } catch {
    return null;
  }
}

function languageOf(doc: Doc, headerLanguage: string | null): string | null {
  const raw =
    doc.documentElement?.getAttribute('lang') ??
    metaContent(doc, ['og:locale', 'language', 'content-language']) ??
    headerLanguage;
  const tag = raw?.split(',')[0]?.trim().replace('_', '-');
  return tag && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(tag) ? tag : null;
}

function finalize(html: string, baseUrl: string): string {
  const doc = parseDocument(
    `<!doctype html><html><body><div id="ua-root">${html.replace(/<!--[\s\S]*?-->/g, '')}</div></body></html>`,
  );
  const root = doc.getElementById('ua-root')!;
  cleanFragment(root, baseUrl);
  const out = root.innerHTML.trim();
  // Collapse the indentation noise CMS templates leave behind; <pre> needs its whitespace.
  return out.includes('<pre') ? out : out.replace(/[ \t]*\n[\s]*/g, '\n');
}

export type ExtractInput = {
  url: string;
  feedContent?: string | null;
  html?: string;
  ruleOverride?: SiteConfig;
};

export async function extractArticle(input: ExtractInput): Promise<ExtractResult> {
  const started = Date.now();
  let waitedMs = 0;
  const steps: string[] = [];
  const result: ExtractResult = {
    url: input.url,
    finalUrl: input.url,
    title: null,
    author: null,
    published: null,
    content: null,
    image: null,
    language: null,
    method: 'none',
    ruleFiles: [],
    pages: 0,
    wordCount: 0,
    httpStatus: null,
    durationMs: 0,
    error: null,
    steps,
  };
  const feedText = textLength(input.feedContent);

  const fallBackToFeed = (reason: string) => {
    if (input.feedContent && feedText > 0) {
      result.content = input.feedContent;
      result.method = 'feed';
      steps.push(`Used the feed's own content (${reason})`);
    }
  };

  try {
    let url = input.url;
    let resolved = resolveConfig(url);
    let rules = input.ruleOverride ?? resolved?.config ?? null;
    result.ruleFiles = input.ruleOverride ? ['(editor)'] : (resolved?.files ?? []);
    steps.push(
      result.ruleFiles.length
        ? `Rules: ${result.ruleFiles.join(', ')}`
        : rules
          ? 'No rule for this site; using the generic rules (global.txt)'
          : 'No rules for this site',
    );

    const linked = input.html === undefined ? mediaFromUrl(url) : null;
    if (linked) {
      result.content = mediaContent(linked, url);
      result.method = 'media';
      if (linked === 'image') result.image = url;
      steps.push(`Links straight to a ${linked} file; not fetched`);
      return finish();
    }

    let html: string;
    let headerLanguage: string | null = null;
    if (input.html !== undefined) {
      html = input.html;
    } else {
      const page = await httpGet(url, { headers: rules?.httpHeaders, textOnly: true });
      waitedMs += page.waitedMs;
      result.httpStatus = page.status;
      if (!isTextual(page.contentType)) {
        const kind = mediaFromType(page.contentType);
        result.finalUrl = page.url;
        result.content = mediaContent(kind, page.url);
        result.method = 'media';
        if (kind === 'image') result.image = page.url;
        steps.push(`Server sent ${page.contentType}; shown as a ${kind} link`);
        return finish();
      }
      html = page.body;
      url = page.url;
      headerLanguage = page.headers.get('content-language');
      steps.push(`Fetched ${page.url} (HTTP ${page.status}, ${Math.round(html.length / 1024)} KB)`);
    }
    result.finalUrl = url;

    if (url !== input.url && !input.ruleOverride) {
      const redirected = resolveConfig(url);
      if (redirected && redirected.files.join() !== resolved?.files.join()) {
        resolved = redirected;
        rules = redirected.config;
        result.ruleFiles = redirected.files;
        steps.push(`Redirected; rules now: ${redirected.files.join(', ')}`);
      }
    }

    if (rules) html = applyReplacements(html, rules);
    let doc = parseDocument(html);

    if (rules?.singlePageLink.length) {
      const condition =
        rules.ifPageContains.length === 0 || rules.ifPageContains.some((x) => selectNodes(x, doc).length > 0);
      const single = condition ? linkFrom(doc, rules.singlePageLink, url) : null;
      if (single && single !== url) {
        try {
          const page = await httpGet(single, { headers: rules.httpHeaders });
          waitedMs += page.waitedMs;
          html = applyReplacements(page.body, rules);
          doc = parseDocument(html);
          url = page.url;
          steps.push(`Followed single-page link ${single}`);
        } catch (error) {
          steps.push(`Single-page link failed: ${(error as Error).message}`);
        }
      }
    }

    const ld = rules?.skipJsonLd ? null : jsonLd(doc);
    result.title =
      (rules && firstString(rules.title, doc)) ??
      ld?.headline ??
      metaContent(doc, ['og:title', 'twitter:title']) ??
      (normalize(doc.title ?? '') || null);
    result.author =
      (rules && firstString(rules.author, doc)) ?? ld?.author ?? metaContent(doc, ['author', 'article:author']);
    result.published =
      (rules && firstString(rules.date, doc)) ?? ld?.published ?? metaContent(doc, ['article:published_time', 'date']);
    result.image = absoluteUrl(
      metaContent(doc, ['og:image', 'og:image:url', 'twitter:image']) ?? ld?.image ?? null,
      url,
    );
    result.language = languageOf(doc, headerLanguage);

    let body: string | null = null;
    let docSpent = false;
    if (rules?.body.length) {
      // Strip on the shared doc; if the body matches, its nodes move out and the doc is spent.
      const work = doc;
      stripByConfig(work, rules);
      if (rules.srcLazyLoadAttr.length) fixLazyImages(work, rules.srcLazyLoadAttr);
      const container = bodyByConfig(work, rules);
      if (container) {
        docSpent = true;
        body = container.innerHTML;
        result.method = 'siteconfig';
        result.pages = 1;
        steps.push(`Site rule body matched (${textLength(body)} chars)`);

        let next = linkFrom(work, rules.nextPageLink, url);
        const seen = new Set([url]);
        while (next && !seen.has(next) && result.pages < config.maxPages) {
          seen.add(next);
          try {
            const page = await httpGet(next, { headers: rules.httpHeaders });
            waitedMs += page.waitedMs;
            const pageDoc = parseDocument(applyReplacements(page.body, rules));
            stripByConfig(pageDoc, rules);
            const nextLink = linkFrom(pageDoc, rules.nextPageLink, page.url);
            const part = bodyByConfig(pageDoc, rules);
            if (!part) break;
            body += part.innerHTML;
            result.pages++;
            steps.push(`Appended page ${result.pages}: ${next}`);
            next = nextLink;
          } catch (error) {
            steps.push(`Next page failed: ${(error as Error).message}`);
            break;
          }
        }
      } else {
        steps.push('Site rule body did not match');
      }
    }

    const autodetect = rules?.autodetectOnFailure ?? true;
    if ((!body || textLength(body) < MIN_TEXT) && autodetect) {
      const article = readability(docSpent ? parseDocument(html) : doc);
      if (article && textLength(article.content) > textLength(body)) {
        body = article.content;
        result.method = 'readability';
        result.pages = 1;
        result.title ??= article.title;
        result.author ??= article.byline;
        steps.push(`Readability found ${textLength(body)} chars`);
      } else {
        steps.push('Readability found no better content');
      }
    }

    if ((!body || textLength(body) < MIN_TEXT) && ld?.body && ld.body.length > textLength(body)) {
      body = ld.body
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)}</p>`)
        .join('');
      result.method = 'jsonld';
      result.pages = 1;
      steps.push('Used JSON-LD articleBody');
    }

    if (body) {
      const cleaned = finalize(body, url);
      const extractedText = textLength(cleaned);
      // A much shorter extraction than the feed body usually means the wrong block matched.
      if (feedText > MIN_TEXT && extractedText < feedText * 0.6) {
        fallBackToFeed(`extracted ${extractedText} chars, feed has ${feedText}`);
      } else if (extractedText > 0) {
        // Like Full-Text RSS, show the lead image when the body has none, unless the rule says not to.
        const insertImage = (rules?.insertDetectedImage ?? true) && result.image && !/<img\b/i.test(cleaned);
        result.content = insertImage
          ? `<figure><img src="${result.image!.replace(/"/g, '&quot;')}" alt=""></figure>\n${cleaned}`
          : cleaned;
        if (insertImage) steps.push('Added the lead image, because the article body had none');
      } else {
        result.method = 'none';
      }
    }

    if (!result.content) {
      result.method = 'none';
      result.error = 'No article content found';
      fallBackToFeed('extraction found nothing');
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    result.httpStatus = error instanceof HttpError ? error.status : result.httpStatus;
    steps.push(`Error: ${result.error}`);
    fallBackToFeed('page fetch failed');
  }

  return finish();

  function finish(): ExtractResult {
    result.wordCount = wordCount(result.content);
    // Report work time only; queueing behind other requests to the same site is not the page's fault.
    result.durationMs = Math.max(0, Date.now() - started - waitedMs);
    return result;
  }
}

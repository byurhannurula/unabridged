import { parseDocument, type Doc } from './dom.ts';

const REMOVE_TAGS = [
  'script',
  'style',
  'link',
  'meta',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'object',
  'embed',
  'template',
  'dialog',
  'base',
  'frame',
  'frameset',
  'applet',
  // SVG animation can set href to javascript: after the attributes are checked.
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
  'foreignobject',
];

const URL_ATTRS = ['href', 'src', 'poster', 'cite', 'action', 'background', 'xlink:href', 'formaction'];
const DROP_ATTRS = new Set(['style', 'srcdoc', 'formaction', 'action']);
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const EMBED_HOSTS =
  /^(?:www\.)?(?:youtube(?:-nocookie)?\.com|player\.vimeo\.com|w\.soundcloud\.com|open\.spotify\.com|bandcamp\.com|peertube\.[a-z.]+)$/i;
const LAZY_ATTRS = [
  'data-src',
  'data-lazy-src',
  'data-original',
  'data-orig-file',
  'data-url',
  'data-hi-res-src',
  'data-full-src',
];

/**
 * The absolute form of a link, or null when it could run code. The URL parser removes the tabs, newlines
 * and control characters that hide `javascript:` from a plain text check.
 */
function safeUrl(value: string, base: string, allowDataImage: boolean): string | null {
  if (value.trim().startsWith('#')) return value.trim();
  let parsed: URL;
  try {
    parsed = new URL(value.trim(), base);
  } catch {
    return null;
  }
  if (SAFE_PROTOCOLS.has(parsed.protocol)) return parsed.href;
  if (allowDataImage && parsed.protocol === 'data:' && /^data:image\//i.test(parsed.href)) return parsed.href;
  return null;
}

function absoluteSrcset(value: string, base: string): string {
  return value
    .split(',')
    .map((part) => {
      const [url, ...descriptor] = part.trim().split(/\s+/);
      const safe = url ? safeUrl(url, base, false) : null;
      return safe ? [safe, ...descriptor].join(' ') : '';
    })
    .filter(Boolean)
    .join(', ');
}

function isPlaceholder(src: string | null): boolean {
  return !src || src.startsWith('data:') || /(?:blank|spacer|placeholder|pixel|lazy)[^/]*\.(?:gif|png|svg)/i.test(src);
}

export function fixLazyImages(root: ParentNode, extraAttrs: string[] = []): void {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const current = img.getAttribute('src');
    if (!isPlaceholder(current)) continue;
    for (const attr of [...extraAttrs, ...LAZY_ATTRS]) {
      const value = img.getAttribute(attr);
      if (value && !value.startsWith('data:')) {
        img.setAttribute('src', value);
        break;
      }
    }
    const lazySet = img.getAttribute('data-srcset') ?? img.getAttribute('data-lazy-srcset');
    if (lazySet) img.setAttribute('srcset', lazySet);
    if (isPlaceholder(img.getAttribute('src'))) {
      const fromSet = (img.getAttribute('srcset') ?? '').split(',').pop()?.trim().split(/\s+/)[0];
      if (fromSet) img.setAttribute('src', fromSet);
    }
  }
}

/** Make the extracted fragment safe and self-contained for a feed reader. */
export function cleanFragment(container: Element, baseUrl: string): void {
  const doc = container.ownerDocument;
  for (const tag of REMOVE_TAGS) for (const el of Array.from(container.querySelectorAll(tag))) el.remove();

  for (const noscript of Array.from(container.querySelectorAll('noscript'))) {
    // Some sites keep the real <img> inside <noscript> next to a lazy placeholder.
    const inner = parseDocument(`<div>${noscript.textContent ?? noscript.innerHTML}</div>`).querySelector('img');
    if (inner && noscript.parentElement && !noscript.parentElement.querySelector('img[src]:not([src^="data:"])')) {
      const img = doc.createElement('img');
      for (const name of ['src', 'srcset', 'alt', 'width', 'height']) {
        const value = inner.getAttribute(name);
        if (value) img.setAttribute(name, value);
      }
      noscript.replaceWith(img);
    } else {
      noscript.remove();
    }
  }

  for (const iframe of Array.from(container.querySelectorAll('iframe'))) {
    const src = iframe.getAttribute('src') ?? iframe.getAttribute('data-src');
    let keep = false;
    if (src) {
      try {
        keep = EMBED_HOSTS.test(new URL(src, baseUrl).hostname);
      } catch {
        keep = false;
      }
    }
    if (keep && src) iframe.setAttribute('src', new URL(src, baseUrl).href);
    else iframe.remove();
  }

  fixLazyImages(container);

  const walker = [container, ...Array.from(container.querySelectorAll('*'))];
  for (const el of walker) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith('on') ||
        DROP_ATTRS.has(name) ||
        (name.startsWith('xlink:') && name !== 'xlink:href') ||
        (name.startsWith('data-') && name !== 'data-caption')
      ) {
        el.removeAttribute(attr.name);
      }
    }
    for (const name of URL_ATTRS) {
      const value = el.getAttribute(name);
      if (value === null) continue;
      const safe = safeUrl(value, baseUrl, name === 'src' && el.tagName === 'IMG');
      if (safe === null) el.removeAttribute(name);
      else el.setAttribute(name, safe);
    }
    const srcset = el.getAttribute('srcset');
    if (srcset) el.setAttribute('srcset', absoluteSrcset(srcset, baseUrl));
    if (el.tagName === 'IMG') el.setAttribute('loading', 'lazy');
  }

  // Remove empty wrappers left behind after stripping, but never media-bearing ones.
  for (const el of Array.from(container.querySelectorAll('div, span, section, p, figure, aside')).toReversed()) {
    if (!el.textContent?.trim() && !el.querySelector('img, video, audio, iframe, picture, svg, table, hr, br'))
      el.remove();
  }
}

/** Clean HTML that comes from somewhere else, such as a feed's own item text. */
export function sanitizeHtml(html: string, baseUrl: string): string {
  if (!html) return html;
  const doc = parseDocument(`<!doctype html><html><body><div id="ua-root">${html}</div></body></html>`);
  const root = doc.getElementById('ua-root');
  if (!root) return '';
  cleanFragment(root, baseUrl);
  return root.innerHTML;
}

export type LinkMode = 'preserve' | 'remove' | 'footnotes';

export function applyLinkMode(html: string, mode: LinkMode): string {
  if (mode === 'preserve' || !html) return html;
  const doc: Doc = parseDocument(`<!doctype html><html><body><div id="ua-root">${html}</div></body></html>`);
  const root = doc.getElementById('ua-root');
  if (!root) return html;
  const notes: string[] = [];
  for (const a of Array.from(root.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href') ?? '';
    if (mode === 'footnotes' && href && !href.startsWith('#')) {
      notes.push(href);
      const sup = doc.createElement('sup');
      sup.textContent = `[${notes.length}]`;
      a.after(sup);
    }
    a.replaceWith(...Array.from(a.childNodes));
  }
  let out = root.innerHTML;
  if (notes.length) {
    out += `<hr><ol class="unabridged-footnotes">${notes.map((n) => `<li>${n.replace(/[<>&"]/g, '')}</li>`).join('')}</ol>`;
  }
  return out;
}

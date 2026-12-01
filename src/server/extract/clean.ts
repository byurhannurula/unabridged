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
];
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

function absolute(value: string, base: string): string {
  try {
    return new URL(value.trim(), base).href;
  } catch {
    return value;
  }
}

function absoluteSrcset(value: string, base: string): string {
  return value
    .split(',')
    .map((part) => {
      const [url, ...descriptor] = part.trim().split(/\s+/);
      return url ? [absolute(url, base), ...descriptor].join(' ') : '';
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
    if (keep && src) iframe.setAttribute('src', absolute(src, baseUrl));
    else iframe.remove();
  }

  fixLazyImages(container);

  const walker = [container, ...Array.from(container.querySelectorAll('*'))];
  for (const el of walker) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'style' || (name.startsWith('data-') && name !== 'data-caption')) {
        el.removeAttribute(attr.name);
      }
    }
    for (const name of ['href', 'src', 'poster', 'cite']) {
      const value = el.getAttribute(name);
      if (value === null) continue;
      if (/^\s*javascript:/i.test(value)) el.removeAttribute(name);
      else if (!value.startsWith('#') && !value.startsWith('data:') && !value.startsWith('mailto:'))
        el.setAttribute(name, absolute(value, baseUrl));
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

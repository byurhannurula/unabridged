export type MediaKind = 'image' | 'audio' | 'video' | 'pdf' | 'file';

const BY_EXTENSION: [RegExp, MediaKind][] = [
  [/\.(?:jpe?g|png|gif|webp|avif|svg)$/i, 'image'],
  [/\.(?:mp3|m4a|ogg|oga|opus|flac|wav)$/i, 'audio'],
  [/\.(?:mp4|m4v|webm|mov)$/i, 'video'],
  [/\.pdf$/i, 'pdf'],
  [/\.(?:zip|gz|tgz|7z|rar|dmg|exe|msi|apk|iso|epub)$/i, 'file'],
];

/** Guess from the path, so obvious downloads are never fetched at all. */
export function mediaFromUrl(url: string): MediaKind | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  return BY_EXTENSION.find(([pattern]) => pattern.test(path))?.[1] ?? null;
}

/** True for responses worth parsing as a page. */
export function isTextual(contentType: string): boolean {
  return !contentType || /\b(?:html|xml|text\/plain|json)\b/i.test(contentType);
}

export function mediaFromType(contentType: string): MediaKind {
  if (/^image\//i.test(contentType)) return 'image';
  if (/^audio\//i.test(contentType)) return 'audio';
  if (/^video\//i.test(contentType)) return 'video';
  if (/pdf/i.test(contentType)) return 'pdf';
  return 'file';
}

function attr(value: string): string {
  return value.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
}

/** Article body for a link that points straight at a file. */
export function mediaContent(kind: MediaKind, url: string): string {
  const src = attr(url);
  const name = attr(decodeURIComponent(new URL(url).pathname.split('/').pop() || url));
  switch (kind) {
    case 'image':
      return `<p><img src="${src}" alt=""></p>`;
    case 'audio':
      return `<p><audio controls preload="none" src="${src}"></audio></p><p><a href="${src}">${name}</a></p>`;
    case 'video':
      return `<p><video controls preload="none" src="${src}"></video></p><p><a href="${src}">${name}</a></p>`;
    case 'pdf':
      return `<p>PDF document: <a href="${src}">${name}</a></p>`;
    default:
      return `<p>File: <a href="${src}">${name}</a></p>`;
  }
}

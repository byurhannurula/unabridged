/** Lower-case, ASCII, dash-separated, at most 48 characters. */
export function slugify(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'feed'
  );
}

/** A slug for a feed URL before its title is known: the host without www and TLD, plus the first path part. */
export function slugFromUrl(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    const host = hostname.replace(/^www\./, '').replace(/\.[a-z]+$/i, '');
    const section = pathname
      .split('/')
      .find((part) => part && !/\.(xml|rss|atom|json)$/i.test(part) && !/^(feeds?|rss|atom)$/i.test(part));
    return slugify(section ? `${host} ${section}` : host);
  } catch {
    return 'feed';
  }
}

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

/** First of `base`, `base-2`, `base-3`… that `taken` rejects. */
export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 44)}-${n}`;
    if (!taken(candidate)) return candidate;
  }
}

import type { FeedItem } from '../feed/parse.ts';

export type FeedFilters = {
  /** Keep only items that mention one of these words or phrases. Empty keeps all. */
  include: string[];
  /** Drop items that mention any of these. */
  exclude: string[];
  /** Drop items published more than this many days ago. */
  maxAgeDays: number | null;
};

export const NO_FILTERS: FeedFilters = { include: [], exclude: [], maxAgeDays: null };

function terms(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,]/) : [];
  return list.map((term) => String(term).trim().toLowerCase()).filter(Boolean);
}

export function normalizeFilters(value: Partial<Record<keyof FeedFilters, unknown>> | undefined): FeedFilters {
  const days = Number(value?.maxAgeDays);
  return {
    include: terms(value?.include),
    exclude: terms(value?.exclude),
    maxAgeDays: Number.isFinite(days) && days > 0 ? Math.floor(days) : null,
  };
}

export function hasFilters(filters: FeedFilters): boolean {
  return filters.include.length > 0 || filters.exclude.length > 0 || filters.maxAgeDays !== null;
}

function searchText(item: FeedItem): string {
  return [item.title, item.summary, item.content, item.categories.join(' '), item.media?.description]
    .filter(Boolean)
    .join(' ')
    .replace(/<[^>]+>/g, ' ')
    .toLowerCase();
}

/** Applied before extraction, so filtered-out items cost no page fetch. */
export function itemPasses(item: FeedItem, filters: FeedFilters, now = Date.now()): boolean {
  if (filters.maxAgeDays !== null && item.published) {
    const published = Date.parse(item.published);
    if (!Number.isNaN(published) && now - published > filters.maxAgeDays * 86_400_000) return false;
  }
  if (!filters.include.length && !filters.exclude.length) return true;
  const text = searchText(item);
  if (filters.exclude.some((term) => text.includes(term))) return false;
  return !filters.include.length || filters.include.some((term) => text.includes(term));
}

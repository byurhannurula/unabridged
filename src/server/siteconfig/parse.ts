/**
 * Parser for the FiveFilters / Instapaper site config format.
 * Reference: https://help.fivefilters.org/full-text-rss/site-patterns.html
 */

export type SiteConfig = {
  title: string[];
  body: string[];
  author: string[];
  date: string[];
  strip: string[];
  stripIdOrClass: string[];
  stripImageSrc: string[];
  stripAttr: string[];
  dissolve: string[];
  wrapIn: { tag: string; xpath: string }[];
  replace: { find: string; replace: string }[];
  singlePageLink: string[];
  nextPageLink: string[];
  ifPageContains: string[];
  httpHeaders: Record<string, string>;
  srcLazyLoadAttr: string[];
  testUrls: string[];
  testContains: string[];
  prune: boolean | null;
  tidy: boolean | null;
  autodetectOnFailure: boolean | null;
  skipJsonLd: boolean | null;
  insertDetectedImage: boolean | null;
  convertDoubleBrTags: boolean | null;
};

export function emptyConfig(): SiteConfig {
  return {
    title: [],
    body: [],
    author: [],
    date: [],
    strip: [],
    stripIdOrClass: [],
    stripImageSrc: [],
    stripAttr: [],
    dissolve: [],
    wrapIn: [],
    replace: [],
    singlePageLink: [],
    nextPageLink: [],
    ifPageContains: [],
    httpHeaders: {},
    srcLazyLoadAttr: [],
    testUrls: [],
    testContains: [],
    prune: null,
    tidy: null,
    autodetectOnFailure: null,
    skipJsonLd: null,
    insertDetectedImage: null,
    convertDoubleBrTags: null,
  };
}

const LIST_KEYS: Record<string, keyof SiteConfig> = {
  title: 'title',
  body: 'body',
  author: 'author',
  date: 'date',
  strip: 'strip',
  strip_id_or_class: 'stripIdOrClass',
  strip_image_src: 'stripImageSrc',
  strip_attr: 'stripAttr',
  dissolve: 'dissolve',
  single_page_link: 'singlePageLink',
  next_page_link: 'nextPageLink',
  if_page_contains: 'ifPageContains',
  src_lazy_load_attr: 'srcLazyLoadAttr',
  test_url: 'testUrls',
  test_contains: 'testContains',
};

const BOOL_KEYS: Record<
  string,
  'prune' | 'tidy' | 'autodetectOnFailure' | 'skipJsonLd' | 'insertDetectedImage' | 'convertDoubleBrTags'
> = {
  prune: 'prune',
  tidy: 'tidy',
  autodetect_on_failure: 'autodetectOnFailure',
  skip_json_ld: 'skipJsonLd',
  insert_detected_image: 'insertDetectedImage',
  convert_double_br_tags: 'convertDoubleBrTags',
};

export function parseSiteConfig(source: string): SiteConfig {
  const config = emptyConfig();
  let pendingFind: string | null = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const command = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();

    const paren = /^([a-z_]+)\((.+)\)$/i.exec(command);
    if (paren) {
      const [, name, arg] = paren;
      if (name === 'replace_string') config.replace.push({ find: arg, replace: value });
      else if (name === 'http_header') config.httpHeaders[arg.toLowerCase()] = value;
      else if (name === 'wrap_in' && value) config.wrapIn.push({ tag: arg, xpath: value });
      continue;
    }

    if (command === 'find_string') {
      pendingFind = value;
      continue;
    }
    if (command === 'replace_string') {
      if (pendingFind !== null) config.replace.push({ find: pendingFind, replace: value });
      pendingFind = null;
      continue;
    }

    const listKey = LIST_KEYS[command];
    if (listKey) {
      if (value) (config[listKey] as string[]).push(value);
      continue;
    }
    const boolKey = BOOL_KEYS[command];
    if (boolKey) {
      config[boolKey] = value.toLowerCase() === 'yes';
    }
  }
  return config;
}

/** Merge `extra` into `base`; `base` wins for booleans, lists are concatenated. */
export function mergeConfigs(base: SiteConfig, extra: SiteConfig): SiteConfig {
  const merged = emptyConfig();
  for (const key of Object.keys(merged) as (keyof SiteConfig)[]) {
    const a = base[key];
    const b = extra[key];
    if (Array.isArray(a) && Array.isArray(b)) (merged[key] as unknown[]) = [...a, ...b];
    else if (key === 'httpHeaders') merged.httpHeaders = { ...extra.httpHeaders, ...base.httpHeaders };
    else (merged[key] as boolean | null) = (a as boolean | null) ?? (b as boolean | null);
  }
  return merged;
}

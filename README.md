# Unabridged

Self-hosted full-text RSS. Unabridged turns summary-only feeds into feeds with the whole article, for any feed reader
(FreshRSS, Miniflux, NetNewsWire, Feedly and others). It also turns YouTube channels, GitHub repos and plain web pages
into feeds.

It replaces the [FiveFilters Full-Text RSS](https://www.fivefilters.org/full-text-rss/) PHP app. It uses the same
[site rules](https://github.com/fivefilters/ftr-site-config) and accepts the same URLs, so you can move over in one step.

- **Stable feed addresses.** Each feed gets an address like `https://fulltext.example.com/f/ars-technica`. The source
  URL and options are stored in the app, so you can change them without editing your reader.
- **One place to see every feed.** A dashboard shows feed health, the last 24 fetches, each article's result and the
  fetch history. You can copy one address or all of them.
- **Keeps working when a site fails.** If the source feed is down, your reader gets the last good copy. A failed
  article is retried after 10 min, 1 h, 6 h and 24 h, and the feed's own text is used until then.
- **Paste any URL.** It finds the feed from a site, a YouTube channel (with or without Shorts), a GitHub repo, a
  Bluesky or Mastodon profile, Medium or Hacker News.
- **Filters per feed.** Keep or drop items by keyword or age, before any page is fetched.
- **A rule editor.** Test how one page is extracted, step by step, then save a custom rule for that site.
- **Small.** About 45 MB of RAM in Docker, a single SQLite file, no other services.

## Quick start

```sh
git clone https://github.com/OWNER/unabridged.git
cd unabridged
PUBLIC_URL=http://192.168.1.10:8080 docker compose up -d --build
```

Open `http://localhost:8080`, select **Add feed**, paste a site or feed URL, then copy the address into your reader.

`compose.yml` only listens on `127.0.0.1`. Change the `ports` line if your reader runs on another machine.

## Move from FiveFilters Full-Text RSS

1. Export OPML from your feed reader.
2. In Unabridged, select **Import** and load the file. Each `…/makefulltextfeed.php?url=…` address, from any host,
   becomes its source feed with the same `max`, `links`, `exc` and `summary` options.
3. Copy the new `/f/…` addresses into your reader.

Old `makefulltextfeed.php` and `extract.php` URLs keep working, so you can switch one feed at a time.

## Configuration

Set these as environment variables.

| Variable                                  | Default                    | Purpose                                                                                                                    |
| ----------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                              | browser address            | Base of every feed address in the UI, like `https://fulltext.example.com`. Set it, so a domain or port change is one edit. |
| `API_KEY`                                 | empty                      | When set, feed URLs need `?key=…` and the dashboard asks for the key.                                                      |
| `PORT`                                    | `8080`                     | Port to listen on.                                                                                                         |
| `DATA_DIR`                                | `./data`                   | Database, site rules and custom rules. Mount it as a volume.                                                               |
| `USER_AGENT`                              | `Unabridged/<version> (…)` | User agent for every request. Per site, use `http_header(user-agent): …` in a custom rule.                                 |
| `RESPONSE_BUDGET_MS`                      | `12000`                    | Answer the reader after this time; slower articles finish in the background.                                               |
| `PER_HOST_DELAY_MS`                       | `1000`                     | Minimum time between two requests to one site.                                                                             |
| `CONCURRENCY`                             | `4`                        | Page fetches at the same time, across all sites.                                                                           |
| `DEFAULT_MAX_ITEMS` / `MAX_ITEMS_LIMIT`   | `10` / `100`               | Items per feed, and the highest value allowed.                                                                             |
| `SERVE_STALE`                             | `true`                     | Serve the last good copy when a source feed fails.                                                                         |
| `SITE_CONFIG_UPDATE_HOURS`                | `24`                       | How often to download the standard rules. `0` turns updates off.                                                           |
| `ARTICLE_TTL_DAYS` / `LOG_RETENTION_DAYS` | `30` / `30`                | How long to keep cached articles and fetch history.                                                                        |

## Feed addresses

| Address                       | Returns                                                    |
| ----------------------------- | ---------------------------------------------------------- |
| `/f/<slug>`                   | RSS 2.0 with the full text in `content:encoded`            |
| `/f/<slug>.json`              | [JSON Feed](https://www.jsonfeed.org/)                     |
| `/makefulltextfeed.php?url=…` | Full-Text RSS compatible. Registers the feed on first use. |
| `/extract?url=…`              | One article as JSON                                        |

## How extraction works

1. Apply the site rule for the article's host. Custom rules win over the
   [ftr-site-config](https://github.com/fivefilters/ftr-site-config) rules, which update every day.
2. If no rule matches, or it finds too little, use [Mozilla Readability](https://github.com/mozilla/readability), then
   the page's JSON-LD `articleBody`.
3. If the result is much shorter than the feed's own text, use the feed's text.

Unabridged does not run JavaScript, so pages that need it to show the article fall back to the feed's text. YouTube
items use the feed's description and an embedded player.

## Security

Unabridged fetches any URL it is given, including addresses on your network. Run it on a trusted network or behind a
reverse proxy, and set `API_KEY` if other people can reach it.

## Development

Needs Node 24 and pnpm (the version is in `package.json`).

```sh
pnpm install          # also installs the git hooks
pnpm dev              # API on :8080, restarts on change
pnpm dev:web          # UI on :5173, proxies the API
pnpm run check        # format, lint, types and tests, like CI
pnpm build            # dist/web and the bundled dist/server/index.js
```

Tools: [oxlint](https://oxc.rs/docs/guide/usage/linter), [oxfmt](https://oxc.rs/docs/guide/usage/formatter),
[lefthook](https://lefthook.dev/) for git hooks, and the Node test runner.

### Releases

Push a tag `vX.Y.Z` that matches `version` in `package.json`. The release workflow runs the checks, publishes
`ghcr.io/OWNER/unabridged` for amd64 and arm64, and creates a GitHub release with generated notes.

## Credits

- Site rules: [fivefilters/ftr-site-config](https://github.com/fivefilters/ftr-site-config) (public domain)
- Fallback extraction: [Mozilla Readability](https://github.com/mozilla/readability) (Apache 2.0)
- Rule format: [FiveFilters site patterns](https://help.fivefilters.org/full-text-rss/site-patterns.html)

## License

[MIT](LICENSE)

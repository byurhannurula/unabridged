<p align="center">
  <img src="assets/logo.svg" alt="" width="120" height="120">
</p>

<h1 align="center">Unabridged</h1>

<p align="center">
  <strong>Self-hosted full-text RSS for any feed reader.</strong><br>
  Summary feeds in, whole articles out. YouTube channels, GitHub repos and plain pages too.
</p>

<p align="center">
  <a href="https://github.com/byurhannurula/unabridged/actions/workflows/ci.yml"><img src="https://github.com/byurhannurula/unabridged/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/byurhannurula/unabridged/pkgs/container/unabridged"><img src="https://img.shields.io/badge/image-ghcr.io-C2410C" alt="Container image on GHCR"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-C2410C" alt="MIT license"></a>
</p>

Unabridged turns summary-only feeds into feeds with the whole article, for FreshRSS, Miniflux, NetNewsWire, Feedly and
other readers.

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
- **Reddit.** Follow a subreddit (hot, new or top of the week), a user, or a keyword search, site-wide or in one
  subreddit. Type `r/name` or paste a Reddit search address. Link posts get the shared article in full, plus a link to
  the comments.
- **Alerts.** Get a message on ntfy, Gotify, Discord, Slack or any webhook when a feed keeps failing, and again when
  it works. Each feed page shows how often it worked in the last 7 days, the average fetch time and the failures in a
  row.
- **Safe by default.** It does not fetch addresses inside your network, so a pasted URL cannot reach your router or
  other containers. You can allow single hosts.
- **Light on your reader.** Feeds are gzip-compressed, and a reader that asks again gets `304 Not Modified` when
  nothing changed.
- **Filters per feed.** Keep or drop items by keyword or age, before any page is fetched.
- **OPML in and out.** Import your reader's OPML; each feed is checked, and you get the same file back with the
  working feeds pointing to Unabridged. Export all feeds as OPML at any time.
- **A rule editor.** Test how one page is extracted, step by step, then save a custom rule for that site.
- **Rule tests.** Run a rule's own `test_url` and `test_contains` checks from the Site rules page.
- **More than HTML.** Links to images, audio, video and PDFs become a player or a link. A lead image is added when
  the article has none, and every item carries a `media:thumbnail` for readers that show thumbnails.
- **Small.** About 45 MB of RAM in Docker, a single SQLite file, no other services.

## Quick start

```sh
mkdir unabridged && cd unabridged
curl -fsSLO https://raw.githubusercontent.com/byurhannurula/unabridged/main/compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/byurhannurula/unabridged/main/.env.example
# Edit .env: at least PUBLIC_URL, the address your reader uses to reach this service.
docker compose up -d
```

Open `http://localhost:8080`, select **Add feed**, paste a site, feed or YouTube channel, then copy the address into
your reader.

Docker Compose reads `.env` for its own settings (host port, bind address, image version) and passes every variable in
it to the app, so any setting from the table below can go there. By default the service only listens on `127.0.0.1`;
set `UNABRIDGED_BIND=0.0.0.0` if your reader runs on another machine.

To keep the data in a folder next to `compose.yml` instead of a Docker volume, use `./unabridged-data:/data`. The
container gives the folder to user `1000` on start. Set `PUID` and `PGID` to use another owner, for example the same as
your FreshRSS container.

To run without Compose:

```sh
docker run -d --name unabridged -p 127.0.0.1:8080:8080 -v unabridged-data:/data \
  -e PUBLIC_URL=http://localhost:8080 ghcr.io/byurhannurula/unabridged:latest
```

To build from a checkout: `docker compose -f compose.yml -f compose.dev.yml up -d --build`.

## Move your feeds over

This works for plain feed addresses and for old FiveFilters Full-Text RSS addresses.

1. Export OPML from your feed reader.
2. In Unabridged, select **Import** and load the file. Each `…/makefulltextfeed.php?url=…` address, from any host,
   becomes its source feed with the same `max`, `links`, `exc` and `summary` options.
3. Unabridged loads each new feed once. A feed that does not load is not added. A feed that already has the full text
   is left out too, because it does not need Unabridged. You can turn both checks off.
4. Select **Download changed OPML**. It is your file, with the same folders and names, and every added feed points to
   its `/f/…` address. Failed feeds keep their old address.
5. Import that file into your reader, then remove the old subscriptions there, or each feed shows twice.

**Export OPML** on the Feeds page gives a file with every Unabridged feed.

Old `makefulltextfeed.php` and `extract.php` URLs keep working, so you can switch one feed at a time.

## FreshRSS 1.31 and other readers that block private addresses

FreshRSS 1.31 and newer refuse feeds on private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`). If
Unabridged runs on your LAN, the feed turns red and the FreshRSS log says `URL is not allowed to be resolved`. Allow
only the Unabridged address on the FreshRSS container:

```yaml
environment:
  - INTERNAL_HOST_ALLOWLIST=fulltext.example.com:443 # or unabridged:8080 on a shared Docker network
```

Separate more entries with spaces. Do not use `*` or a whole range, because that turns the protection off.

## Configuration

Set these in `.env` (see `.env.example`) or as environment variables.

| Compose only         | Default     | Purpose                      |
| -------------------- | ----------- | ---------------------------- |
| `UNABRIDGED_BIND`    | `127.0.0.1` | Host interface to listen on. |
| `UNABRIDGED_PORT`    | `8080`      | Host port.                   |
| `UNABRIDGED_VERSION` | `latest`    | Image tag to run.            |
| `UNABRIDGED_MEMORY`  | `256m`      | Container memory limit.      |

App settings:

| Variable                                  | Default                    | Purpose                                                                                                                       |
| ----------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                              | browser address            | Base of every feed address in the UI, like `https://fulltext.example.com`. Set it, so a domain or port change is one edit.    |
| `API_KEY`                                 | empty                      | When set, feed URLs need `?key=…` and the dashboard asks for the key.                                                         |
| `PORT`                                    | `8080`                     | Port to listen on.                                                                                                            |
| `PUID` / `PGID`                           | `1000` / `1000`            | Owner of the data folder. The app runs as this user.                                                                          |
| `DATA_DIR`                                | `./data`                   | Database, site rules and custom rules. Mount it as a volume.                                                                  |
| `USER_AGENT`                              | `Unabridged/<version> (…)` | User agent for every request. Per site, use `http_header(user-agent): …` in a custom rule.                                    |
| `RESPONSE_BUDGET_MS`                      | `12000`                    | Answer the reader after this time; slower articles finish in the background.                                                  |
| `PER_HOST_DELAY_MS`                       | `1000`                     | Minimum time between two requests to one site.                                                                                |
| `CONCURRENCY`                             | `4`                        | Page fetches at the same time, across all sites.                                                                              |
| `DEFAULT_MAX_ITEMS` / `MAX_ITEMS_LIMIT`   | `10` / `100`               | Items per feed, and the highest value allowed.                                                                                |
| `FEED_FULL_TEXT_WORDS`                    | `300`                      | Items whose feed text has at least this many words are used as they are, and their pages are not fetched. `0` always fetches. |
| `SERVE_STALE`                             | `true`                     | Serve the last good copy when a source feed fails.                                                                            |
| `SITE_CONFIG_UPDATE_HOURS`                | `24`                       | How often to download the standard rules. `0` turns updates off.                                                              |
| `ARTICLE_TTL_DAYS` / `LOG_RETENTION_DAYS` | `30` / `30`                | How long to keep cached articles and fetch history.                                                                           |
| `ALLOW_PRIVATE_HOSTS`                     | empty                      | Hosts that may point to private addresses, like `rss.home.lan 192.168.1.20`. `*` allows all.                                  |
| `NOTIFY_URL`                              | empty                      | Send an alert here when a feed keeps failing, and again when it works. An ntfy topic URL or any webhook.                      |
| `NOTIFY_FORMAT`                           | `json`                     | `ntfy` for ntfy. `json` works with Gotify, Discord, Slack and your own scripts.                                               |
| `NOTIFY_TOKEN`                            | empty                      | Sent as `Authorization: Bearer …`, for a protected ntfy topic.                                                                |
| `NOTIFY_AFTER_FAILURES`                   | `3`                        | Failed fetches in a row before the alert.                                                                                     |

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

## Alerts

You can get a message when a feed fails 3 times in a row, and one when it works again. Set it up on the **Settings**
page: pick the service, paste the address, and send a test alert before you save. Values saved there win over the
environment variables below. **Use environment variables** removes them again.

To use environment variables instead, for [ntfy](https://ntfy.sh):

```sh
NOTIFY_URL=https://ntfy.sh/your-secret-topic
NOTIFY_FORMAT=ntfy
```

For [Gotify](https://gotify.net), create an application in Gotify and use its token. The default `json` format is
correct:

```sh
NOTIFY_URL=https://gotify.example.com/message?token=YOUR_APP_TOKEN
```

The `json` format also works for Discord and Slack webhooks. It sends `title`, `message`, `priority`, `event`, `link`
and `feed`, so your own scripts can read it too. Set `PUBLIC_URL`, and the alert links to the feed's page.

## Security

Unabridged does not fetch private addresses: loopback, `10.x`, `172.16-31.x`, `192.168.x`, link-local (with cloud
metadata) and the IPv6 forms of these. It checks every redirect too. To fetch a feed inside your network, add its host to
`ALLOW_PRIVATE_HOSTS`. The hosts in `NITTER_URL` and `RSSHUB_URL` are allowed without this.

Set `API_KEY` if other people can reach the server. Without it, anyone who can reach it can use it.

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

```sh
scripts/release.sh patch      # or minor, major, or an exact version like 1.3.0-rc.1
scripts/release.sh minor --dry-run   # run every step except the push, then undo
```

The script checks that `main` is clean and up to date, runs all checks, the build and a local image build, bumps
`package.json`, commits, tags `vX.Y.Z`, and asks before it pushes. `--yes` skips the question. The pushed tag starts
the release workflow, which:

1. Checks that the tag matches `package.json`, and runs all checks and the build.
2. Publishes `ghcr.io/byurhannurula/unabridged` for linux/amd64 and linux/arm64, tagged `X.Y.Z`, `X.Y` and `latest`
   (a tag with a suffix, like `v1.3.0-rc.1`, gets no `latest`).
3. Signs the image with cosign (keyless) and attaches provenance and an SBOM.
4. Creates a GitHub release with generated notes and the pull command.

## Credits

- Site rules: [fivefilters/ftr-site-config](https://github.com/fivefilters/ftr-site-config) (public domain)
- Fallback extraction: [Mozilla Readability](https://github.com/mozilla/readability) (Apache 2.0)
- Rule format: [FiveFilters site patterns](https://help.fivefilters.org/full-text-rss/site-patterns.html)

## License

[MIT](LICENSE)

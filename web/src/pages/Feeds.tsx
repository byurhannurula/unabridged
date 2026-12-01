import { useMemo, useState, type FormEvent } from 'react';
import { api, fullTextUrl, useResource, type FeedSummary, type LinkMode } from '../api.ts';
import { CopyField, Drawer, Empty, Notice, RelTime, Ribbon, StatusBadge } from '../components/ui.tsx';
import { Link, navigate } from '../router.tsx';

export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function needsAttention(feed: FeedSummary): boolean {
  return feed.last_status !== 'ok' || feed.articles.failed > 0;
}

function Summary({ feeds }: { feeds: FeedSummary[] }) {
  const failing = feeds.filter((f) => f.last_status === 'error');
  const stale = feeds.filter((f) => f.last_status === 'stale');
  const healthy = feeds.length - failing.length - stale.length;
  return (
    <p className="lede">
      <strong>
        {healthy} of {feeds.length} feeds are healthy.
      </strong>{' '}
      {failing.length > 0 && (
        <>
          {failing.length === 1 ? 'One feed is failing' : `${failing.length} feeds are failing`}:{' '}
          {failing.slice(0, 3).map((f, i) => (
            <span key={f.id}>
              {i > 0 && ', '}
              <Link href={`/feeds/${f.id}`}>{f.title ?? host(f.url)}</Link>
            </span>
          ))}
          {failing.length > 3 && ` and ${failing.length - 3} more`}.{' '}
        </>
      )}
      {stale.length > 0 &&
        `${stale.length === 1 ? 'One feed is' : `${stale.length} feeds are`} served from the last good copy, so readers still get articles.`}
      {failing.length === 0 && stale.length === 0 && 'Every feed loaded on its last fetch.'}
    </p>
  );
}

type Filter = 'all' | 'problems';

export function Feeds() {
  const { data, error, reload } = useResource<FeedSummary[]>('/feeds', 15_000);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((f) => {
      if (filter === 'problems' && !needsAttention(f)) return false;
      return !q || (f.title ?? '').toLowerCase().includes(q) || f.url.toLowerCase().includes(q);
    });
  }, [data, filter, query]);

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Feeds</h1>
          {data && data.length > 0 && <Summary feeds={data} />}
        </div>
        <button type="button" className="button button-primary" onClick={() => setAdding(true)}>
          Add feed
        </button>
      </header>

      <Notice tone="error">{error}</Notice>

      {data && data.length > 0 && (
        <div className="toolbar">
          <fieldset className="segmented">
            <legend className="sr-only">Filter feeds</legend>
            <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              All {data.length}
            </button>
            <button type="button" aria-pressed={filter === 'problems'} onClick={() => setFilter('problems')}>
              Needs attention {data.filter(needsAttention).length}
            </button>
          </fieldset>
          <input
            className="search"
            type="search"
            placeholder="Search feeds"
            aria-label="Search feeds"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}

      {data && data.length === 0 && (
        <Empty title="No feeds yet">
          <p>
            Add a feed here, or point your feed reader at <code>/makefulltextfeed.php?url=…</code>. Every feed a reader
            asks for shows up in this list on its own.
          </p>
          <button type="button" className="button button-primary" onClick={() => setAdding(true)}>
            Add feed
          </button>
        </Empty>
      )}

      {visible.length > 0 && (
        <ul className="feed-list">
          {visible.map((feed) => (
            <li key={feed.id} className={`feed-row feed-row-${feed.last_status}`}>
              <Link className="feed-link" href={`/feeds/${feed.id}`}>
                <span className="feed-name">{feed.title ?? host(feed.url)}</span>
                <span className="feed-host">{host(feed.site_url ?? feed.url)}</span>
              </Link>
              <StatusBadge status={feed.last_status} />
              <Ribbon ticks={feed.recent} />
              <span className="feed-counts">
                <span>{feed.articles.ok} full</span>
                {feed.articles.failed > 0 && <span className="text-error">{feed.articles.failed} fell back</span>}
              </span>
              <span className="feed-time">
                <RelTime at={feed.last_fetch_at} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && data.length > 0 && visible.length === 0 && <Empty title="No feeds match this filter" />}

      <AddFeed
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(feed) => {
          reload();
          navigate(`/feeds/${feed.id}`);
        }}
      />
    </section>
  );
}

function AddFeed({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (feed: FeedSummary) => void;
}) {
  const [url, setUrl] = useState('');
  const [max, setMax] = useState(10);
  const [links, setLinks] = useState<LinkMode>('preserve');
  const [exclude, setExclude] = useState(false);
  const [summary, setSummary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = { max, links, exclude, summary };
  const address = url.trim() ? fullTextUrl({ url: url.trim(), options }) : '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const feed = await api<FeedSummary>('/feeds', { method: 'POST', json: { url: url.trim(), ...options } });
      onClose();
      setUrl('');
      onAdded(feed);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title="Add feed">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">Feed or web page address</span>
          <input
            type="url"
            required
            placeholder="https://example.com/feed.xml"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span className="field-label">Articles per fetch</span>
            <input type="number" min={1} max={100} value={max} onChange={(e) => setMax(Number(e.target.value) || 10)} />
          </label>
          <label className="field">
            <span className="field-label">Links in articles</span>
            <select value={links} onChange={(e) => setLinks(e.target.value as LinkMode)}>
              <option value="preserve">Keep links</option>
              <option value="footnotes">Move to footnotes</option>
              <option value="remove">Remove links</option>
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={exclude} onChange={(e) => setExclude(e.target.checked)} />
          Leave out articles when full text cannot be found
        </label>
        <label className="check">
          <input type="checkbox" checked={summary} onChange={(e) => setSummary(e.target.checked)} />
          Keep the short excerpt as the item description
        </label>
        {address && <CopyField label="Address for your feed reader" value={address} />}
        <Notice tone="error">{error}</Notice>
        <div className="form-actions">
          <button type="submit" className="button button-primary" disabled={busy || !url.trim()}>
            {busy ? 'Fetching feed…' : 'Add and fetch'}
          </button>
        </div>
      </form>
    </Drawer>
  );
}

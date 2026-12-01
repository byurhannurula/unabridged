import { Bug, ExternalLink, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, useResource, type ArticleEntry, type FeedSummary, type FetchEntry } from '../api.ts';
import { FILTER_HELP, FilterFields, OutputFields } from '../components/FeedOptionsFields.tsx';
import {
  ArticleFrame,
  CopyField,
  Drawer,
  duration,
  Empty,
  Facts,
  MethodTag,
  Notice,
  RelTime,
  Ribbon,
  StatusBadge,
} from '../components/ui.tsx';
import { useAction } from '../hooks.ts';
import { Link, navigate } from '../router.tsx';

type Detail = { feed: FeedSummary; fetches: FetchEntry[]; articles: ArticleEntry[] };

const TRIGGER: Record<string, string> = { request: 'Feed reader', manual: 'Manual' };

export function FeedDetail({ id }: { id: string }) {
  const { data, error, reload } = useResource<Detail>(`/feeds/${id}`, 15_000);
  const [tab, setTab] = useState<'articles' | 'history' | 'settings'>('articles');
  const [openArticle, setOpenArticle] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const action = useAction();

  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <p className="page muted">Loading feed…</p>;
  const { feed, fetches, articles } = data;
  const failed = articles.filter((a) => a.status === 'failed').length;

  const fetchNow = () =>
    action.run('refresh', async () => {
      const r = await api<{ items: number }>(`/feeds/${id}/refresh`, { method: 'POST' });
      reload();
      return `Fetched ${r.items} articles.`;
    });
  const retryFailed = () =>
    action.run('retry', async () => {
      const r = await api<{ retried: number; ok: number }>(`/feeds/${id}/retry-failed`, { method: 'POST' });
      reload();
      return `Retried ${r.retried} articles: ${r.ok} now have full text.`;
    });

  return (
    <section className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Feeds</Link>
      </nav>
      <header className="page-head">
        <div className="feed-title-block">
          <h1>{feed.displayName}</h1>
          <p className="muted break">
            <a href={feed.url} target="_blank" rel="noreferrer">
              {feed.url}
            </a>
          </p>
        </div>
        <div className="actions">
          <button type="button" className="button" disabled={action.busy !== null} onClick={fetchNow}>
            <RefreshCw className={action.busy === 'refresh' ? 'spin' : undefined} aria-hidden />
            {action.busy === 'refresh' ? 'Fetching…' : 'Fetch now'}
          </button>
          {failed > 0 && (
            <button type="button" className="button" disabled={action.busy !== null} onClick={retryFailed}>
              <RotateCcw aria-hidden />
              {action.busy === 'retry' ? 'Retrying…' : `Retry ${failed} failed`}
            </button>
          )}
        </div>
      </header>

      <div className="health">
        <div className="health-status">
          <StatusBadge status={feed.last_status} />
          {feed.last_error && <p className="text-error">{feed.last_error}</p>}
          <Facts
            items={[
              ['Last fetch', <RelTime key="f" at={feed.last_fetch_at} />],
              ['Last success', <RelTime key="s" at={feed.last_success_at} />],
              ['Reader requests', feed.request_count],
              ['Full text', `${feed.articles.ok} of ${feed.articles.ok + feed.articles.failed}`],
            ]}
          />
        </div>
        <Ribbon ticks={feed.recent} size="large" />
      </div>

      <CopyField label="Address for your feed reader" value={feed.readerUrl} />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'articles'} onClick={() => setTab('articles')}>
          Articles {articles.length}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
          Fetch history {fetches.length}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'settings'} onClick={() => setTab('settings')}>
          Settings
        </button>
      </div>

      {tab === 'articles' && <ArticleTable articles={articles} onOpen={setOpenArticle} />}
      {tab === 'history' && <FetchTable fetches={fetches} />}
      {tab === 'settings' && <FeedSettings key={feed.id} feed={feed} onSaved={reload} />}

      <footer className="danger-zone">
        {confirmDelete ? (
          <p>
            Remove this feed and its history? A reader that still requests it adds it again.{' '}
            <button
              type="button"
              className="button button-danger"
              onClick={() =>
                action.run('delete', async () => {
                  await api(`/feeds/${id}`, { method: 'DELETE' });
                  navigate('/');
                })
              }
            >
              <Trash2 aria-hidden />
              Remove feed
            </button>{' '}
            <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </p>
        ) : (
          <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden />
            Remove feed…
          </button>
        )}
      </footer>

      <ArticleDrawer url={openArticle} onClose={() => setOpenArticle(null)} onChanged={reload} />
    </section>
  );
}

function ArticleTable({ articles, onOpen }: { articles: ArticleEntry[]; onOpen: (url: string) => void }) {
  if (articles.length === 0) {
    return (
      <Empty title="No articles yet">
        <p>Articles appear after the first fetch.</p>
      </Empty>
    );
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Article</th>
            <th scope="col">Result</th>
            <th scope="col" className="num">
              Words
            </th>
            <th scope="col" className="num">
              Time
            </th>
            <th scope="col">Fetched</th>
          </tr>
        </thead>
        <tbody>
          {articles.map((a) => (
            <tr key={a.url} className={a.status === 'failed' ? 'row-failed' : undefined}>
              <td>
                <button type="button" className="linklike" onClick={() => onOpen(a.url)}>
                  {a.title || a.url}
                </button>
                {a.error && <div className="text-error small">{a.error}</div>}
              </td>
              <td>
                <MethodTag method={a.method} />
              </td>
              <td className="num">{a.word_count.toLocaleString()}</td>
              <td className="num">{duration(a.duration_ms)}</td>
              <td>
                <RelTime at={a.fetched_at} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FetchTable({ fetches, showFeed = false }: { fetches: FetchEntry[]; showFeed?: boolean }) {
  if (fetches.length === 0) return <Empty title="No fetches yet" />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">When</th>
            {showFeed && <th scope="col">Feed</th>}
            <th scope="col">Result</th>
            <th scope="col">By</th>
            <th scope="col" className="num">
              Articles
            </th>
            <th scope="col" className="num">
              New
            </th>
            <th scope="col" className="num">
              Fell back
            </th>
            <th scope="col" className="num">
              Time
            </th>
          </tr>
        </thead>
        <tbody>
          {fetches.map((f) => (
            <tr key={f.id}>
              <td>
                <RelTime at={f.started_at} />
              </td>
              {showFeed && (
                <td>
                  <Link href={`/feeds/${f.feed_id}`}>{f.feed_title ?? f.feed_url}</Link>
                </td>
              )}
              <td>
                <StatusBadge status={f.status} />
                {f.error && <div className="text-error small">{f.error}</div>}
              </td>
              <td>{TRIGGER[f.trigger] ?? f.trigger}</td>
              <td className="num">{f.items_total}</td>
              <td className="num">{f.items_new}</td>
              <td className="num">{f.items_failed}</td>
              <td className="num">{duration(f.duration_ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ArticleDrawer({
  url,
  onClose,
  onChanged,
}: {
  url: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { data: article, reload } = useResource<ArticleEntry>(url ? `/article?url=${encodeURIComponent(url)}` : null);
  const action = useAction();

  const fetchAgain = () =>
    action.run('fetch', async () => {
      if (!article) return;
      await api('/article/retry', { method: 'POST', json: { url: article.url } });
      reload();
      onChanged();
    });

  return (
    <Drawer open={url !== null} onClose={onClose} title={article?.title ?? 'Article'}>
      {!article ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="article-view">
          <Facts
            items={[
              ['Result', <MethodTag key="m" method={article.method} />],
              ['Rule', article.rule_file ?? 'None'],
              ['Words', article.word_count.toLocaleString()],
              ['Attempts', article.attempts],
            ]}
          />
          <Notice tone="error">{article.error}</Notice>
          {article.status === 'failed' && article.next_retry_at && (
            <p className="muted">
              Next automatic retry <RelTime at={article.next_retry_at} />.
            </p>
          )}
          <div className="actions">
            <a className="button" href={article.url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              Open original
            </a>
            <Link className="button" href={`/test?url=${encodeURIComponent(article.url)}`}>
              <Bug aria-hidden />
              Debug extraction
            </Link>
            <button type="button" className="button" disabled={action.busy !== null} onClick={fetchAgain}>
              <RefreshCw className={action.busy ? 'spin' : undefined} aria-hidden />
              {action.busy ? 'Fetching…' : 'Fetch again'}
            </button>
          </div>
          {article.content ? (
            <ArticleFrame html={article.content} title={article.title ?? 'Article preview'} />
          ) : (
            <Empty title="No content stored" />
          )}
        </div>
      )}
    </Drawer>
  );
}

function FeedSettings({ feed, onSaved }: { feed: FeedSummary; onSaved: () => void }) {
  const [name, setName] = useState(feed.name ?? '');
  const [slug, setSlug] = useState(feed.slug);
  const [url, setUrl] = useState(feed.url);
  const [options, setOptions] = useState(feed.options);
  const action = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run('save', async () => {
      await api(`/feeds/${feed.id}`, { method: 'PATCH', json: { name, slug, url, ...options } });
      onSaved();
      return slug === feed.slug ? 'Saved.' : `Saved. Readers must now use /f/${slug}; the old address stops working.`;
    });
  };

  return (
    <form className="settings" onSubmit={submit}>
      <section className="settings-section" aria-labelledby="settings-feed">
        <div className="settings-intro">
          <h3 id="settings-feed">Feed</h3>
          <p>The name and address your reader sees, and the source they come from.</p>
        </div>
        <div className="form">
          <div className="field-row">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                value={name}
                placeholder={feed.title ?? 'Uses the feed’s own title'}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Address</span>
              <span className="prefix-input">
                <span aria-hidden="true">/f/</span>
                <input
                  value={slug}
                  pattern="[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?"
                  onChange={(e) => setSlug(e.target.value.toLowerCase())}
                  aria-describedby="slug-help"
                />
              </span>
            </label>
          </div>
          <span id="slug-help" className="small muted">
            Address: lower-case letters, digits and dashes. Changing it breaks the old address in your reader.
          </span>
          <label className="field">
            <span className="field-label">Source feed</span>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-describedby="source-help"
            />
            <span id="source-help" className="small muted">
              Change this when the site moves its feed. Your reader keeps the same address.
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section" aria-labelledby="settings-output">
        <div className="settings-intro">
          <h3 id="settings-output">Output</h3>
          <p>How many items each fetch returns, and what happens to links and to articles without full text.</p>
        </div>
        <div className="form">
          <OutputFields value={options} onChange={setOptions} />
        </div>
      </section>

      <section className="settings-section" aria-labelledby="settings-filters">
        <div className="settings-intro">
          <h3 id="settings-filters">Filters</h3>
          <p>{FILTER_HELP} Filtered items are never fetched.</p>
        </div>
        <div className="form">
          <FilterFields value={options} onChange={setOptions} />
        </div>
      </section>

      <div className="settings-footer">
        <button type="submit" className="button button-primary" disabled={action.busy !== null}>
          <Save aria-hidden />
          {action.busy ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </form>
  );
}

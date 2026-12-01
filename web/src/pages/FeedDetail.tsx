import { Bug, ExternalLink, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { api, useResource, type ArticleEntry, type FeedSummary, type FetchEntry } from '../api.ts';
import { FeedSettings } from '../components/FeedSettings.tsx';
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

function successRate({ fetches7d, failures7d }: FeedSummary['health']): string {
  if (fetches7d === 0) return '–';
  const worked = fetches7d - failures7d;
  return `${Math.round((worked / fetches7d) * 100)}% (${worked} of ${fetches7d})`;
}

const TRIGGER: Record<string, string> = { request: 'Feed reader', manual: 'Manual' };

const TABS = ['articles', 'history', 'settings'] as const;
type Tab = (typeof TABS)[number];

/** ArrowLeft/Right wrap, Home/End jump; the tab follows focus. */
function nextTab(current: Tab, key: string): Tab | null {
  const at = TABS.indexOf(current);
  if (key === 'ArrowRight') return TABS[(at + 1) % TABS.length];
  if (key === 'ArrowLeft') return TABS[(at - 1 + TABS.length) % TABS.length];
  if (key === 'Home') return TABS[0];
  if (key === 'End') return TABS[TABS.length - 1];
  return null;
}

export function FeedDetail({ id }: { id: string }) {
  const { data, error, reload } = useResource<Detail>(`/feeds/${id}`, 15_000);
  const [tab, setTab] = useState<Tab>('articles');
  const tabsId = useId();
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
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextTab(tab, event.key);
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`${tabsId}-tab-${next}`)?.focus();
  };
  const tabProps = (name: Tab) => ({
    type: 'button' as const,
    role: 'tab',
    id: `${tabsId}-tab-${name}`,
    'aria-selected': tab === name,
    'aria-controls': `${tabsId}-panel-${name}`,
    tabIndex: tab === name ? 0 : -1,
    onClick: () => setTab(name),
    onKeyDown: onTabKey,
  });
  const panelProps = (name: Tab) => ({
    role: 'tabpanel',
    id: `${tabsId}-panel-${name}`,
    'aria-labelledby': `${tabsId}-tab-${name}`,
    hidden: tab !== name,
    tabIndex: 0,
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
              ['Worked, 7 days', successRate(feed.health)],
              ['Average fetch', feed.health.averageMs === null ? '–' : duration(feed.health.averageMs)],
              ['Failed in a row', feed.health.failingInRow],
            ]}
          />
        </div>
        <Ribbon ticks={feed.recent} size="large" />
      </div>

      <CopyField label="Address for your feed reader" value={feed.readerUrl} />

      <div className="tabs" role="tablist" aria-label="Feed details">
        <button {...tabProps('articles')}>Articles {articles.length}</button>
        <button {...tabProps('history')}>Fetch history {fetches.length}</button>
        <button {...tabProps('settings')}>Settings</button>
      </div>

      <div {...panelProps('articles')}>
        {tab === 'articles' && <ArticleTable articles={articles} onOpen={setOpenArticle} />}
      </div>
      <div {...panelProps('history')}>{tab === 'history' && <FetchTable fetches={fetches} />}</div>
      <div {...panelProps('settings')}>
        {tab === 'settings' && <FeedSettings key={feed.id} feed={feed} onSaved={reload} />}
      </div>

      <footer className="danger-zone">
        {confirmDelete ? (
          <p>
            Remove this feed and its history? A reader that still requests it gets an error, and the feed does not come
            back.{' '}
            <button
              type="button"
              className="button button-danger"
              disabled={action.busy !== null}
              onClick={() =>
                action.run('delete', async () => {
                  await api(`/feeds/${id}`, { method: 'DELETE' });
                  navigate('/');
                })
              }
            >
              <Trash2 aria-hidden />
              {action.busy === 'delete' ? 'Removing…' : 'Remove feed'}
            </button>{' '}
            <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </p>
        ) : (
          <button
            type="button"
            className="button button-quiet button-destructive"
            onClick={() => setConfirmDelete(true)}
          >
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

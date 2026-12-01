import { useState } from 'react';
import { api, fullTextUrl, useResource, type ArticleEntry, type FeedSummary, type FetchEntry } from '../api.ts';
import { ArticleFrame, CopyField, Drawer, duration, Empty, MethodTag, RelTime, Ribbon, StatusBadge } from '../components/ui.tsx';
import { Link, navigate } from '../router.tsx';

type Detail = { feed: FeedSummary; fetches: FetchEntry[]; articles: ArticleEntry[] };

const TRIGGER: Record<string, string> = { request: 'FreshRSS', manual: 'Manual' };

export function FeedDetail({ id }: { id: string }) {
  const { data, error, reload } = useResource<Detail>(`/feeds/${id}`, 15_000);
  const [tab, setTab] = useState<'articles' | 'history'>('articles');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openArticle, setOpenArticle] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (error) return <p className="alert page">{error}</p>;
  if (!data) return <p className="page muted">Loading feed…</p>;
  const { feed, fetches, articles } = data;
  const failed = articles.filter((a) => a.status === 'failed');

  const act = async (label: string, run: () => Promise<string>) => {
    setBusy(label);
    setNotice(null);
    try {
      setNotice(await run());
      await reload();
    } catch (caught) {
      setNotice((caught as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Feeds</Link>
      </nav>
      <header className="page-head">
        <div className="feed-title-block">
          <h1>{feed.title ?? feed.url}</h1>
          <p className="muted break">
            <a href={feed.url} target="_blank" rel="noreferrer">
              {feed.url}
            </a>
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => act('refresh', async () => `Fetched ${(await api<{ items: number }>(`/feeds/${id}/refresh`, { method: 'POST' })).items} articles.`)}
          >
            {busy === 'refresh' ? 'Fetching…' : 'Fetch now'}
          </button>
          {failed.length > 0 && (
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              onClick={() =>
                act('retry', async () => {
                  const r = await api<{ retried: number; ok: number }>(`/feeds/${id}/retry-failed`, { method: 'POST' });
                  return `Retried ${r.retried} articles: ${r.ok} now have full text.`;
                })
              }
            >
              {busy === 'retry' ? 'Retrying…' : `Retry ${failed.length} failed`}
            </button>
          )}
        </div>
      </header>

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <div className="health">
        <div className="health-status">
          <StatusBadge status={feed.last_status} />
          {feed.last_error && <p className="text-error">{feed.last_error}</p>}
          <dl className="facts">
            <div>
              <dt>Last fetch</dt>
              <dd>
                <RelTime at={feed.last_fetch_at} />
              </dd>
            </div>
            <div>
              <dt>Last success</dt>
              <dd>
                <RelTime at={feed.last_success_at} />
              </dd>
            </div>
            <div>
              <dt>FreshRSS requests</dt>
              <dd>{feed.request_count}</dd>
            </div>
            <div>
              <dt>Full text</dt>
              <dd>
                {feed.articles.ok} of {feed.articles.ok + feed.articles.failed}
              </dd>
            </div>
          </dl>
        </div>
        <Ribbon ticks={feed.recent} size="large" />
      </div>

      <CopyField label="Address for FreshRSS" value={fullTextUrl(feed)} />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'articles'} onClick={() => setTab('articles')}>
          Articles {articles.length}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
          Fetch history {fetches.length}
        </button>
      </div>

      {tab === 'articles' &&
        (articles.length === 0 ? (
          <Empty title="No articles yet">
            <p>Articles appear after the first fetch.</p>
          </Empty>
        ) : (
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
                      <button type="button" className="linklike" onClick={() => setOpenArticle(a.url)}>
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
        ))}

      {tab === 'history' && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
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
      )}

      <footer className="danger-zone">
        {confirmDelete ? (
          <p>
            Remove this feed and its history? FreshRSS will add it again on its next request.{' '}
            <button
              type="button"
              className="button button-danger"
              onClick={async () => {
                await api(`/feeds/${id}`, { method: 'DELETE' });
                navigate('/');
              }}
            >
              Remove feed
            </button>{' '}
            <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </p>
        ) : (
          <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(true)}>
            Remove feed…
          </button>
        )}
      </footer>

      <ArticleDrawer url={openArticle} onClose={() => setOpenArticle(null)} onChanged={reload} />
    </section>
  );
}

function ArticleDrawer({ url, onClose, onChanged }: { url: string | null; onClose: () => void; onChanged: () => void }) {
  const { data, reload } = useResource<ArticleEntry>(url ? `/article?url=${encodeURIComponent(url)}` : null);
  const [busy, setBusy] = useState(false);
  const article = data && data.url === url ? data : null;

  return (
    <Drawer open={url !== null} onClose={onClose} title={article?.title ?? 'Article'}>
      {!article ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="article-view">
          <dl className="facts">
            <div>
              <dt>Result</dt>
              <dd>
                <MethodTag method={article.method} />
              </dd>
            </div>
            <div>
              <dt>Rule</dt>
              <dd>{article.rule_file ?? 'None'}</dd>
            </div>
            <div>
              <dt>Words</dt>
              <dd>{article.word_count.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Attempts</dt>
              <dd>{article.attempts}</dd>
            </div>
          </dl>
          {article.error && <p className="alert">{article.error}</p>}
          {article.status === 'failed' && article.next_retry_at && (
            <p className="muted">
              Next automatic retry <RelTime at={article.next_retry_at} />.
            </p>
          )}
          <div className="actions">
            <a className="button" href={article.url} target="_blank" rel="noreferrer">
              Open original
            </a>
            <Link className="button" href={`/test?url=${encodeURIComponent(article.url)}`}>
              Debug extraction
            </Link>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api('/article/retry', { method: 'POST', json: { url: article.url } });
                  await reload();
                  onChanged();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Fetching…' : 'Fetch again'}
            </button>
          </div>
          {article.content ? <ArticleFrame html={article.content} title={article.title ?? 'Article preview'} /> : <Empty title="No content stored" />}
        </div>
      )}
    </Drawer>
  );
}

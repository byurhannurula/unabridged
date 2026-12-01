import { ArrowUpRight, Download, Plus, RefreshCw, Search, SlidersHorizontal, Trash2, Upload } from 'lucide-react';
import { useId, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  api,
  apiText,
  downloadText,
  useResource,
  type Candidate,
  type FeedOptions,
  type FeedSummary,
  type ImportResponse,
  type ImportResult,
} from '../api.ts';
import { FeedOptionsFields } from '../components/FeedOptionsFields.tsx';
import { FeedSettings } from '../components/FeedSettings.tsx';
import { PublicUrlNotice } from '../components/PublicUrlNotice.tsx';
import { RowMenu } from '../components/RowMenu.tsx';
import { CopyButton, Drawer, Empty, Notice, RelTime, Ribbon, StatusBadge } from '../components/ui.tsx';
import { useAction } from '../hooks.ts';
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
  const pending = feeds.filter((f) => f.last_status === 'pending');
  const healthy = feeds.length - failing.length - stale.length - pending.length;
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
              <Link href={`/feeds/${f.id}`}>{f.displayName}</Link>
            </span>
          ))}
          {failing.length > 3 && ` and ${failing.length - 3} more`}.{' '}
        </>
      )}
      {stale.length > 0 &&
        `${stale.length === 1 ? 'One feed is' : `${stale.length} feeds are`} served from the last good copy, so readers still get articles. `}
      {pending.length > 0 && `${pending.length} not fetched yet. `}
      {failing.length === 0 && stale.length === 0 && pending.length === 0 && 'Every feed loaded on its last fetch.'}
    </p>
  );
}

type Filter = 'all' | 'problems';
type Panel = 'add' | 'import' | null;

export function Feeds() {
  const { data, error, reload } = useResource<FeedSummary[]>('/feeds', 15_000);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<Panel>(null);
  const [editing, setEditing] = useState<FeedSummary | null>(null);
  const [removing, setRemoving] = useState<FeedSummary | null>(null);
  const rowAction = useAction();

  const fetchNow = (feed: FeedSummary) =>
    rowAction.run('fetch', async () => {
      const r = await api<{ items: number }>(`/feeds/${feed.id}/refresh`, { method: 'POST' });
      reload();
      return `Fetched ${feed.displayName}: ${r.items} articles.`;
    });

  const remove = (feed: FeedSummary) =>
    rowAction.run('remove', async () => {
      await api(`/feeds/${feed.id}`, { method: 'DELETE' });
      setRemoving(null);
      reload();
      return `Removed ${feed.displayName}.`;
    });

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((f) => {
      if (filter === 'problems' && !needsAttention(f)) return false;
      return !q || f.displayName.toLowerCase().includes(q) || f.url.toLowerCase().includes(q) || f.slug.includes(q);
    });
  }, [data, filter, query]);

  const allAddresses = (data ?? []).map((f) => `${f.displayName}\t${f.readerUrl}`).join('\n');

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Feeds</h1>
          {data && data.length > 0 && <Summary feeds={data} />}
        </div>
        <div className="actions">
          <button type="button" className="button" onClick={() => setPanel('import')}>
            <Upload aria-hidden />
            Import
          </button>
          <button type="button" className="button button-primary" onClick={() => setPanel('add')}>
            <Plus aria-hidden />
            Add feed
          </button>
        </div>
      </header>

      <PublicUrlNotice />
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
          <div className="actions">
            <input
              className="search"
              type="search"
              placeholder="Search feeds"
              aria-label="Search feeds"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <CopyButton value={allAddresses} label="Copy all addresses" />
            <button
              type="button"
              className="button"
              disabled={rowAction.busy !== null}
              onClick={() =>
                rowAction.run('export', async () => {
                  downloadText('unabridged.opml', await apiText('/feeds/export.opml'));
                })
              }
            >
              <Download aria-hidden />
              Export OPML
            </button>
          </div>
        </div>
      )}

      {data && data.length === 0 && (
        <Empty title="No feeds yet">
          <p>
            Add a feed, or import the OPML export from your feed reader. Old Full-Text RSS addresses in the file are
            converted for you.
          </p>
          <div className="actions center">
            <button type="button" className="button" onClick={() => setPanel('import')}>
              <Upload aria-hidden />
              Import OPML
            </button>
            <button type="button" className="button button-primary" onClick={() => setPanel('add')}>
              <Plus aria-hidden />
              Add feed
            </button>
          </div>
        </Empty>
      )}

      {visible.length > 0 && (
        <ul className="feed-list">
          {visible.map((feed) => (
            <li key={feed.id} className={`feed-row feed-row-${feed.last_status}`}>
              <Link className="feed-link" href={`/feeds/${feed.id}`}>
                <span className="feed-name">{feed.displayName}</span>
                <span className="feed-host">/f/{feed.slug}</span>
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
              <span className="feed-actions">
                <CopyButton value={feed.readerUrl} label="Copy address" className="button button-small" />
                <RowMenu
                  label={`More actions for ${feed.displayName}`}
                  items={[
                    { label: 'Fetch now', icon: RefreshCw, onSelect: () => fetchNow(feed) },
                    { label: 'Settings', icon: SlidersHorizontal, onSelect: () => setEditing(feed) },
                    { label: 'Open feed page', icon: ArrowUpRight, onSelect: () => navigate(`/feeds/${feed.id}`) },
                    { label: 'Remove…', icon: Trash2, destructive: true, onSelect: () => setRemoving(feed) },
                  ]}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && data.length > 0 && visible.length === 0 && <Empty title="No feeds match this filter" />}

      <AddFeed
        open={panel === 'add'}
        onClose={() => setPanel(null)}
        onAdded={(feed) => {
          reload();
          navigate(`/feeds/${feed.id}`);
        }}
      />
      <ImportFeeds open={panel === 'import'} onClose={() => setPanel(null)} onImported={reload} />
      <Drawer
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.displayName} settings` : 'Settings'}
      >
        {editing && (
          <FeedSettings
            key={editing.id}
            feed={editing}
            compact
            onSaved={() => {
              setEditing(null);
              reload();
            }}
          />
        )}
      </Drawer>
      <Drawer open={removing !== null} onClose={() => setRemoving(null)} title="Remove feed">
        {removing && (
          <div className="form">
            <p>
              Remove <strong>{removing.displayName}</strong> and its history? A reader that still requests{' '}
              <code>/f/{removing.slug}</code> gets an error, and the feed does not come back. To use it again, add it
              here.
            </p>
            <div className="drawer-footer">
              <button type="button" className="button button-quiet" onClick={() => setRemoving(null)}>
                Keep it
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={rowAction.busy !== null}
                onClick={() => remove(removing)}
              >
                <Trash2 aria-hidden />
                {rowAction.busy === 'remove' ? 'Removing…' : 'Remove feed'}
              </button>
            </div>
          </div>
        )}
      </Drawer>
    </section>
  );
}

const DEFAULT_OPTIONS: FeedOptions = {
  max: 10,
  links: 'preserve',
  exclude: false,
  summary: false,
  filters: { include: [], exclude: [], maxAgeDays: null },
};

function CandidateList({
  candidates,
  chosen,
  onChoose,
}: {
  candidates: Candidate[];
  chosen: string | null;
  onChoose: (candidate: Candidate) => void;
}) {
  return (
    <fieldset className="candidates">
      <legend className="field-label">Choose what to follow</legend>
      {candidates.map((c) => (
        <label key={`${c.kind}:${c.url}`} className={c.error ? 'candidate candidate-failed' : 'candidate'}>
          <input
            type="radio"
            name="candidate"
            checked={chosen === c.url}
            disabled={Boolean(c.error)}
            onChange={() => onChoose(c)}
          />
          <span>
            <strong>{c.label}</strong>
            {c.title && `: ${c.title}`}
            {c.items !== null && c.kind !== 'page' && <span className="muted"> ({c.items} items now)</span>}
            {c.error && <span className="text-error"> {c.error}</span>}
          </span>
          <span className="candidate-url">{c.url}</span>
        </label>
      ))}
    </fieldset>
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
  const [input, setInput] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const action = useAction();
  const helpId = useId();

  const reset = () => {
    setInput('');
    setCandidates(null);
    setChosen(null);
    setName('');
    setOptions(DEFAULT_OPTIONS);
  };

  const choose = (candidate: Candidate) => {
    setChosen(candidate.url);
    if (candidate.title && !name) setName(candidate.title);
  };

  const find = (event: FormEvent) => {
    event.preventDefault();
    void action.run('find', async () => {
      const found = await api<Candidate[]>('/feeds/resolve', { method: 'POST', json: { url: input.trim() } });
      setCandidates(found);
      const first = found.find((c) => !c.error);
      setChosen(first?.url ?? null);
      if (first?.title) setName(first.title);
      if (!first) return;
      return found.filter((c) => !c.error).length > 1 ? 'Found more than one source. Pick one.' : undefined;
    });
  };

  const add = () =>
    action.run('add', async () => {
      if (!chosen) return;
      const feed = await api<FeedSummary>('/feeds', {
        method: 'POST',
        json: { url: chosen, name, title: candidates?.find((c) => c.url === chosen)?.title ?? null, ...options },
      });
      onClose();
      reset();
      onAdded(feed);
    });

  return (
    <Drawer open={open} onClose={onClose} title="Add feed">
      <form className="form" onSubmit={find}>
        <label className="field">
          <span className="field-label">Site, feed or profile</span>
          <div className="copy-row">
            <input
              type="text"
              inputMode="url"
              autoCapitalize="off"
              spellCheck={false}
              required
              aria-describedby={helpId}
              placeholder="https://www.youtube.com/@channel or r/selfhosted"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setCandidates(null);
              }}
            />
            <button type="submit" className="button" disabled={action.busy !== null || !input.trim()}>
              <Search aria-hidden />
              {action.busy === 'find' ? 'Looking…' : 'Find feeds'}
            </button>
          </div>
          <span id={helpId} className="small muted">
            Also YouTube, GitHub, Reddit (r/name, u/name or a search address), Bluesky and Medium.
          </span>
        </label>
      </form>

      {candidates && (
        <div className="form">
          <CandidateList candidates={candidates} chosen={chosen} onChoose={choose} />
          <label className="field">
            <span className="field-label">Name</span>
            <input placeholder="Uses the feed’s own title" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <FeedOptionsFields value={options} onChange={setOptions} />
        </div>
      )}

      {candidates && (
        <div className="drawer-footer">
          <button
            type="button"
            className="button button-primary"
            disabled={action.busy !== null || !chosen}
            onClick={add}
          >
            <Plus aria-hidden />
            {action.busy === 'add' ? 'Fetching feed…' : 'Add and fetch'}
          </button>
        </div>
      )}
    </Drawer>
  );
}

const IMPORT_LABEL: Record<ImportResult['status'], string> = {
  added: 'Added',
  exists: 'Already here',
  skipped: 'Skipped, already an Unabridged address',
  failed: 'Not added: the feed did not load. The file keeps the old address.',
  'full-text': 'Not added: the feed already has the full text. The file points at the feed itself.',
};

function ImportFeeds({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const [opml, setOpml] = useState('');
  const [check, setCheck] = useState(true);
  const [keepFullText, setKeepFullText] = useState(true);
  const [imported, setImported] = useState<ImportResponse | null>(null);
  const action = useAction();
  const checkId = useId();

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) setOpml(await file.text());
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run('import', async () => {
      const response = await api<ImportResponse>('/feeds/import', {
        method: 'POST',
        json: { opml, check, keepFullText },
      });
      setImported(response);
      onImported();
      const { results } = response;
      const count = (status: ImportResult['status']) => results.filter((r) => r.status === status).length;
      const failed = count('failed');
      return `Added ${count('added')} of ${results.length} feeds.${failed ? ` ${failed} did not load and were not added.` : ''}`;
    });
  };

  const results = imported?.results ?? [];

  return (
    <Drawer open={open} onClose={onClose} title="Import feeds">
      <form id="import-form" className="form" onSubmit={submit}>
        <p className="muted">
          Load the OPML export of your feed reader. Each feed is added here, and you get the same file back with the
          addresses changed to Unabridged, to import into your reader again. Addresses like{' '}
          <code>…/makefulltextfeed.php?url=…</code> from any Full-Text RSS server become their source feed.
        </p>
        <label className="field">
          <span className="field-label">OPML file</span>
          <input type="file" accept=".opml,.xml,text/xml,text/x-opml" onChange={readFile} />
        </label>
        <label className="field">
          <span className="field-label">Or paste the OPML</span>
          <textarea rows={6} value={opml} onChange={(e) => setOpml(e.target.value)} spellCheck={false} />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={check}
            onChange={(e) => setCheck(e.target.checked)}
            aria-describedby={checkId}
          />
          Load each new feed first, and add only the ones that work
        </label>
        <span id={checkId} className="small muted">
          This takes longer, about one second per site. A feed that fails keeps its old address in the file.
        </span>
        <label className="check">
          <input
            type="checkbox"
            checked={keepFullText}
            disabled={!check}
            onChange={(e) => setKeepFullText(e.target.checked)}
          />
          Leave out feeds that already have the full text
        </label>
      </form>
      {results.length > 0 && (
        <div className="table-wrap import-results">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Feed</th>
                <th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.source}>
                  <td>
                    <strong>{r.title ?? host(r.source)}</strong>
                    <div className="small muted break">{r.source}</div>
                  </td>
                  <td>
                    <span className={r.status === 'failed' ? 'text-error' : undefined}>{IMPORT_LABEL[r.status]}</span>
                    {r.error && <div className="small muted break">{r.error}</div>}
                    {r.slug && <div className="small muted">/f/{r.slug}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {imported && (
        <p className="muted small">
          Next: download the changed file and import it into your reader. Then remove the old subscriptions there, or
          your reader shows each feed twice.
        </p>
      )}
      <div className="drawer-footer">
        {imported && (
          <button type="button" className="button" onClick={() => downloadText('feeds-unabridged.opml', imported.opml)}>
            <Download aria-hidden />
            Download changed OPML
          </button>
        )}
        <button
          type="submit"
          form="import-form"
          className="button button-primary"
          disabled={action.busy !== null || !opml.trim()}
        >
          <Upload aria-hidden />
          {action.busy ? (check ? 'Checking feeds…' : 'Importing…') : 'Import feeds'}
        </button>
      </div>
    </Drawer>
  );
}

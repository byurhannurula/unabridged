import { useResource, type FetchEntry, type Stats } from '../api.ts';
import { duration, Empty, RelTime, StatusBadge } from '../components/ui.tsx';
import { Link } from '../router.tsx';

function mb(bytes: number): string {
  return `${Math.round(bytes / 1_048_576)} MB`;
}

function uptime(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  if (hours >= 1) return `${hours} h`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}

export function Activity() {
  const { data } = useResource<FetchEntry[]>('/fetches', 10_000);
  const { data: stats } = useResource<Stats>('/stats', 10_000);
  const a = stats?.articles24h;

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Activity</h1>
          {stats && (
            <p className="lede">
              In the last 24 hours: {stats.fetches24h.total} feed fetches, {stats.fetches24h.error ?? 0} failed. {a?.total ?? 0} new articles:{' '}
              {a?.siteconfig ?? 0} by site rule, {a?.readability ?? 0} auto-detected, {a?.feed ?? 0} from feed text, {a?.failed ?? 0} failed.
            </p>
          )}
        </div>
      </header>

      {stats && (
        <dl className="facts facts-wide">
          <div>
            <dt>Memory</dt>
            <dd>{mb(stats.memory.rss)}</dd>
          </div>
          <div>
            <dt>Uptime</dt>
            <dd>{uptime(stats.uptimeMs)}</dd>
          </div>
          <div>
            <dt>Site rules</dt>
            <dd>
              {stats.rules.files.toLocaleString()} standard, {stats.rules.customFiles} custom
            </dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd>{stats.version}</dd>
          </div>
        </dl>
      )}

      {data && data.length === 0 && <Empty title="No fetches yet" />}
      {data && data.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Feed</th>
                <th scope="col">Result</th>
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
              {data.map((f) => (
                <tr key={f.id}>
                  <td>
                    <RelTime at={f.started_at} />
                  </td>
                  <td>
                    <Link href={`/feeds/${f.feed_id}`}>{f.feed_title ?? f.feed_url}</Link>
                  </td>
                  <td>
                    <StatusBadge status={f.status} />
                    {f.error && <div className="text-error small">{f.error}</div>}
                  </td>
                  <td className="num">{f.items_new}</td>
                  <td className="num">{f.items_failed}</td>
                  <td className="num">{duration(f.duration_ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

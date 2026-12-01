import { BellRing } from 'lucide-react';
import { api, useResource, type FetchEntry, type Stats } from '../api.ts';
import { Facts } from '../components/ui.tsx';
import { useAction } from '../hooks.ts';
import { FetchTable } from './FeedDetail.tsx';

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
  const action = useAction();
  const testAlert = () =>
    action.run('alert', async () => {
      await api('/alerts/test', { method: 'POST' });
      return 'Test alert sent. Check your phone or channel.';
    });

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Activity</h1>
          {stats && (
            <p className="lede">
              In the last 24 hours: {stats.fetches24h.total} feed fetches, {stats.fetches24h.error ?? 0} failed.{' '}
              {a?.total ?? 0} new articles: {a?.siteconfig ?? 0} by site rule, {a?.readability ?? 0} auto-detected,{' '}
              {a?.feed ?? 0} from feed text, {a?.failed ?? 0} failed.
            </p>
          )}
        </div>
      </header>

      {stats && (
        <Facts
          wide
          items={[
            ['Memory', mb(stats.memory.rss)],
            ['Uptime', uptime(stats.uptimeMs)],
            ['Site rules', `${stats.rules.files.toLocaleString()} standard, ${stats.rules.customFiles} custom`],
            ['Version', stats.version],
            [
              'Alerts',
              stats.alerts
                ? `${stats.alerts.format === 'ntfy' ? 'ntfy' : 'Webhook'}, after ${stats.alerts.afterFailures} failures in a row`
                : 'Off. Set NOTIFY_URL to get one when a feed keeps failing.',
            ],
          ]}
        />
      )}

      {stats?.alerts && (
        <p>
          <button type="button" className="button" disabled={action.busy !== null} onClick={testAlert}>
            <BellRing aria-hidden />
            {action.busy === 'alert' ? 'Sending…' : 'Send test alert'}
          </button>
        </p>
      )}

      {data && <FetchTable fetches={data} showFeed />}
    </section>
  );
}

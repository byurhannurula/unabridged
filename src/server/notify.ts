import { config } from './config.ts';
import { assertPublicUrl } from './guard.ts';
import { alertSettings, type AlertSettings } from './settings.ts';
import { feedHealth, getFeed, setAlertedAt } from './store/feeds.ts';

export type Alert = {
  event: 'failing' | 'recovered' | 'test';
  title: string;
  message: string;
  /** Dashboard page of the feed, when PUBLIC_URL is set. */
  link: string | null;
  feed: { id: number; name: string; url: string } | null;
};

const NTFY_TAGS: Record<Alert['event'], string> = {
  failing: 'warning',
  recovered: 'white_check_mark',
  test: 'bell',
};

/**
 * ntfy takes JSON only at the server root, with the topic in the body. That way titles may hold any
 * character, which HTTP headers cannot.
 */
function ntfyRequest(alert: Alert, url: string): { url: string; body: unknown } {
  const target = new URL(url);
  const parts = target.pathname.split('/').filter(Boolean);
  const topic = parts.pop() ?? '';
  target.pathname = parts.length ? `/${parts.join('/')}` : '/';
  target.search = '';
  return {
    url: target.href,
    body: {
      topic,
      title: alert.title,
      message: alert.message,
      tags: [NTFY_TAGS[alert.event]],
      priority: alert.event === 'failing' ? 4 : 3,
      ...(alert.link ? { click: alert.link } : {}),
    },
  };
}

// One body that Discord (content), Slack (text), Gotify (title, message, priority, extras) and custom scripts all read.
function jsonRequest(alert: Alert, url: string): { url: string; body: unknown } {
  const text = `${alert.title}\n${alert.message}${alert.link ? `\n${alert.link}` : ''}`;
  // Gotify phones only make a sound from priority 4; 8 and up is high.
  const priority = alert.event === 'failing' ? 8 : 5;
  const extras = alert.link ? { 'client::notification': { click: { url: alert.link } } } : undefined;
  return { url, body: { ...alert, content: text, text, priority, extras } };
}

/** @param settings Values to try before they are saved; the saved settings otherwise. */
export async function sendAlert(alert: Alert, settings: AlertSettings = alertSettings()): Promise<void> {
  if (!settings.url) throw new Error('Add an alert address first.');
  const { url, body } =
    settings.format === 'ntfy' ? ntfyRequest(alert, settings.url) : jsonRequest(alert, settings.url);
  // Without API_KEY anyone can set the address, so it must not reach into the private network.
  // With a key, only the owner can, and Gotify or ntfy on the LAN is the normal case.
  if (!config.apiKey) await assertPublicUrl(url);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (settings.token) headers.authorization = `Bearer ${settings.token}`;
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`The alert service answered HTTP ${response.status}`);
}

function dashboardLink(id: number): string | null {
  return config.publicUrl ? `${config.publicUrl}/feeds/${id}` : null;
}

/** After each fetch: send one alert when a feed starts failing, and one when it works again. */
export async function checkFeedAlert(id: number): Promise<void> {
  const settings = alertSettings();
  if (!settings.url) return;
  const feed = getFeed(id);
  if (!feed) return;
  const health = feedHealth(id);
  const name = feed.name ?? feed.title ?? feed.url;
  const base = { link: dashboardLink(id), feed: { id, name, url: feed.url } };

  let alert: Alert | null = null;
  if (health.failingInRow >= settings.afterFailures && !feed.alerted_at) {
    setAlertedAt(id, Date.now());
    alert = {
      ...base,
      event: 'failing',
      title: `${name} is failing`,
      message: `${health.failingInRow} fetches failed in a row. Last error: ${feed.last_error ?? 'unknown'}`,
    };
  } else if (health.failingInRow === 0 && feed.alerted_at) {
    setAlertedAt(id, null);
    alert = { ...base, event: 'recovered', title: `${name} works again`, message: `Source: ${feed.url}` };
  }
  if (!alert) return;
  try {
    await sendAlert(alert, settings);
  } catch (error) {
    console.error(`alert for feed ${id} not sent: ${(error as Error).message}`);
  }
}

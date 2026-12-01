import { config } from './config.ts';
import { getMeta, setMeta } from './db.ts';

export type AlertFormat = 'ntfy' | 'json';

export type AlertSettings = {
  url: string;
  format: AlertFormat;
  token: string;
  afterFailures: number;
};

/** What the dashboard saved. A missing field falls back to the environment variable. */
type Stored = { alerts?: Partial<AlertSettings> };

const KEY = 'settings';
let cache: Stored | null = null;

function stored(): Stored {
  cache ??= JSON.parse(getMeta(KEY) ?? '{}') as Stored;
  return cache;
}

function fromEnv(): AlertSettings {
  return {
    url: config.notifyUrl,
    format: config.notifyFormat,
    token: config.notifyToken,
    afterFailures: config.notifyAfterFailures,
  };
}

export function alertSettings(): AlertSettings {
  return { ...fromEnv(), ...stored().alerts };
}

export class SettingsError extends Error {}

/** Check and complete alert settings from the dashboard. A token left out keeps the saved one. */
export function normalizeAlerts(input: Partial<AlertSettings>): AlertSettings {
  const current = alertSettings();
  const url = (input.url ?? current.url).trim();
  if (url) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new SettingsError(`Not a valid address: ${url}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new SettingsError('The alert address must start with http:// or https://');
    }
  }
  const afterFailures = Math.round(Number(input.afterFailures ?? current.afterFailures));
  if (!Number.isFinite(afterFailures) || afterFailures < 1 || afterFailures > 100) {
    throw new SettingsError('Failures in a row must be between 1 and 100');
  }
  return {
    url,
    format: input.format === 'ntfy' ? 'ntfy' : input.format === 'json' ? 'json' : current.format,
    token: (input.token ?? current.token).trim(),
    afterFailures,
  };
}

export function saveAlertSettings(input: Partial<AlertSettings>): AlertSettings {
  const alerts = normalizeAlerts(input);
  cache = { ...stored(), alerts };
  setMeta(KEY, JSON.stringify(cache));
  return alerts;
}

/** Forget the dashboard values, so the environment variables apply again. */
export function resetAlertSettings(): AlertSettings {
  const { alerts: _dropped, ...rest } = stored();
  cache = rest;
  setMeta(KEY, JSON.stringify(cache));
  return alertSettings();
}

/** Alert settings for the dashboard. The token never leaves the server. */
export function publicAlertSettings() {
  const { token, ...rest } = alertSettings();
  return { ...rest, tokenSet: Boolean(token), savedInDashboard: Boolean(stored().alerts) };
}

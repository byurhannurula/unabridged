import { BellRing, RotateCcw, Save } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, useResource, type AlertSettings, type Settings as SettingsData } from '../api.ts';
import { Notice } from '../components/ui.tsx';
import { useAction } from '../hooks.ts';

const URL_HINT: Record<AlertSettings['format'], string> = {
  ntfy: 'https://ntfy.sh/your-secret-topic',
  json: 'https://gotify.example.com/message?token=APP_TOKEN',
};

export function Settings() {
  const { data, error, reload } = useResource<SettingsData>('/settings');

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="lede">
            Values saved here win over the environment variables. Without a saved value, the variable applies.
          </p>
        </div>
      </header>
      {error && !data && <Notice tone="error">{error}</Notice>}
      {data && <AlertsForm key={JSON.stringify(data.alerts)} alerts={data.alerts} onSaved={reload} />}
    </section>
  );
}

function AlertsForm({ alerts, onSaved }: { alerts: AlertSettings; onSaved: () => void }) {
  const [url, setUrl] = useState(alerts.url);
  const [format, setFormat] = useState(alerts.format);
  const [token, setToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [afterFailures, setAfterFailures] = useState(alerts.afterFailures);
  const action = useAction();

  // A blank token field keeps the saved token, so it never has to come back to the browser.
  const values = () => ({ url, format, afterFailures, token: clearToken ? '' : token || undefined });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run('save', async () => {
      await api('/settings/alerts', { method: 'PUT', json: values() });
      onSaved();
      return url ? 'Alert settings saved.' : 'Saved. Alerts are off.';
    });
  };
  const test = () =>
    action.run('test', async () => {
      await api('/alerts/test', { method: 'POST', json: values() });
      return 'Test alert sent. Check your phone or channel.';
    });
  const reset = () =>
    action.run('reset', async () => {
      await api('/settings/alerts', { method: 'DELETE' });
      onSaved();
      return 'The environment variables apply again.';
    });

  return (
    <form className="settings" onSubmit={submit}>
      <section className="settings-section" aria-labelledby="settings-alerts">
        <div className="settings-intro">
          <h3 id="settings-alerts">Alerts</h3>
          <p>
            Get a message when a feed fails several times in a row, and one when it works again. Leave the address empty
            to turn alerts off.
          </p>
        </div>
        <div className="form">
          <div className="field-row">
            <label className="field">
              <span className="field-label">Service</span>
              <select value={format} onChange={(e) => setFormat(e.target.value as AlertSettings['format'])}>
                <option value="json">Gotify, Discord, Slack or webhook</option>
                <option value="ntfy">ntfy</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Failures in a row</span>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={afterFailures}
                onChange={(e) => setAfterFailures(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Address</span>
            <input
              type="text"
              inputMode="url"
              value={url}
              placeholder={URL_HINT[format]}
              onChange={(e) => setUrl(e.target.value)}
              aria-describedby="alert-url-help"
            />
            <span id="alert-url-help" className="small muted">
              {format === 'ntfy'
                ? 'The full topic address. Pick a topic name that is hard to guess.'
                : 'For Gotify, create an application and put its token in the address, as shown.'}
            </span>
          </label>
          <label className="field">
            <span className="field-label">Bearer token (optional)</span>
            <input
              type="password"
              autoComplete="off"
              value={token}
              disabled={clearToken}
              placeholder={alerts.tokenSet ? 'Saved. Type a new one to replace it.' : 'For a protected ntfy topic'}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          {alerts.tokenSet && (
            <label className="check">
              <input type="checkbox" checked={clearToken} onChange={(e) => setClearToken(e.target.checked)} />
              Remove the saved token
            </label>
          )}
        </div>
      </section>

      <div className="settings-footer">
        {alerts.savedInDashboard && (
          <button type="button" className="button button-quiet" disabled={action.busy !== null} onClick={reset}>
            <RotateCcw aria-hidden />
            Use environment variables
          </button>
        )}
        <button type="button" className="button" disabled={action.busy !== null || !url} onClick={test}>
          <BellRing aria-hidden />
          {action.busy === 'test' ? 'Sending…' : 'Send test alert'}
        </button>
        <button type="submit" className="button button-primary" disabled={action.busy !== null}>
          <Save aria-hidden />
          {action.busy === 'save' ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </form>
  );
}

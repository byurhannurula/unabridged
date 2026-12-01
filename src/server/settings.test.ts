import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config } from './config.ts';
import {
  alertSettings,
  publicAlertSettings,
  resetAlertSettings,
  saveAlertSettings,
  SettingsError,
} from './settings.ts';

test('saved alert settings win over the environment, and reset brings it back', () => {
  config.notifyUrl = 'https://env.example.com/hook';
  assert.equal(alertSettings().url, 'https://env.example.com/hook');

  saveAlertSettings({ url: 'https://ntfy.example.com/topic', format: 'ntfy', token: 'secret', afterFailures: 5 });
  assert.deepEqual(alertSettings(), {
    url: 'https://ntfy.example.com/topic',
    format: 'ntfy',
    token: 'secret',
    afterFailures: 5,
  });

  // The dashboard never gets the token back, so a save without one keeps it.
  saveAlertSettings({ url: 'https://ntfy.example.com/other' });
  assert.equal(alertSettings().token, 'secret');
  assert.equal(JSON.stringify(publicAlertSettings()).includes('secret'), false);
  assert.equal(publicAlertSettings().tokenSet, true);

  saveAlertSettings({ token: '' });
  assert.equal(alertSettings().token, '');

  resetAlertSettings();
  assert.equal(alertSettings().url, 'https://env.example.com/hook');
  assert.equal(publicAlertSettings().savedInDashboard, false);
});

test('bad alert settings are refused', () => {
  assert.throws(() => saveAlertSettings({ url: 'not a url' }), SettingsError);
  assert.throws(() => saveAlertSettings({ url: 'ftp://example.com/x' }), SettingsError);
  assert.throws(() => saveAlertSettings({ afterFailures: 0 }), SettingsError);
});

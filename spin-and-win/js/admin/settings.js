// @ts-check
/**
 * Settings: PIN, defaults, backup/restore, offline readiness, storage status, factory reset.
 */
import { h, add, replaceChildren } from '../ui/dom.js';
import { adminShell, card } from './shell.js';
import { createPinFlow, requestPersistentStorage } from './gate.js';
import { downloadBackup } from './actions.js';
import { importBackup, validateBackup, describeBackup } from '../domain/backup.js';
import { pickFile } from '../util/download.js';
import { confirmDialog, alertDialog } from '../ui/confirm.js';
import { guard, toast } from '../ui/toast.js';
import { getOfflineStatus, getOfflineEnvironment, retryOfflineSetup } from '../util/offline.js';

/** @typedef {import('../main.js').AppContext} AppContext */

/** @param {number} bytes */
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;

  const draw = async () => {
    const s = await repo.getSettings();
    const lastBackup = await repo.getKV('lastBackupAt', /** @type {number | null} */ (null));

    // ---- defaults
    const duration = h('input', { type: 'range', min: '2', max: '10', step: '0.5', value: String(s.spinDurationMs / 1000) });
    const durationLabel = h('span', { class: 'strong' });
    const showDuration = () => (durationLabel.textContent = `${duration.value} s`);
    duration.addEventListener('input', showDuration);
    showDuration();
    const autoDismiss = h('input', { type: 'number', min: '0', max: '120', step: '1', value: String(s.autoDismissSec), class: 'short' });
    const soundOn = h('input', { type: 'checkbox', checked: s.soundOn });
    const showRemaining = h('input', { type: 'checkbox', checked: s.showRemaining });
    const defaults = h('form', { class: 'form' },
      h('div', { class: 'field' }, h('span', null, 'Spin duration'), h('div', { class: 'row align-center' }, duration, durationLabel)),
      h('label', { class: 'field' }, h('span', null, 'Close the result after (seconds, 0 = wait for “Next player”)'), autoDismiss),
      h('label', { class: 'toggle-row' }, soundOn, h('span', null, 'Sound on (players can also mute on the game screen)')),
      h('label', { class: 'toggle-row' }, showRemaining, h('span', null, 'Show the “prizes left” panel in new events')),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Save settings')));
    defaults.addEventListener('submit', (e) => {
      e.preventDefault();
      guard(() => repo.saveSettings({
        spinDurationMs: Math.round(Number(duration.value) * 1000),
        autoDismissSec: Math.max(0, Math.round(Number(autoDismiss.value) || 0)),
        soundOn: soundOn.checked,
        showRemaining: showRemaining.checked,
      }), 'Settings saved');
    });

    // ---- PIN
    const changePin = async () => {
      const pin = await createPinFlow('New admin PIN', 'Choose 4 to 8 digits');
      if (pin) await guard(() => ctx.gate.setPin(pin), 'PIN changed');
    };

    // ---- backup / restore
    const restore = async () => {
      const file = await pickFile('.json,application/json');
      if (!file) return;
      /** @type {any} */
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch {
        toast('That file is not valid JSON.', 'error');
        return;
      }
      const err = validateBackup(data);
      if (err) {
        await alertDialog('Cannot restore', err);
        return;
      }
      const ok = await confirmDialog({
        title: 'Replace ALL data with this backup?',
        message: h('div', null, h('p', null, `The backup contains ${describeBackup(data)}.`), h('p', null, h('strong', null, 'Everything currently on this device will be replaced.'), ' Download a backup first if unsure.')),
        confirmLabel: 'Replace everything',
        danger: true,
      });
      if (!ok) return;
      await guard(() => importBackup(repo, data), 'Backup restored');
      // The restored data may have a different PIN; admin stays unlocked for this session.
      draw();
    };

    // ---- storage
    const storageInfo = h('div', { class: 'muted' }, 'Checking…');
    (async () => {
      const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
      const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
      replaceChildren(storageInfo,
        h('p', null, 'Persistent storage: ', h('strong', null, persisted === null ? 'not supported by this browser' : persisted ? 'granted ✔' : 'not granted'),
          persisted === false ? h('span', { class: 'muted' }, ' (the browser may clear data if the device runs out of space: keep backups)') : null),
        est ? h('p', null, `Space used: ${mb(est.usage ?? 0)}`) : null,
        h('p', null, 'Address (data belongs to this address only): ', h('code', null, location.origin)));
    })();

    // ---- offline readiness (see js/util/offline.js). Redraws only itself, so it can't
    // wipe half-edited fields elsewhere on the page.
    const offlineInfo = h('div', null, h('p', { class: 'muted' }, 'Checking…'));
    const retryBtn = h('button', { type: 'button', class: 'secondary' }, 'Retry offline setup');
    /** Facts about the browser, to read off (or photograph) when offline use isn't working. */
    const environmentDetails = () => {
      const env = getOfflineEnvironment();
      /** @param {boolean} ok */
      const yn = (ok) => (ok ? 'yes' : 'NO');
      return h('ul', { class: 'muted small' },
        h('li', null, 'Secure page (https:// or localhost): ', yn(env.secure)),
        h('li', null, 'Service worker support (navigator.serviceWorker): ', yn(env.swApi)),
        h('li', null, 'Offline storage support (caches): ', yn(env.cacheApi)),
        h('li', null, 'Running as: ', env.standalone ? 'home-screen app' : 'browser tab'),
        h('li', null, 'Browser: ', h('code', null, env.userAgent)));
    };
    const showOffline = async () => {
      const st = await getOfflineStatus();
      if (!st.supported) {
        const env = getOfflineEnvironment();
        replaceChildren(offlineInfo,
          h('p', null, h('strong', null, 'Not available here. '),
            env.secure
              ? 'This browser isn’t offering offline support to this page. On an iPad or iPhone, a web content filter (Screen Time or a device-management profile) can switch it off.'
              : 'Offline use needs an https:// address (or localhost).'),
          environmentDetails());
        retryBtn.hidden = true;
        return;
      }
      const workerText = { active: 'active', installing: 'downloading the app…', waiting: 'waiting to take over', none: 'not installed' }[st.worker];
      replaceChildren(offlineInfo,
        h('p', null, 'Ready to start without a network: ', h('strong', null, st.ready ? 'yes ✔' : 'no')),
        h('p', null, 'Service worker: ', workerText, st.controlled ? ' (handling this page)' : ''),
        h('p', null, 'Offline copy: ', st.caches.length ? st.caches.map((c) => `${c.name} (${c.files} files)`).join(', ') : 'none'),
        h('p', { class: 'muted small' }, 'Page address: ', h('code', null, location.href)),
        st.lastError ? h('p', null, 'Last problem: ', h('code', null, st.lastError)) : null,
        st.ready ? null : h('p', { class: 'muted small' }, 'The copy is made while the app is open online. If it stays at "no", press Retry with a working connection.'),
        st.ready ? null : environmentDetails());
      retryBtn.hidden = false;
    };
    retryBtn.addEventListener('click', async () => {
      retryBtn.disabled = true;
      retryBtn.textContent = 'Setting up…';
      await retryOfflineSetup();
      retryBtn.disabled = false;
      retryBtn.textContent = 'Retry offline setup';
      await showOffline();
    });
    showOffline();

    const factoryReset = async () => {
      const first = await confirmDialog({
        title: 'Factory reset?',
        message: h('div', null, h('p', null, 'This erases every event, all history, the catalog, custom themes, settings and the PIN on this device.'),
          h('p', null, 'Download a backup first if you might need any of it.')),
        confirmLabel: 'Continue',
        danger: true,
      });
      if (!first) return;
      const second = await confirmDialog({ title: 'Are you absolutely sure?', message: 'This cannot be undone.', confirmLabel: 'Erase everything', danger: true });
      if (!second) return;
      await guard(() => repo.factoryReset(), 'All data erased');
      ctx.gate.lock();
      ctx.navigate('/');
    };

    const content = adminShell(root, ctx, '/admin/settings');
    add(content, 
      h('div', { class: 'page-head' }, h('h1', null, 'Settings')),
      card('Game defaults', defaults),
      card('Admin PIN',
        h('p', { class: 'muted' }, 'To open admin: press and hold the top-left corner of the game screen for 2 seconds. Forgotten PIN? Open ', h('code', null, '#/reset-pin'), ' in the address bar.'),
        h('button', { type: 'button', class: 'secondary', onclick: changePin }, 'Change PIN')),
      card('Backup & restore',
        h('p', null, lastBackup ? `Last backup: ${new Date(lastBackup).toLocaleString()}` : 'No backup made yet on this device.'),
        h('p', { class: 'muted small' }, 'Backups are also how you move data to another device or address (e.g. from the laptop to the iPad).'),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'primary', onclick: () => downloadBackup(repo).then(draw) }, '⬇ Download backup'),
          h('button', { type: 'button', class: 'secondary', onclick: restore }, '⬆ Restore from backup…'))),
      card('Offline use', offlineInfo, retryBtn),
      card('Storage', storageInfo,
        h('button', { type: 'button', class: 'secondary', onclick: async () => {
          const ok = await requestPersistentStorage(repo);
          toast(ok ? 'Persistent storage granted' : 'The browser did not grant persistent storage', ok ? 'success' : 'info');
          draw();
        } }, 'Ask for persistent storage')),
      card('Danger zone', h('button', { type: 'button', class: 'danger', onclick: factoryReset }, 'Factory reset…')));
  };

  // No automatic redraw on data changes here: it would wipe half-edited fields.
  await draw();
}

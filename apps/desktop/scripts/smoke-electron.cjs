// Run with the demo API listening at VITE_API_URL. Build the UI first to
// check file:// behavior, or set CURA_DEV_URL to check the Vite renderer.
const { app } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const { existsSync, mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');

const profile = process.env.REANDERLY_SMOKE_PROFILE || mkdtempSync(path.join(tmpdir(), 'reanderly-electron-'));
app.setPath('userData', profile);
console.log('Disposable Electron profile ' + profile);
const apiUrl = process.env.VITE_API_URL || 'http://127.0.0.1:8787';
const failures = [];
const timer = setTimeout(() => { console.error('Electron smoke test timed out'); app.exit(1); }, 30000);

app.on('browser-window-created', (_event, window) => {
  const contents = window.webContents;
  contents.on('preload-error', (_event, _file, error) => failures.push(`Preload: ${error.message}`));
  contents.on('render-process-gone', (_event, details) => failures.push(`Renderer: ${details.reason}`));
  contents.on('did-fail-load', (_event, code, description, _url, mainFrame) => {
    if (mainFrame) failures.push(`Load: ${code} ${description}`);
  });
  contents.once('did-finish-load', async () => {
    try {
      const result = await contents.executeJavaScript(`(async () => {
        const healthResponse = await fetch(${JSON.stringify(apiUrl + '/health')});
        const authResponse = await fetch(${JSON.stringify(apiUrl + '/auth/options')});
        const policiesResponse = await fetch(${JSON.stringify(apiUrl + '/policies')});
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return {
          protocol: location.protocol,
          rendered: !!document.querySelector('#root')?.children.length,
          heading: document.querySelector('.auth-form h2')?.textContent,
          demoForm: !!document.querySelector('.auth-form input[type="email"]'),
          uiErrors: Array.from(document.querySelectorAll('.auth-form .callout.err'), el => el.textContent),
          desktop: window.cura?.desktop,
          platform: window.cura?.platform,
          idleSeconds: await window.cura.idleSeconds(),
          healthStatus: healthResponse.status,
          health: await healthResponse.json(),
          authStatus: authResponse.status,
          auth: await authResponse.json(),
          policiesStatus: policiesResponse.status
        };
      })()`);
      assert.equal(result.rendered, true, 'React did not render');
      assert.equal(result.heading, 'Get started with Reanderly');
      assert.equal(result.demoForm, true, 'Demo sign-in options did not load');
      assert.deepEqual(result.uiErrors, [], 'Onboarding shows a connection error');
      assert.equal(result.desktop, true, 'Preload bridge is missing');
      assert.equal(result.platform, process.platform);
      assert.equal(typeof result.idleSeconds, 'number', 'Idle IPC failed');
      assert.equal(result.healthStatus, 200);
      assert.equal(result.health.ok, true);
      assert.equal(result.health.gpuSimulated, true, 'Smoke test requires simulated GPU');
      assert.equal(result.health.paymentSimulated, true, 'Smoke test requires simulated payments');
      assert.equal(result.authStatus, 200);
      assert.equal(result.auth.demoEmail, true);
      assert.equal(result.policiesStatus, 200);
      if (process.platform === 'win32') {
        const token = 'a'.repeat(48);
        const saved = await contents.executeJavaScript(`(async () => {
          await window.cura.saveSession('a'.repeat(48));
          return (await window.cura.loadSession()) === 'a'.repeat(48);
        })()`);
        const persisted = path.join(profile, process.env.CURA_DEV_URL ? 'session-dev.bin' : 'session.bin');
        assert.equal(saved, true, 'Protected session did not round-trip');
        assert.equal(readFileSync(persisted).includes(token), false, 'Session file contained plaintext');
        await contents.executeJavaScript('window.cura.saveSession(null)');
        assert.equal(existsSync(persisted), false, 'Session file remained after sign-out');
      }
      assert.deepEqual(failures, []);
      console.log('Electron smoke PASS ' + JSON.stringify(result));
      clearTimeout(timer);
      app.exit(0);
    } catch (error) {
      console.error('Electron smoke FAIL', error);
      app.exit(1);
    }
  });
});

require('../electron/main.cjs');

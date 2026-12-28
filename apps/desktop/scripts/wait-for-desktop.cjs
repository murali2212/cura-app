const waitOn = require('wait-on');

const renderer = process.env.CURA_DEV_URL || `http://localhost:${process.env.CURA_DEV_PORT || 5173}`;
const api = process.env.VITE_API_URL || 'http://127.0.0.1:8787';

waitOn({ resources: [renderer, api + '/health'].map(url => url.replace(/^http(s?):/, 'http$1-get:')), timeout: 60_000 })
  .then(() => {
    process.env.CURA_DEV_URL = renderer;
    process.argv[2] = '.';
    require('./launch-electron.cjs');
  })
  .catch(() => {
    console.error('Timed out waiting for HTTP readiness at the desktop renderer and API.');
    process.exitCode = 1;
  });

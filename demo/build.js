const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const output = 'dist/Aligner-Tray-Tracker';
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (key.startsWith('EXPO_PUBLIC_')) delete env[key];
}
execFileSync(process.execPath, [
  require.resolve('expo/bin/cli'), 'export', '--platform', 'web', '--clear', '--output-dir', output,
], {
  stdio: 'inherit',
  env: {
    ...env,
    EXPO_NO_DOTENV: '1',
    WEB_DEMO: '1',
    APP_VARIANT: 'production',
    EXPO_PUBLIC_CLOUD_BACKUP_MODE: 'disabled',
    EXPO_PUBLIC_PAID_ACCESS_MODE: 'disabled',
  },
});

// Pages serves demo.html at /demo, so shared links work before a worker controls the page.
fs.copyFileSync(output + '/index.html', output + '/demo.html');
fs.copyFileSync('demo/isolate.js', output + '/isolate.js');
fs.writeFileSync(output + '/.nojekyll', '');
// Pages has no SPA rewrites. Deep refresh starts a new session at /demo.
fs.writeFileSync(output + '/404.html',
  '<meta http-equiv="refresh" content="0;url=/Aligner-Tray-Tracker/demo">');

// Single-page-app fallback for hosts that cannot rewrite every path to index.html (Render static sites).
// Such hosts serve 404.html for unknown paths, so a copy of index.html makes /playlist/..., /player etc.
// load the app on refresh and on shared links. Runs automatically after "npm run build" (see package.json).
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'www');
const index = path.join(out, 'index.html');
if (!fs.existsSync(index)) { console.error('spa-fallback: ' + index + ' not found, build first.'); process.exit(1); }
fs.copyFileSync(index, path.join(out, '404.html'));
console.log('spa-fallback: www/404.html created');

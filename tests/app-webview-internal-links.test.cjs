const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('the Admin Espace équipe button stays in the current WebView', () => {
  assert.match(admin, /<a class="btn outline" href="team\.html">Espace équipe<\/a>/);
  assert.doesNotMatch(admin, /href="team\.html"\s+target="_blank"/);
});

test('other local page links open in the same WebView', () => {
  assert.match(admin, /href="sell\.html\?v=20261114-sales-menu">/);
  assert.doesNotMatch(admin, /href="sell\.html\?v=20261114-sales-menu"\s+target="_blank"/);
  assert.match(script, /href="games\.html\?v=20261101-snake-swipe"><i class="fas fa-play"><\/i> Ouvrir les mini-jeux/);
  assert.doesNotMatch(script, /href="games\.html\?v=20261101-snake-swipe" target="_blank"/);
  assert.match(index, /script\.js\?v=20261219-webview-internal-links/);
});

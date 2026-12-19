const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'client-harmony.css'), 'utf8');

test('the public footer exposes the provided APK link through an accessible Android icon in a separate tab', () => {
  assert.match(html, /<a class="footer-app-download" href="https:\/\/drive\.google\.com\/file\/d\/1JIoQSC9IDw152NZ3n6GcLRJWuoaB-__L\/view\?usp=drivesdk" target="_blank" rel="noopener noreferrer" aria-label="Télécharger l’application Android" title="Télécharger l’application Android"><i class="fab fa-android" aria-hidden="true"><\/i><\/a>/);
  assert.match(html, /href="https:\/\/drive\.google\.com\/file\/d\/1JIoQSC9IDw152NZ3n6GcLRJWuoaB-__L\/view\?usp=drivesdk"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  assert.match(css, /\.footer-nav \.footer-app-download \{[^}]*width: 44px/);
});

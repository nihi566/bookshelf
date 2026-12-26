// NIH-286 「読書メモ」と「価格」の 2 軸を上のバーで切り替え、★を下のタブから 1 回で開く
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyLibrary } from '../web/core/model.js';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const index = readFileSync(join(WEB, 'index.html'), 'utf8');

test('価格チェックは本の画面から分離した: ルートに無く、知らない URL と同じ案内つきのホームになる', async () => {
  const { matchRoute } = await import('../web/js/routes.js');
  assert.equal(matchRoute('/wishlist').notFound, '/wishlist');
  for (const p of ['/', '/books', '/book/b-1', '/stars', '/knowledge', '/records', '/settings', '/purchased']) {
    assert.equal(matchRoute(p).notFound, undefined, p);
  }
});

test('NIH-286: ★の画面は下のタブの★が選ばれた状態になる', async () => {
  const { matchRoute } = await import('../web/js/routes.js');
  assert.equal(matchRoute('/stars').tab, 'stars');
});

test('価格チェックは本の画面から分離した: 上のバーに「本 / 価格」の切り替えは無く、メモの入口は残る', () => {
  const header = index.match(/<header class="topbar">([\s\S]*?)<\/header>/)[1];
  assert.doesNotMatch(header, /axis-switch|data-axis/);
  assert.doesNotMatch(header, /#\/wishlist/);
  assert.match(header, /data-action="new-thought"/);
});

test('価格チェックは別アプリ web/price/: 本の画面への行き来を持たず、本とは別の manifest・キャッシュを持つ', () => {
  const price = readFileSync(join(WEB, 'price', 'index.html'), 'utf8');
  assert.match(price, /<title>価格チェック<\/title>/);
  assert.doesNotMatch(price, /<a [^>]*href=/, '本の画面へのリンクを持たない');
  assert.doesNotMatch(price, /axis-switch|tabbar/);
  assert.match(price, /<script type="module" src="app\.js">/);
  const manifest = JSON.parse(readFileSync(join(WEB, 'price', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.short_name, '価格チェック');
  const sw = readFileSync(join(WEB, 'price', 'sw.js'), 'utf8');
  assert.match(sw, /const CACHE = 'price-v\d+'/, '本の画面のキャッシュ（bh-vNN）とは別');
});

test('NIH-286: 下のタブは読書メモの軸の 6 つ（ホーム / 読んだ本 / ★ / 知識 / 読書記録 / 設定）で、価格チェックは別アプリ', () => {
  const tabbar = index.match(/<nav class="tabbar"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const tabs = [...tabbar.matchAll(/<a href="([^"]+)" data-tab="([^"]+)">[\s\S]*?<span>([^<]+)<\/span><\/a>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(tabs, [
    ['#/', 'home', 'ホーム'],
    ['#/books', 'books', '読んだ本'],
    ['#/stars', 'stars', '★'],
    ['#/knowledge', 'knowledge', '知識'],
    ['#/records', 'records', '読書記録'],
    ['#/settings', 'settings', '設定'],
  ]);
});

test('NIH-286: ★の画面はタブから開くので「‹ ホーム」の戻るリンクを出さない', async () => {
  const { starsView } = await import('../web/js/views/stars.js');
  const out = String(starsView.render({ state: { library: emptyLibrary(), analysis: null } }));
  assert.doesNotMatch(out, /class="back"/);
  assert.match(out, /<h1>★<\/h1>/);
});

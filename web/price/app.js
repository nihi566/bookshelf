// 価格チェック — 本の画面（../index.html）とは別のアプリの入口。
// 開く画面は価格チェック（views/wishlist.js）だけ。本のライブラリ・分析・同期は読み込まない。
import { wishlist } from '../js/views/wishlist.js';
import { detectCompanion } from '../js/services.js';
import { loadState } from '../js/state.js';

const view = document.getElementById('view');
let currentHash = null;

/** #/wishlist?ku=1 のような hash から、検索条件だけ取り出す（パスは価格チェックの 1 つだけなので見ない） */
export function queryOf(hash) {
  return new URLSearchParams(String(hash || '').split('?')[1] || '');
}

function render() {
  // 同じ hash の描き直し（タグ・★を付けた後など）か、リンクで開いたかを分ける
  const ctx = { query: queryOf(location.hash), refresh: location.hash === currentHash };
  currentHash = location.hash;
  view.innerHTML = String(wishlist.render(ctx));
  wishlist.mount(view, ctx);
}

window.addEventListener('hashchange', render);

async function start() {
  // PC（bh serve）から開いているときは、付けたタグ・★を PC へ送れるようにする（失敗しても一覧は開く）
  // 設定（PC の場所）だけ使う。本のライブラリは画面に渡さない
  await loadState().catch(() => {});
  await detectCompanion().catch(() => {});
  render();
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start().catch((e) => {
  view.innerHTML = `<p class="notice err">起動できませんでした: ${String(e.message).replace(/[<&]/g, '')}</p>`;
});

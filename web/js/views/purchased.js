// 購入済みの本（価格チェックの一覧には出さない本の置き場）。価格は追わず、本棚に線があるか（読み始めたか）だけを出す。
import { html } from '../html.js';
import { bookSpine } from '../ui.js';
import { browserStore, inShelf, loadMarks, matchesReading, readingCounts, readingLookup } from '../../core/wishlist.js';
import { listBooks } from '../../core/model.js';
import { isoDate } from '../../core/text.js';
import { loadWishlist } from '../wishlist-data.js';

const READINGS = { all: 'すべて', unread: 'まだ線が無い', reading: '読書中' };

function row({ book, reading }) {
  const badge = reading
    ? html`<span class="badge">線 ${reading.count} 本${reading.lastHighlightedAt ? `・最終 ${isoDate(reading.lastHighlightedAt)}` : ''}</span>`
    : html`<span class="badge">まだ線が無い</span>`;
  const inner = html`${bookSpine(book)}<span class="grow"><span class="title">${book.title}</span><span class="meta">${badge}</span></span>`;
  return book.asin
    ? html`<li><a class="book-item" href="https://www.amazon.co.jp/dp/${book.asin}" target="_blank" rel="noopener noreferrer" aria-label="${book.title}（Amazon で開く）">${inner}</a></li>`
    : html`<li><div class="book-item">${inner}</div></li>`;
}

export const purchased = {
  render() {
    return html`<a class="back" href="#/books">‹ 読んだ本</a>
      <div class="page-head"><div><h1>購入済みの本</h1><div class="sub" id="pu-sub">価格チェックには出さない本</div></div></div>
      <div id="pu-body"><p class="loading" role="status">読み込み中…</p></div>`;
  },
  mount(root, ctx) {
    const body = root.querySelector('#pu-body');
    const store = browserStore();
    loadWishlist()
      .then((w) => {
        if (!body.isConnected) return;
        const lookup = readingLookup(ctx?.state?.library ? listBooks(ctx.state.library) : []);
        const items = w.books
          .map((book) => ({ book, marks: loadMarks(book, store), reading: lookup(book) }))
          .filter((item) => inShelf(item, 'purchased'));
        const counts = readingCounts(items);
        let current = 'all';
        const draw = () => {
          const list = items.filter((item) => matchesReading(item, current));
          body.innerHTML = String(html`<div class="chips" role="group" aria-label="購入済みの内訳">${Object.entries(READINGS).map(([k, label]) => html`<button type="button" class="chip" data-pu-reading="${k}" aria-pressed="${String(current === k)}">${label} ${counts[k]}</button>`)}</div>
            ${list.length ? html`<ul class="book-list">${list.map(row)}</ul>` : html`<div class="empty"><p>該当する本はありません。</p></div>`}`);
          for (const b of body.querySelectorAll('[data-pu-reading]')) {
            b.addEventListener('click', () => {
              current = b.dataset.puReading;
              draw();
            });
          }
        };
        root.querySelector('#pu-sub').textContent = `価格チェックには出さない本 ${items.length} 冊`;
        draw();
      })
      .catch((e) => {
        if (body.isConnected) body.innerHTML = String(html`<p class="notice err">購入済みの本を読み込めませんでした（${e.message}）。</p>`);
      });
  },
};

// 価格チェックの画面（スクレイピングした欲しい本の価格と、その履歴）。データは kindle_system が web/wishlist-site/ に書き出す wishlist.json を読むだけで、
// タグ・★・種別はブラウザ（localStorage）に旧画面と同じキーで保存する（core/wishlist.js）。
import { html, raw } from '../html.js';
import { canSendMarks, companion, download } from '../services.js';
import { bookSpine, toast } from '../ui.js';
import { applyImportedMarks, bookmeterUrl, browserStore, cleanupSyncedMarks, collectMarks, detailFilterCount, dropStrip, filterWishlist, formatPrice, inShelf, KEYS, labelCounts, loadMarks, marksFile, memoryStore, openWishlistFilters, pageWishlist, parseMarksFile, priceChange, priceMarkCounts, PRICE_MARK_LABELS, priceStopReason, priceSparkline, priceTotal, readingLookup, saveMarks, shelfChipHidden, shelfCounts, TAG_FILTER_LABELS, TAG_LABELS, tagCounts, toggleMark, WISHLIST_PAGE_SIZE } from '../../core/wishlist.js';
import { listBooks } from '../../core/model.js';
import { isoDate } from '../../core/text.js';
import { cachedWishlist, FEED_URL, FEED_WANTED_URL, loadWishlist } from '../wishlist-data.js';

const SORTS = { default: '標準（書名）', 'price-asc': '価格が安い順', 'price-desc': '価格が高い順', 'price-drop': '値下がり額が大きい順', 'scraped-desc': 'スクレイピングの最新順', rating: '評価が高い順' };
const SHELVES = { all: 'すべて', kindle: 'Kindle', bookmeter: '読書メーター' };
// 検索・価格の欄の入力が止まってから描き直すまでの時間（ミリ秒）
const TYPING_DEBOUNCE_MS = 180;
// 読み込み中は一覧の行の骨組みを出し、文字だけの表示から一覧に変わるときの画面のずれを小さくする（NIH-415）。
// 文字は読み上げ向けに残し、骨組みは読み上げない
const LOADING_HTML = `<p class="loading wl-loading" role="status">欲しい本を読み込み中…</p><ul class="wl-list wl-skeleton" aria-hidden="true">${'<li class="wl-item"><span class="wl-cover"></span><span class="wl-skel-lines"><span></span><span></span><span></span></span></li>'.repeat(4)}</ul>`;
const shelfLabel = (shelf, n) => `${SHELVES[shelf]} ${n}`;

// localStorage に保存できないブラウザ用。画面を移っても付けたタグが残るよう 1 つだけ持ち、
// canStore: false のままにして「閉じる前に書き出して」の案内と公開データとの差の書き出しを使う（旧画面と同じ）
const fallbackStore = { ...memoryStore(), canStore: false };
let filters = { shelf: 'all', reading: 'all', q: '', sort: 'default', ku: false, min: '', max: '', tag: 'all', kind: 'all', label: '', price: 'all' };
let normalFilters = null; // 検索・おすすめ・ホームのリンクから開いている間だけ、開く前の条件（openWishlistFilters）
// 一覧に描く件数。同期・編集のあとの描き直しでは保ち（見ていた行が消えて表示位置がずれないように）、別の画面から来たら 1 ページ目に戻す
let shown = WISHLIST_PAGE_SIZE;

function lastScrapedText(iso) {
  if (!iso) return '未取得';
  return dateTimeText(iso);
}

// ISO 形式の日時を「YYYY-MM-DD HH:MM」にする（秒以下は出さない）
function dateTimeText(iso) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m ? `${m[1]} ${m[2]}` : iso;
}

export const wishlist = {
  render() {
    return html`<div class="page-head"><div><h1>価格チェック</h1><div class="sub" id="wl-sub">欲しい本の値段を自動で調べた結果</div></div></div>
      <div id="wl-body">${raw(LOADING_HTML)}</div>`;
  },
  mount(root, ctx) {
    const body = root.querySelector('#wl-body');
    const store = browserStore();
    const marksStore = store.canStore ? store : fallbackStore;
    // 検索の「欲しい本で見る」・おすすめの印から来たときは、その語だけで絞り込んで開く。
    // ホームの「Kindle Unlimited 対象をすべて見る」（ku=1）は KU だけで、「値下がりした N 冊を見る」（price=drop）は価格の印だけで絞り込んで開く
    //（ほかの条件が残っていると、リンクに出した件数と合わない）。次に普通に開いたときはリンク前の条件に戻す
    const q = ctx?.query?.get('q') || '';
    const ku = ctx?.query?.get('ku') === '1';
    const price = ctx?.query?.get('price') || 'all';
    const shelf = 'all'; // 購入済みの本は #/purchased に置く
    ({ filters, normal: normalFilters } = openWishlistFilters(filters, normalFilters, { q, ku, price, shelf, refresh: Boolean(ctx?.refresh) }));
    if (!ctx?.refresh) shown = WISHLIST_PAGE_SIZE;
    const show = (w) => {
      // 購入済みの本を読み始めたか（本棚に線があるか）を引く
      const reading = readingLookup(ctx?.state?.library ? listBooks(ctx.state.library) : []);
      const items = w.books.map((book) => {
        cleanupSyncedMarks(marksStore, book);
        return { book, marks: loadMarks(book, marksStore), reading: reading(book) };
      });
      mountList(root, body, items, marksStore, w.lastScraped);
    };
    // 読み込み済みならすぐ描く（同期のあとの描き直しで一覧が一瞬消え、表示位置が先頭に戻らないように）
    const cached = cachedWishlist();
    if (cached) return show(cached);
    loadWishlist()
      .then((w) => {
        if (body.isConnected) show(w);
      })
      .catch((e) => {
        if (!body.isConnected) return;
        body.innerHTML = String(html`<p class="notice err">欲しい本のデータを読み込めませんでした（${e.message}）。通信状況を確かめて、もう一度読み込んでください。</p>
          <div class="row" style="margin-top:12px"><button class="btn" type="button" data-wl="retry">もう一度読み込む</button></div>`);
        body.querySelector('[data-wl="retry"]').addEventListener('click', () => {
          // ボタンを消してから読み直す（連打で一覧の処理が二重に付かないように）
          body.innerHTML = LOADING_HTML;
          wishlist.mount(root, ctx);
        });
      });
  },
};

function storedFilter(store, key, allowed) {
  const v = store.get(key);
  return allowed.includes(v) ? v : 'all';
}

// 「詳しい条件」のシートの選択肢の一覧（標準の選択欄 <select> の代わり。1 つだけ選べるのでラジオボタン）。
// 件数は renderItems が各行の文字（.wl-opt-label）に足す
function choiceGroup(name, legend, options, current) {
  return html`<fieldset class="wl-choice"><legend>${legend}</legend>${Object.entries(options).map(
    ([value, label]) => html`<label class="wl-opt"><input type="radio" name="${name}" value="${value}" ${current === value ? 'checked' : ''}><span class="wl-opt-label" data-label="${label}">${label}</span></label>`
  )}</fieldset>`;
}

function mountList(root, body, items, store, lastScraped) {
  const shelfCount = shelfCounts(items);
  // リンクから開いている間は保存済みのタグ・種別の絞り込みを使わず、変えても保存しない（次に普通に開けば保存値に戻る）
  const linked = normalFilters !== null;
  const saveFilter = (key, value) => {
    if (!linked) store.set(key, value);
  };
  if (!linked) {
    filters.tag = storedFilter(store, KEYS.tagFilter, Object.keys(TAG_FILTER_LABELS));
    filters.kind = storedFilter(store, KEYS.kindFilter, ['manga', 'book']);
  }
  // レーベルの選択肢は全部の本から作る（分類を変えても選択肢は消さず、件数だけ描き直す）
  const labels = labelCounts(items).map(([label]) => label);
  if (filters.label && !labels.includes(filters.label)) filters.label = '';
  root.querySelector('#wl-sub').textContent = `欲しい本の値段を自動で調べた結果（${items.length} 冊）`;
  body.innerHTML = String(html`
    <p class="small muted">価格の最終取得: ${lastScrapedText(lastScraped)}</p>
    <div class="chips" role="group" aria-label="表示する分類">${Object.entries(SHELVES).map(([k, label]) => html`<button type="button" class="chip" data-wl-shelf="${k}" aria-pressed="${String(filters.shelf === k)}" ${shelfChipHidden(k, shelfCount[k], filters.shelf) ? 'hidden' : ''}>${shelfLabel(k, shelfCount[k])}</button>`)}</div>
    <div class="search-box wl-search" role="search"><input type="search" id="wl-q" value="${filters.q}" placeholder="書名・出版社（レーベル）・ASIN で絞り込む" aria-label="書名・出版社（レーベル）・ASIN で絞り込む（空白で区切ると全部を含むもの）" autocomplete="off"></div>
    <div class="chips wl-quick"><button type="button" class="chip" id="wl-drop" aria-pressed="${String(filters.price === 'drop')}">値下がりした</button></div>
    <div class="wl-filters-bar"><button type="button" class="btn" id="wl-filters-summary" aria-haspopup="dialog" aria-controls="wl-sheet">詳しい条件</button></div>
    <dialog class="sheet wl-sheet" id="wl-sheet" aria-labelledby="wl-sheet-title">
      <div class="wl-sheet-body">
        <div class="row spread"><h2 id="wl-sheet-title">詳しい条件</h2><button type="button" class="btn small" id="wl-sheet-close">閉じる</button></div>
        ${choiceGroup('wl-sort', '並べ替え', SORTS, filters.sort)}
        ${choiceGroup('wl-tag', 'タグ', TAG_FILTER_LABELS, filters.tag)}
        ${choiceGroup('wl-price-mark', '価格の印', PRICE_MARK_LABELS, filters.price)}
        ${choiceGroup('wl-label', '出版社（書名のレーベル）', { '': 'すべて', ...Object.fromEntries(labels.map((l) => [l, l])) }, filters.label)}
        <label class="wl-field wl-price"><span>価格（円）</span><span class="row"><input type="number" id="wl-min" inputmode="numeric" min="0" value="${filters.min}" placeholder="下限" aria-label="価格の下限（円）"><span aria-hidden="true">〜</span><input type="number" id="wl-max" inputmode="numeric" min="0" value="${filters.max}" placeholder="上限" aria-label="価格の上限（円）"></span></label>
        <label class="wl-check"><input type="checkbox" id="wl-ku" ${filters.ku ? 'checked' : ''}> Kindle Unlimited のみ</label>
        <div class="chips" role="group" aria-label="種別">${[['all', 'すべて'], ['manga', 'マンガ'], ['book', '本']].map(([k, label]) => html`<button type="button" class="chip" data-wl-kind-filter="${k}" aria-pressed="${String(filters.kind === k)}">${label}</button>`)}</div>
        <div class="wl-sheet-foot"><button type="button" class="btn primary" id="wl-sheet-done">結果を見る</button></div>
      </div>
    </dialog>
    <p class="notice err wl-price-error" id="wl-price-error" role="alert" hidden>価格の下限が上限より大きいため、価格の条件は使っていません。</p>
    <section class="wl-strip" id="wl-strip" aria-label="値下がりした本" hidden><ul class="wl-strip-list" id="wl-strip-list"></ul></section>
    <div class="row spread wl-count-row"><p id="wl-count" aria-live="polite"></p><button type="button" class="btn small" id="wl-reset" hidden>条件をクリア</button></div>
    <ul class="wl-list" id="wl-list"></ul>
    <div class="row" style="margin-top:12px"><button type="button" class="btn" id="wl-more" hidden></button><button type="button" class="btn" id="wl-more-all" hidden></button></div>
    <div class="empty" id="wl-empty" hidden><p>条件に一致する本がありません。検索語・種別・タグ・出版社・価格・価格の印の条件を見直してください。</p><button type="button" class="btn small" id="wl-empty-reset">条件をクリア</button></div>
    <p class="small muted wl-feed">フィードで受け取る: <a href="${FEED_URL}" target="_blank" rel="noopener noreferrer" type="application/atom+xml">すべての知らせ</a> / <a href="${FEED_WANTED_URL}" target="_blank" rel="noopener noreferrer" type="application/atom+xml">読みたい本・希望価格・大きな値下がりだけ</a></p>
    <div class="card wl-export">
      <p class="small" id="wl-marks-summary"></p>
      <div class="row"><button type="button" class="btn small" id="wl-export">読んだ・評価を書き出す</button><button type="button" class="btn small" id="wl-import">書き出したファイルを読み込む</button></div>
      <input type="file" id="wl-import-file" accept=".json,application/json" hidden>
      <p class="small muted">PC とつながっていれば、付けた印は自動で PC に送られ、次の価格の取得から反映されます（「読んだ」の本は価格を取りに行かなくなります）。書き出したファイルは、別の端末やブラウザのデータを消した後に「読み込む」で戻せます。</p>
      <p class="small muted" id="wl-export-status" role="status"></p>
    </div>`);

  const $ = (id) => body.querySelector(`#${id}`);
  const list = $('wl-list');
  const sheet = $('wl-sheet');
  const choices = (name) => body.querySelectorAll(`input[name="${name}"]`);
  // 選択肢の文字に件数を足す（count は選択肢の値から件数を返す）
  const setCounts = (name, count) => {
    for (const input of choices(name)) input.nextElementSibling.textContent = `${input.nextElementSibling.dataset.label}（${count(input.value)}）`;
  };
  const setChoice = (name, value) => {
    for (const input of choices(name)) input.checked = input.value === value;
  };
  // 値下がりストリップ。同じ本の並びなら描き直さない（検索の 1 文字ごとに滑り込みをやり直さない）
  const strip = $('wl-strip');
  let stripKey = '';
  const renderStrip = (drops) => {
    strip.hidden = drops.length === 0;
    const key = drops.map((d) => `${d.asin}:${d.price}`).join(',');
    if (key === stripKey) return;
    stripKey = key;
    $('wl-strip-list').innerHTML = String(html`${drops.map((d, i) => stripCard(d, i))}`);
  };
  // 一覧は先頭から shown 件だけ描く（絞り込み・並べ替えのたびに 1 ページ目に戻し、タグ・★の付け外しでは今の件数を保つ）
  let current = []; // いまの条件で絞り込んだ全件（「さらに表示」で続きを足すときに使う）
  let shelfTotal = 0; // いまの分類（すべて/Kindle/…）の冊数
  // 「タグ・履歴」を開いている行の ASIN（タグ・★を押すと一覧を描き直すので、開いたまま戻す）
  const openRows = new Set();
  const row = (item) => itemRow(item, openRows.has(item.book.asin));
  // toggle は親へ伝わらないので、捕捉の段階で受け取る（行の中の履歴の開閉は数えない）
  list.addEventListener(
    'toggle',
    (e) => {
      const asin = e.target.classList?.contains('wl-more') && e.target.closest('li[data-asin]')?.dataset.asin;
      if (asin) e.target.open ? openRows.add(asin) : openRows.delete(asin);
    },
    true
  );

  // 件数・合計は絞り込んだ全件で出し、描いていない分があれば表示中の件数と「さらに表示」「残りをすべて表示」を添える
  //（残りをすべて描けば、ブラウザのページ内検索で全件を探せる）
  const showPaging = (inCurrentShelf) => {
    const p = pageWishlist(current, shown);
    $('wl-count').textContent = `${current.length}件 / 全${inCurrentShelf}件${p.rest ? `（先頭 ${p.visible.length}件を表示中）` : 'を表示'}${totalText(current)}`;
    $('wl-more').hidden = p.rest === 0;
    $('wl-more').textContent = `さらに表示（次の ${p.next}件・残り ${p.rest}件）`;
    $('wl-more-all').hidden = p.rest === 0;
    $('wl-more-all').textContent = `残りをすべて表示（${p.rest}件）`;
    return p;
  };

  const renderItems = () => {
    const r = filterWishlist(items, filters);
    current = r.items;
    // タグの選択肢に、いまの分類（すべて/Kindle/読書メーター/購入済み）で選ぶと残る件数を出す
    const inCurrentShelf = items.filter((item) => inShelf(item, filters.shelf));
    shelfTotal = inCurrentShelf.length;
    const counts = tagCounts(inCurrentShelf);
    setCounts('wl-tag', (v) => counts[v]);
    const priceMarks = priceMarkCounts(inCurrentShelf);
    setCounts('wl-price-mark', (v) => priceMarks[v]);
    // 最初の画面から 1 回で値下がりした本だけに絞れる入口（「価格の印」の「値下がりした」と同じ条件。NIH-420）
    $('wl-drop').textContent = `値下がりした（${priceMarks.drop}）`;
    $('wl-drop').setAttribute('aria-pressed', String(filters.price === 'drop'));
    const perLabel = new Map(labelCounts(inCurrentShelf));
    setCounts('wl-label', (v) => (v ? perLabel.get(v) || 0 : inCurrentShelf.length));
    // 「購入済み」タグの付け外しで分類の件数が変わる（0 冊になった分類は隠し、1 冊以上になれば出す）
    const shelves = shelfCounts(items);
    for (const b of body.querySelectorAll('[data-wl-shelf]')) {
      b.textContent = shelfLabel(b.dataset.wlShelf, shelves[b.dataset.wlShelf]);
      b.hidden = shelfChipHidden(b.dataset.wlShelf, shelves[b.dataset.wlShelf], filters.shelf);
    }
    $('wl-price-error').hidden = !r.priceRangeInvalid;
    // 折りたたんでいても、効いている「詳しい条件」があると分かるように見出しに数を出す（NIH-406）
    const detail = detailFilterCount(filters);
    $('wl-filters-summary').textContent = detail ? `詳しい条件（${detail} 件を指定中）` : '詳しい条件';
    $('wl-sheet-done').textContent = `${r.items.length} 件を見る`;
    renderStrip(filters.price === 'drop' ? [] : dropStrip(inCurrentShelf));
    $('wl-reset').hidden = !(filters.q.trim() || filters.ku || filters.min !== '' || filters.max !== '' || filters.tag !== 'all' || filters.kind !== 'all' || filters.label || filters.price !== 'all' || filters.sort !== 'default');
    $('wl-empty').hidden = r.items.length !== 0;
    list.innerHTML = String(html`${showPaging(inCurrentShelf.length).visible.map(row)}`);
    renderSummary();
  };

  const renderSummary = () => {
    const s = collectMarks(items, store);
    const unsent = canSendMarks() ? 'まだ PC に送っていない変更' : 'まだ書き出していない変更';
    $('wl-marks-summary').textContent = `読んだ ${s.seen}件（★評価 ${s.rated}件）・${unsent} ${s.unexported}件${store.canStore ? '' : '（このブラウザには保存できないため、画面を閉じる前に書き出してください）'}`;
  };

  // 付けた印を PC へ送る（NIH-367）。PC は kindle_system の受け箱に置き、次の価格の取得（run.py sync）で取り込む。
  // 送れたら「書き出し済み」にする（公開データが追いついたら、ブラウザの保存値を片付ける cleanupSyncedMarks がそのまま効く）
  let sendTimer;
  let sending = false;
  const sendMarks = async () => {
    if (sending || !canSendMarks()) return;
    const s = collectMarks(items, store);
    if (!s.unexported) return;
    // 送る直前の時刻を書き出し済みにする（送っている間に付けた印は、まだ送っていない変更として残す）
    const sentAt = Date.now();
    sending = true;
    let sent = false;
    try {
      await companion.sendWishlistMarks(s.unexportedItems);
      store.set(KEYS.exportedAt, String(sentAt));
      sent = true;
      if (body.isConnected) $('wl-export-status').textContent = `PC に送りました（${s.unexportedItems.length}件）。次の価格の取得から反映され、「読んだ」の本は価格を取りに行かなくなります。`;
    } catch (e) {
      if (body.isConnected) $('wl-export-status').textContent = `PC に送れませんでした（${e.message}）。次に印を付けたとき・この画面を開いたときに、もう一度送ります。`;
    } finally {
      sending = false;
    }
    if (body.isConnected) renderSummary();
    if (sent && collectMarks(items, store).unexported) sendSoon();
  };
  // 続けて押した印は 1 回にまとめて送る
  const sendSoon = () => {
    clearTimeout(sendTimer);
    sendTimer = setTimeout(sendMarks, 1500);
  };

  // 条件を変えたら 1 ページ目から描き直す
  const refilter = () => {
    shown = WISHLIST_PAGE_SIZE;
    renderItems();
  };

  // count 件の行だけを末尾に足す（描いた行は描き直さない）。足した最初の本へフォーカスを移す（キーボード操作で続きから読めるように）
  const showMore = (count) => {
    const from = list.children.length;
    shown = from + count;
    const added = showPaging(shelfTotal).visible.slice(from);
    list.insertAdjacentHTML('beforeend', String(html`${added.map(row)}`));
    list.children[from]?.querySelector('a, button')?.focus();
  };

  const setPressed = (attr, value) => {
    for (const b of body.querySelectorAll(`[${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value));
  };

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'wl-drop') {
      filters.price = filters.price === 'drop' ? 'all' : 'drop';
      setChoice('wl-price-mark', filters.price);
      return refilter();
    }
    if (btn.dataset.wlShelf) {
      filters.shelf = btn.dataset.wlShelf;
      setPressed('data-wl-shelf', filters.shelf);
      return refilter();
    }
    if (btn.dataset.wlKindFilter) {
      filters.kind = btn.dataset.wlKindFilter;
      saveFilter(KEYS.kindFilter, filters.kind === 'all' ? null : filters.kind);
      setPressed('data-wl-kind-filter', filters.kind);
      return refilter();
    }
    // 件数の行と、0 冊のときの空のメッセージの中の「条件をクリア」（NIH-414）は同じ動き
    if (btn.id === 'wl-reset' || btn.id === 'wl-empty-reset') {
      clearTimeout(typingTimer); // 入力の待ちが残っていると、クリアの後にもう一度描き直してフォーカスが外れる
      Object.assign(filters, { reading: 'all', q: '', sort: 'default', ku: false, min: '', max: '', tag: 'all', kind: 'all', label: '', price: 'all' });
      saveFilter(KEYS.tagFilter, null);
      saveFilter(KEYS.kindFilter, null);
      $('wl-q').value = $('wl-min').value = $('wl-max').value = '';
      setChoice('wl-sort', 'default');
      setChoice('wl-tag', 'all');
      setChoice('wl-label', '');
      setChoice('wl-price-mark', 'all');
      $('wl-ku').checked = false;
      setPressed('data-wl-kind-filter', 'all');
      refilter();
      // 空のメッセージのボタンは押すと隠れるので、戻った一覧の先頭へフォーカスを移す（キーボード操作で迷わないように）
      if (btn.id === 'wl-empty-reset') list.querySelector('a, button')?.focus();
      return;
    }
    if (btn.id === 'wl-more') return showMore(WISHLIST_PAGE_SIZE);
    if (btn.id === 'wl-more-all') return showMore(current.length);
    if (btn.id === 'wl-export') return exportMarks();
    if (btn.id === 'wl-import') return $('wl-import-file').click();
    const li = btn.closest('li[data-asin]');
    if (!li) return;
    const item = items.find(({ book }) => book.asin === li.dataset.asin);
    const press = btn.dataset.tag ? { tag: btn.dataset.tag } : btn.dataset.rating ? { rating: btn.dataset.rating } : null;
    if (!item || !press) return;
    const { marks, group } = toggleMark(item.marks, press);
    item.marks = marks;
    saveMarks(store, item.book.asin, marks, group);
    // 描き直すとフォーカスが外れるので、押したボタンが残っていれば戻す（キーボード操作向け）
    const selector = btn.dataset.tag ? `[data-tag="${btn.dataset.tag}"]` : `[data-rating="${btn.dataset.rating}"]`;
    renderItems();
    list.querySelector(`li[data-asin="${item.book.asin}"] ${selector}`)?.focus();
    sendSoon();
  });

  // 検索・価格の欄は、入力が落ち着いてから描き直す（1 文字ごとに一覧を描き直さない。日本語の変換中は待ち、確定したら描く。NIH-410）
  let typingTimer;
  const onInput = (id, key, transform = (el) => el.value) => {
    const typed = !(id === 'wl-ku' || id === 'wl-sort' || id === 'wl-tag' || id === 'wl-label' || id === 'wl-price-mark');
    const apply = (e) => {
      if (e.isComposing) return;
      filters[key] = transform(e.target);
      if (key === 'tag') saveFilter(KEYS.tagFilter, filters.tag === 'all' ? null : filters.tag);
      if (!typed) return refilter();
      clearTimeout(typingTimer);
      typingTimer = setTimeout(refilter, TYPING_DEBOUNCE_MS);
    };
    $(id).addEventListener(typed ? 'input' : 'change', apply);
    if (typed) $(id).addEventListener('compositionend', apply);
  };
  onInput('wl-q', 'q');
  // 並べ替え・タグ・価格の印・出版社は、シートの選択肢（ラジオ）を選んだ時点で絞り込む
  const choiceKeys = { 'wl-sort': 'sort', 'wl-tag': 'tag', 'wl-label': 'label', 'wl-price-mark': 'price' };
  sheet.addEventListener('change', (e) => {
    const key = choiceKeys[e.target.name];
    if (!key) return;
    filters[key] = e.target.value;
    if (key === 'tag') saveFilter(KEYS.tagFilter, filters.tag === 'all' ? null : filters.tag);
    refilter();
  });
  // 下から出るシートの開閉。外側（暗い所）を押す・「結果を見る」・Esc で閉じ、閉じたら開いたボタンへフォーカスが戻る（dialog の標準の動き）
  $('wl-filters-summary').addEventListener('click', () => sheet.showModal());
  $('wl-sheet-close').addEventListener('click', () => sheet.close());
  $('wl-sheet-done').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });
  onInput('wl-min', 'min');
  onInput('wl-max', 'max');
  onInput('wl-ku', 'ku', (el) => el.checked);
  $('wl-import-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // 同じファイルをもう一度選んでも読み込めるように
    if (file) importMarks(file);
  });

  // 表紙が無い ASIN では 1x1 の透明画像が返るので、読み込めても外して背表紙の色を見せる
  const dropCover = (e) => {
    if (e.target.tagName === 'IMG' && (e.type === 'error' || e.target.naturalWidth <= 1)) e.target.remove();
  };
  list.addEventListener('load', dropCover, true);
  list.addEventListener('error', dropCover, true);
  strip.addEventListener('load', dropCover, true);
  strip.addEventListener('error', dropCover, true);

  function exportMarks() {
    const s = collectMarks(items, store);
    const status = $('wl-export-status');
    if (!s.items.length) {
      status.textContent = 'ブラウザに保存した変更はありません（表示中のタグ・★・種別は公開データと同じです）。';
      return;
    }
    const f = marksFile(s.items);
    download(f.name, `${JSON.stringify(f.data, null, 2)}\n`, 'application/json');
    store.set(KEYS.exportedAt, String(Date.now()));
    status.textContent = `${f.name} を書き出しました（${s.items.length}件）。PC で「python run.py import-marks ファイルのパス」を実行して取り込むと、「python run.py recommend」でローカル LLM のおすすめを出せます。`;
    toast('書き出しました');
    renderItems();
  }

  async function importMarks(file) {
    const status = $('wl-export-status');
    let parsed;
    try {
      parsed = parseMarksFile(JSON.parse(await file.text()));
    } catch (e) {
      status.textContent = `${file.name} を読み込めませんでした（${e instanceof SyntaxError ? 'JSON の形式ではありません' : e.message}）。「読んだ・評価を書き出す」で保存したファイルを選んでください。`;
      return;
    }
    const r = applyImportedMarks(items, store, parsed);
    const notes = [r.kept && `このファイルより後にこの端末で変えた ${r.kept}件はそのままにしました`, r.skipped && `欲しい本の一覧に無い ${r.skipped}件は飛ばしました`].filter(Boolean);
    status.textContent = `${file.name} から ${r.applied}件のタグ・★・種別を読み込みました${notes.length ? `（${notes.join('。')}）` : ''}。${store.canStore ? '' : 'このブラウザには保存できないため、画面を閉じると元に戻ります。'}`;
    toast('読み込みました');
    renderItems();
    sendSoon();
  }

  renderItems();
  // 前に PC へ届かなかった印（PC とつながっていなかった間に付けたもの）を、画面を開いたときに送り直す
  sendMarks();
}

// 「まとめて買ったらいくらか」。KU・価格なしの本は数えず、混ざっていればその冊数を添える
function totalText(visible) {
  const t = priceTotal(visible);
  if (!t.priced) return '';
  return `・合計 ¥${t.total.toLocaleString('ja-JP')}${t.unpriced ? `（価格なし ${t.unpriced}冊は除く）` : ''}`;
}

function changeBadges(book, marks) {
  const c = priceChange(book, marks);
  if (!c) return '';
  const d = new Date(c.changedAt ?? NaN); // null を渡すと 1970/1/1 になる
  const when = Number.isNaN(d.getTime()) ? '' : `（${d.getMonth() + 1}/${d.getDate()}）`;
  const amount = `¥${Math.abs(c.diff).toLocaleString('ja-JP')}`;
  const before = c.diff !== 0 && book.price !== null ? html`<span class="wl-was">元 ¥${(book.price - c.diff).toLocaleString('ja-JP')}</span>` : '';
  // 色だけで区別しないよう、矢印と文字でも上げ下げを示す（NIH-407）
  const moved = c.diff === 0 ? '' : html`${before} <span class="badge ${c.diff < 0 ? 'down' : 'up'}">${c.diff < 0 ? '↓' : '↑'} ${amount} ${c.diff < 0 ? '値下がり' : '値上がり'}${when}</span>`;
  return html`${moved}${c.lowest ? html` <span class="badge down">最安値</span>` : ''}`;
}

// スクレイピングの履歴から作る価格推移の小さなグラフ（価格のある取得が 2 回以上の本だけ）。最初より安ければ緑、高ければ赤
function sparkline(book) {
  const W = 120;
  const H = 28;
  const s = priceSparkline(book.history, { width: W, height: H, pad: 3 });
  if (!s || s.max === s.min) return ''; // 価格が動いていない本の平らな線は情報にならない
  const yen = (n) => `¥${n.toLocaleString('ja-JP')}`;
  const trend = s.last < s.first ? 'down' : s.last > s.first ? 'up' : '';
  const points = s.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lx, ly] = s.points[s.points.length - 1];
  return html`<svg class="wl-spark ${trend}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="価格の推移（${s.count} 回）: 最高 ${yen(s.max)}・最安 ${yen(s.min)}・最後 ${yen(s.last)}">
    <polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"></polyline>
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.5" fill="currentColor"></circle>
  </svg>`;
}

// スクレイピングの履歴（新しい順）。履歴の無い古いデータでは最終取得日時だけ出す
function historyBlock(book) {
  if (!book.history.length) return book.scrapedAt ? html`<p class="small muted wl-history-none">最終取得: ${dateTimeText(book.scrapedAt)}</p>` : '';
  const rows = [...book.history].sort((a, b) => b.at.localeCompare(a.at));
  const value = (r) => (r.ku ? 'Kindle Unlimited 対象' : r.price === null ? '取得できず' : `¥${r.price.toLocaleString('ja-JP')}`);
  return html`<details class="wl-history">
    <summary>値段を調べた記録（${rows.length} 回・最終 ${dateTimeText(rows[0].at)}）</summary>
    <table><thead><tr><th scope="col">取得日時</th><th scope="col">価格</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td>${dateTimeText(r.at)}</td><td>${value(r)}</td></tr>`)}</tbody></table>
  </details>`;
}

// 購入済みの本に、読み始めたか（本棚の線の数と最後に線を引いた日）を出す
function readingBadge(item) {
  if (!inShelf(item, 'purchased')) return '';
  const r = item.reading;
  if (!r) return html` <span class="badge">まだ線が無い</span>`;
  return html` <span class="badge">線 ${r.count} 本${r.lastHighlightedAt ? `・最終 ${isoDate(r.lastHighlightedAt)}` : ''}</span>`;
}

// 価格を取りに行かなくなった本（マンガ・購入済み・読んだ）は、表示中の価格が古いままだと分かるように理由と最終取得日を出す
const STOP_LABELS = { manga: 'マンガ', purchased: '購入済み', seen: '読んだ本' };
function stoppedNote(item) {
  const reason = priceStopReason(item);
  if (!reason) return '';
  const at = isoDate(item.book.scrapedAt);
  return html`<p class="small muted wl-stopped">${STOP_LABELS[reason]}のため、値段を調べるのをやめています${at ? `（最終取得: ${at}）` : ''}</p>`;
}

// 読書メーターから来た本は、読書メーターの本のページ（他の人の感想・登録数）を開ける
function bookmeterLink(book) {
  const url = bookmeterUrl(book);
  return url ? html`<p class="small wl-bookmeter"><a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="${book.title}（読書メーターで見る）">読書メーターで見る</a></p>` : '';
}

// 付けたタグを、折りたたんだ行でも分かるように 1 つのバッジで出す（読んだは★も）
function tagBadge(marks, value) {
  const label = TAG_LABELS[marks.tag];
  return label ? html` <span class="badge">${label}${marks.tag === 'seen' && value ? ` ★${value}` : ''}</span>` : '';
}

// 1 行の既定の表示は書名・価格・推移・主な印だけにし、タグの付け外し・★・読書メーター・履歴は行ごとの折りたたみに入れる（NIH-408）。
// open: 描き直しの前に開いていた行か（タグを押すと一覧を描き直すため、開いたまま戻す）
// 値下がりストリップの 1 冊。一覧の行と同じく Amazon で開く。順に滑り込む遅れは --i（CSS）で付ける
function stripCard({ asin, title, price, diff, changedAt, book }, i) {
  const d = new Date(changedAt ?? NaN);
  const when = Number.isNaN(d.getTime()) ? '' : `（${d.getMonth() + 1}/${d.getDate()}）`;
  const inner = html`${bookSpine(book, 'wl-cover')}<span class="wl-strip-title">${title}</span><span class="wl-strip-price">¥${price.toLocaleString('ja-JP')}</span><span class="badge down">↓ ¥${Math.abs(diff).toLocaleString('ja-JP')}</span><span class="wl-strip-when">${when ? `${when.slice(1, -1)} に値下がり` : '値下がり'}</span>`;
  return html`<li style="--i:${i}">${asin ? html`<a class="wl-strip-card" href="https://www.amazon.co.jp/dp/${asin}" target="_blank" rel="noopener noreferrer" aria-label="${title}（Amazon で開く）">${inner}</a>` : html`<div class="wl-strip-card">${inner}</div>`}</li>`;
}

function itemRow({ book, marks, reading }, open = false) {
  const cover = bookSpine(book, 'wl-cover');
  const value = parseInt(marks.rating, 10) || 0;
  const text = html`<span class="grow"><span class="title">${book.title}</span><span class="meta">${book.ku ? html`<span class="badge ku">KU</span>` : ''}${tagBadge(marks, value)}${readingBadge({ book, marks, reading })}</span>${sparkline(book)}</span><span class="wl-price-col"><span class="${book.price === null ? 'wl-none' : 'wl-now'}" title="${book.price === null ? formatPrice(book) : ''}">${book.price === null ? (book.ku ? '読み放題' : '未取得') : formatPrice(book)}</span>${changeBadges(book, marks)}</span>`;
  const marksBlock = book.asin
    ? html`<div class="wl-marks">
        <span class="chips" role="group" aria-label="タグ">${Object.entries(TAG_LABELS).map(([k, label]) => html`<button type="button" class="chip wl-tag" data-tag="${k}" aria-pressed="${String(marks.tag === k)}">${label}</button>`)}</span>
        ${marks.tag === 'seen' ? html`<span class="wl-stars" role="group" aria-label="★評価（同じ★をもう一度押すと取り消し）">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" class="icon-btn wl-star ${n <= value ? 'on' : ''}" data-rating="${n}" aria-pressed="${String(n === value)}" aria-label="★${n}">${n <= value ? '★' : '☆'}</button>`)}</span>` : ''}
      </div>`
    : '';
  const inner = html`${marksBlock}${bookmeterLink(book)}${historyBlock(book)}`;
  return html`<li class="wl-item" data-asin="${book.asin}">
    ${book.asin ? html`<a class="wl-main" href="https://www.amazon.co.jp/dp/${book.asin}" target="_blank" rel="noopener noreferrer" aria-label="${book.title}（Amazon で開く）">${cover}${text}</a>` : html`<div class="wl-main">${cover}${text}</div>`}
    ${stoppedNote({ book, marks })}
    ${String(inner).trim() ? html`<details class="wl-more" ${open ? 'open' : ''}><summary aria-label="${book.title} のタグ・履歴" title="タグ・履歴">印・履歴</summary>${inner}</details>` : ''}
  </li>`;
}

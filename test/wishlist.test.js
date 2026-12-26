import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyImportedMarks, cleanupSyncedMarks, collectMarks, filterWishlist, findWishlistBook, formatPrice, inShelf, labelCounts, loadMarks, dropStrip, priceChange, priceTotal, shelfChipHidden, shelfCounts, marksFile, memoryStore, parseMarksFile, openWishlistFilters, parseWishlist, saveMarks, searchWishlist, tagCounts, titleKey, toggleMark, wishlistLabel, wishlistSummary, wishlistTitle } from '../web/core/wishlist.js';

test('wishlistTitle: 区切りの後ろが前半にもう入っている副題なら落とす（全角半角・空白の差は無視）', () => {
  assert.equal(
    wishlistTitle('AWS運用入門 改訂第2版　押さえておきたいAWSの基本と運用ノウハウ ［AWS深掘りガイド］: 押さえておきたいAWSの基本と運用ノウハウ [AWS深掘りガイド]'),
    'AWS運用入門 改訂第2版　押さえておきたいAWSの基本と運用ノウハウ ［AWS深掘りガイド］',
  );
  assert.equal(wishlistTitle('書名 副題：副題'), '書名 副題', '全角の区切りも同じ');
  assert.equal(wishlistTitle('忘却の効用: 「忘れること」で脳は何を得るのか'), '忘却の効用: 「忘れること」で脳は何を得るのか', '普通の副題は変えない');
  assert.equal(wishlistTitle('思考の整理学'), '思考の整理学', '区切りの無い書名は変えない');
  assert.equal(wishlistTitle('書名: '), '書名: ', '後ろが空なら変えない');
});

test('parseWishlist: 同じ副題が 2 回続く書名は重複を除いて読む', () => {
  const { books } = parseWishlist({ format: 'kindle-wishlist', version: 1, books: [{ asin: 'B0AAAAAAA1', title: '書名 副題: 副題' }] });
  assert.equal(books[0].title, '書名 副題');
});

test('titleKey: 括弧のレーベル・版表記と記号・空白を落とす', () => {
  assert.equal(titleKey('731―石井四郎と細菌戦部隊の闇を暴く―（新潮文庫）'), titleKey('731 石井四郎と細菌戦部隊の闇を暴く'));
  assert.equal(titleKey('ＦＡＣＴＦＵＬＮＥＳＳ (日経BP)'), 'factfulness');
  assert.equal(titleKey('サピエンス全史（上）【合本版】'), 'サピエンス全史');
});

test('findWishlistBook: 書名の一致・前方一致で欲しい本を探す（短い書名は完全一致だけ）', () => {
  const { books } = parseWishlist({ format: 'kindle-wishlist', version: 1, books: [
    { asin: 'B0AAAAAAA1', title: '思考の整理学 (ちくま文庫)' },
    { asin: 'B0AAAAAAA2', title: 'ファスト&スロー あなたの意思はどのように決まるか? 上' },
    { asin: 'B0AAAAAAA3', title: '夜' },
  ] });
  assert.deepEqual(findWishlistBook(books, '思考の整理学'), { book: books[0], exact: true });
  assert.deepEqual(findWishlistBook(books, 'ファスト&スロー'), { book: books[1], exact: false }, '前方一致は exact: false（続編・派生本の可能性があるので呼び出し側で表示を分ける）');
  assert.equal(findWishlistBook(books, '夜')?.book.asin, 'B0AAAAAAA3', '完全一致なら短くても見つかる');
  assert.equal(findWishlistBook(books, '夜と霧'), undefined, '短い書名 "夜" を前方一致に使わない');
  assert.equal(findWishlistBook(books, '思考'), undefined, '4 文字以下の書名で前方一致しない');
  assert.equal(findWishlistBook(books, ''), undefined);
  assert.deepEqual(findWishlistBook(books, ['ファスト&スロー', '思考の整理学']), { book: books[0], exact: true }, '候補の書名を複数渡すと、どれかの完全一致を前方一致より優先する');
});

test('filterWishlist と searchWishlist は同じ正規化で当たる（全角英数字の書名・全角の語）', () => {
  const { books } = parseWishlist({ format: 'kindle-wishlist', version: 1, books: [{ asin: 'B0AAAAAAA1', title: 'ＡＩ時代の仕事術' }, { asin: 'B0AAAAAAA2', title: '別の本' }] });
  const items = books.map((book) => ({ book, marks: loadMarks(book, memoryStore()) }));
  for (const q of ['ai', 'ＡＩ 仕事']) {
    assert.deepEqual(searchWishlist(books, q).map((b) => b.asin), ['B0AAAAAAA1'], `searchWishlist: ${q}`);
    assert.deepEqual(filterWishlist(items, { q }).items.map((i) => i.book.asin), ['B0AAAAAAA1'], `filterWishlist: ${q}`);
  }
});

test('searchWishlist: 空白で AND・書名と ASIN・#タグ語は無視', () => {
  const { books } = parseWishlist({ format: 'kindle-wishlist', version: 1, books: [
    { asin: 'B0AAAAAAA1', title: 'すごい本 上' },
    { asin: 'B0AAAAAAA2', title: 'すごい本 下' },
  ] });
  assert.deepEqual(searchWishlist(books, 'すごい 上').map((b) => b.asin), ['B0AAAAAAA1']);
  assert.deepEqual(searchWishlist(books, 'ｂ0aaaaaaa2').map((b) => b.asin), ['B0AAAAAAA2'], '全角・小文字でも当たる');
  assert.deepEqual(searchWishlist(books, 'すごい #習慣').map((b) => b.asin), ['B0AAAAAAA1', 'B0AAAAAAA2']);
  assert.deepEqual(searchWishlist(books, '#習慣'), [], '#タグだけの検索では出さない');
  assert.deepEqual(searchWishlist(books, '  '), []);
});

const book = (over = {}) => ({ asin: 'B0AAAAAAA1', title: '欲しい本', price: 900, ku: false, wanted: true, purchased: false, sources: ['bookmeter'], kind: 'book', tag: '', rating: null, scraped_at: '2026-01-01T00:00:00', ...over });
const data = (books, over = {}) => ({ format: 'kindle-wishlist', version: 1, last_scraped: '2026-01-02T03:04:05', books, ...over });

test('parseWishlist: 形式を確かめて正規化する', () => {
  const w = parseWishlist(data([book(), book({ asin: 'B0AAAAAAA2', ku: true, price: null, tag: 'seen', rating: 4, kind: 'manga' })]));
  assert.equal(w.lastScraped, '2026-01-02T03:04:05');
  assert.equal(w.books.length, 2);
  assert.deepEqual(w.books[0], { asin: 'B0AAAAAAA1', title: '欲しい本', price: 900, ku: false, wanted: true, purchased: false, sources: ['bookmeter'], saved: { tag: '', rating: '', kind: 'book' }, trend: { prev: null, changedAt: null, low: null }, scrapedAt: '2026-01-01T00:00:00', history: [], priceReason: '', bookmeterId: '', publisher: '', label: '', index: 0 });
  assert.deepEqual(w.books[1].saved, { tag: 'seen', rating: '4', kind: 'manga' });
});

test('parseWishlist: どこから来た本か（sources）。知らない値は捨て、項目が無い古いデータは読みたいフラグから推し量る', () => {
  const sources = (over) => parseWishlist(data([book(over)])).books[0].sources;
  assert.deepEqual(sources({ sources: ['kindle', 'bookmeter'] }), ['kindle', 'bookmeter']);
  assert.deepEqual(sources({ sources: ['kindle', 'evil', 1] }), ['kindle']);
  assert.deepEqual(sources({ sources: [] }), []);
  assert.deepEqual(sources({ sources: undefined, wanted: true }), ['bookmeter']);
  assert.deepEqual(sources({ sources: undefined, wanted: false }), ['kindle']);
});

test('parseWishlist: 形式違い・版違いは理由つきで失敗する', () => {
  assert.throws(() => parseWishlist({}), /欲しい本のデータ/);
  assert.throws(() => parseWishlist(data([], { version: 2 })), /版/);
  assert.throws(() => parseWishlist('<!doctype html>'), /欲しい本のデータ/);
});

test('parseWishlist: 不正な値は捨てる（ASIN の形・価格・タグ・★）', () => {
  const w = parseWishlist(data([book({ asin: 'bad', price: -1, tag: '<x>', rating: 9, kind: 'evil' }), book({ asin: 'B0AAAAAAA3', tag: 'wanted', rating: 3 })]));
  assert.equal(w.books[0].asin, '');
  assert.equal(w.books[0].price, null);
  assert.deepEqual(w.books[0].saved, { tag: '', rating: '', kind: 'book' });
  assert.equal(w.books[1].saved.rating, '', '★は「見た」のときだけ');
});

test('parseWishlist: 値動き（前回価格・変わった日時・最安値）は今の価格がある本だけ読む', () => {
  const trend = { price_prev: 1200, price_changed_at: '2026-09-30T09:00:00', price_low: 900 };
  const w = parseWishlist(data([
    book({ ...trend }),
    book({ asin: 'B0AAAAAAA2', price: null, ku: true, ...trend }),
    book({ asin: 'B0AAAAAAA3', price_prev: 'x', price_changed_at: 5, price_low: -1 }),
  ]));
  assert.deepEqual(w.books[0].trend, { prev: 1200, changedAt: '2026-09-30T09:00:00', low: 900 });
  assert.equal(w.books[1].trend, null, 'KU・価格なしは比べられない');
  const ku = parseWishlist(data([book({ ku: true, price: 700, ...trend })])).books[0];
  assert.equal(ku.price, null, 'KU の本は価格があっても数えない（画面は Kindle Unlimited 対象と出す）');
  assert.equal(ku.trend, null);
  assert.deepEqual(w.books[2].trend, { prev: null, changedAt: null, low: null }, '不正な値は捨てる');
});

test('priceChange: 前回から値下がり・値上がりした額と、記録上の最安値かどうか', () => {
  const at = '2026-09-30T09:00:00';
  assert.deepEqual(priceChange({ price: 900, trend: { prev: 1200, changedAt: at, low: 900 } }), { diff: -300, changedAt: at, lowest: true });
  assert.deepEqual(priceChange({ price: 1500, trend: { prev: 1300, changedAt: at, low: 1100 } }), { diff: 200, changedAt: at, lowest: false });
  assert.equal(priceChange({ price: 900, trend: { prev: null, changedAt: null, low: 900 } }), null, '一度も変わっていなければ出さない');
  assert.equal(priceChange({ price: null, trend: null }), null);
  assert.equal(priceChange({ price: 900, trend: null }), null, '古いデータ（値動きの項目なし）');
  assert.deepEqual(priceChange({ price: 900, trend: { prev: 900, changedAt: at, low: 900 } }), { diff: 0, changedAt: at, lowest: true }, '差が 0 でも最安値は判定する');
});

test('loadMarks: ブラウザに保存したタグ・★・種別が公開データより優先される（旧画面と同じキー）', () => {
  const [b] = parseWishlist(data([book({ tag: 'wanted' })])).books;
  const store = memoryStore({ 'book-tag:B0AAAAAAA1': 'seen', 'book-rating:B0AAAAAAA1': '5', 'book-kind:B0AAAAAAA1': 'manga' });
  assert.deepEqual(loadMarks(b, store), { tag: 'seen', rating: '5', kind: 'manga' });
  assert.deepEqual(loadMarks(b, memoryStore()), { tag: 'wanted', rating: '', kind: 'book' });
  assert.deepEqual(loadMarks(b, memoryStore({ 'book-tag:B0AAAAAAA1': '' })), { tag: '', rating: '', kind: 'book' }, '外したタグも保存値が勝つ');
  assert.deepEqual(loadMarks(b, memoryStore({ 'book-tag:B0AAAAAAA1': 'bogus', 'book-kind:B0AAAAAAA1': 'x' })), { tag: 'wanted', rating: '', kind: 'book' });
  assert.equal(loadMarks(b, memoryStore({ 'book-rating:B0AAAAAAA1': '3' })).rating, '', '★は「見た」のときだけ');
});

test('toggleMark: タグ・★・種別の付け外し', () => {
  const m = { tag: '', rating: '', kind: 'book' };
  assert.deepEqual(toggleMark(m, { tag: 'seen' }), { marks: { tag: 'seen', rating: '', kind: 'book' }, group: 'tag' });
  assert.deepEqual(toggleMark({ ...m, tag: 'seen', rating: '3' }, { tag: 'seen' }).marks, m, '同じタグで外すと★も消える');
  assert.deepEqual(toggleMark({ ...m, tag: 'seen', rating: '3' }, { tag: 'wanted' }).marks.rating, '');
  assert.deepEqual(toggleMark({ ...m, tag: 'seen' }, { rating: '4' }).marks.rating, '4');
  assert.deepEqual(toggleMark({ ...m, tag: 'seen', rating: '4' }, { rating: '4' }).marks.rating, '', '同じ★で取り消し');
  assert.deepEqual(toggleMark(m, { kind: true }), { marks: { ...m, kind: 'manga' }, group: 'kind' });
});

test('saveMarks: 旧画面と同じキーに書き、押した時刻を残す', () => {
  const store = memoryStore();
  saveMarks(store, 'B0AAAAAAA1', { tag: 'seen', rating: '4', kind: 'manga' }, 'tag', 1000);
  assert.deepEqual(store.dump(), { 'book-tag:B0AAAAAAA1': 'seen', 'book-rating:B0AAAAAAA1': '4', 'book-mark-at:B0AAAAAAA1': '1000' });
  saveMarks(store, 'B0AAAAAAA1', { tag: 'seen', rating: '4', kind: 'manga' }, 'kind', 2000);
  assert.equal(store.get('book-kind:B0AAAAAAA1'), 'manga');
  assert.equal(store.get('book-mark-at:B0AAAAAAA1'), '2000');
});

test('cleanupSyncedMarks: 書き出し済みで公開データに追いついた保存値だけ消す', () => {
  const [b] = parseWishlist(data([book({ tag: 'wanted' })])).books;
  const synced = memoryStore({ 'book-tag:B0AAAAAAA1': 'wanted', 'book-rating:B0AAAAAAA1': '', 'book-mark-at:B0AAAAAAA1': '100', 'book-marks-exported-at': '200' });
  assert.equal(cleanupSyncedMarks(synced, b), true);
  assert.deepEqual(synced.dump(), { 'book-marks-exported-at': '200' });
  const unexported = memoryStore({ 'book-tag:B0AAAAAAA1': 'wanted', 'book-mark-at:B0AAAAAAA1': '300', 'book-marks-exported-at': '200' });
  assert.equal(cleanupSyncedMarks(unexported, b), false);
  const differs = memoryStore({ 'book-tag:B0AAAAAAA1': 'seen', 'book-mark-at:B0AAAAAAA1': '100', 'book-marks-exported-at': '200' });
  assert.equal(cleanupSyncedMarks(differs, b), false);
});

function items(store = memoryStore()) {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: 'すごい本 上', price: 1200, wanted: true, sources: ['kindle', 'bookmeter'] }),
    book({ asin: 'B0AAAAAAA2', title: 'まんが 1巻', price: null, ku: true, wanted: false, sources: ['kindle'], kind: 'manga' }),
    book({ asin: 'B0AAAAAAA3', title: 'あの本', price: 500, wanted: false, sources: ['kindle'], purchased: true }),
    book({ asin: 'B0AAAAAAA4', title: '価格なし', price: null, wanted: true, sources: ['bookmeter'] }),
  ]));
  return w.books.map((b) => ({ book: b, marks: loadMarks(b, store) }));
}
const asins = (r) => r.items.map((i) => i.book.asin.slice(-1)).join('');

test('filterWishlist: 分類・検索（空白で AND・ASIN も対象）', () => {
  assert.equal(asins(filterWishlist(items(), {})), '124', '購入済みは「すべて」に入れない（NIH-425）');
  assert.equal(asins(filterWishlist(items(), { shelf: 'kindle' })), '12', '購入済みは Kindle に入れない');
  assert.equal(asins(filterWishlist(items(), { shelf: 'bookmeter' })), '14', '両方から来た本は両方に入る');
  assert.equal(asins(filterWishlist(items(), { shelf: 'purchased' })), '3');
  assert.equal(asins(filterWishlist(items(), { shelf: 'wanted' })), '124', '廃止した「読みたい」の分類は「すべて」と同じ');
  assert.equal(asins(filterWishlist(items(), { q: 'すごい 上' })), '1');
  assert.equal(asins(filterWishlist(items(), { q: 'すごい 下' })), '');
  assert.equal(asins(filterWishlist(items(), { shelf: 'purchased', q: 'b0aaaaaaa3' })), '3');
});

test('filterWishlist: KU・価格帯（価格なしは除外）・逆転した価格帯は無視して知らせる', () => {
  assert.equal(asins(filterWishlist(items(), { ku: true })), '2');
  assert.equal(asins(filterWishlist(items(), { min: '600' })), '1');
  assert.equal(asins(filterWishlist(items(), { shelf: 'purchased', max: '600' })), '3');
  const r = filterWishlist(items(), { min: '1000', max: '100' });
  assert.equal(r.priceRangeInvalid, true);
  assert.equal(asins(r), '124');
});

test('filterWishlist: タグ・種別の絞り込み（廃止した「読みたくない」はタグなしとして扱う）', () => {
  const store = memoryStore({ 'book-tag:B0AAAAAAA1': 'unwanted', 'book-tag:B0AAAAAAA4': 'seen', 'book-rating:B0AAAAAAA4': '5' });
  assert.equal(asins(filterWishlist(items(store), { tag: 'seen' })), '4');
  assert.equal(asins(filterWishlist(items(store), { tag: 'hide-unwanted' })), '124', '廃止した選択肢は「すべて」と同じ');
  assert.equal(asins(filterWishlist(items(store), { tag: 'untagged' })), '12');
  assert.equal(asins(filterWishlist(items(store), { kind: 'manga' })), '2');
  assert.equal(asins(filterWishlist(items(store), { kind: 'book' })), '14');
});

test('filterWishlist: 並べ替え（価格なしは常に後ろ・評価は★→見た→その他）', () => {
  // 購入済みは「すべて」に出ないので、3 を購入済みでない本にして 4 冊で並べる
  const unbought = (store) => items(store).map((i) => (i.book.asin === 'B0AAAAAAA3' ? { ...i, book: { ...i.book, purchased: false } } : i));
  assert.equal(asins(filterWishlist(unbought(), { sort: 'price-asc' })), '3124');
  assert.equal(asins(filterWishlist(unbought(), { sort: 'price-desc' })), '1324');
  assert.equal(asins(filterWishlist(unbought(), { sort: 'title' })), '3124');
  const store = memoryStore({ 'book-tag:B0AAAAAAA2': 'seen', 'book-tag:B0AAAAAAA4': 'seen', 'book-rating:B0AAAAAAA4': '3' });
  assert.equal(asins(filterWishlist(unbought(store), { sort: 'rating' })), '4213');
});

test('filterWishlist: スクレイピングの最新順（取得日時が新しい順・日時なしは後ろ）', () => {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', scraped_at: '2026-09-23T12:00:00' }),
    book({ asin: 'B0AAAAAAA2', scraped_at: null }),
    book({ asin: 'B0AAAAAAA3', scraped_at: '2026-10-01T08:00:00' }),
    book({ asin: 'B0AAAAAAA4', scraped_at: '2026-09-25T09:00:00' }),
  ]));
  const list = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.equal(asins(filterWishlist(list, { sort: 'scraped-desc' })), '3412');
});

test('parseWishlist: スクレイピングの履歴（price_history）を読み、不正な行は捨てる', () => {
  const history = [
    { at: '2026-09-20T10:00:00', price: 1200, ku: false },
    { at: '2026-09-25T10:00:00', price: null, ku: true },
    { at: 5, price: 900 },
    { at: '2026-09-30T10:00:00', price: -3, ku: 'x' },
    null,
  ];
  const [b] = parseWishlist(data([book({ price_history: history })])).books;
  assert.deepEqual(b.history, [
    { at: '2026-09-20T10:00:00', price: 1200, ku: false },
    { at: '2026-09-25T10:00:00', price: null, ku: true },
    { at: '2026-09-30T10:00:00', price: null, ku: false },
  ]);
  assert.deepEqual(parseWishlist(data([book({ price_history: 'bad' })])).books[0].history, [], '古いデータ（履歴なし）は空');
});

test('loadMarks: 廃止した「読みたくない」タグは無視する', () => {
  const [b] = parseWishlist(data([book({ tag: 'unwanted' })])).books;
  assert.equal(b.saved.tag, '');
  assert.equal(loadMarks(b, memoryStore({ 'book-tag:B0AAAAAAA1': 'unwanted' })).tag, '');
  const [wanted] = parseWishlist(data([book({ tag: 'wanted' })])).books;
  assert.equal(loadMarks(wanted, memoryStore({ 'book-tag:B0AAAAAAA1': 'unwanted' })).tag, '', 'このブラウザで外した公開データのタグを復活させない');
});

test('parseMarksFile: 廃止した「読みたくない」はタグなしとして読み込む', () => {
  const { entries } = parseMarksFile({ format: 'kindle-marks', version: 1, items: [{ asin: 'B0CNT00001', tag: 'unwanted', rating: 3 }] });
  assert.deepEqual(entries, [{ asin: 'B0CNT00001', tag: '', rating: '' }]);
});

test('inShelf / shelfCounts: 「購入済み」タグを付けた本は購入済みに移り、Kindle・読書メーターから外れる', () => {
  const store = memoryStore({ 'book-tag:B0AAAAAAA1': 'purchased' });
  const list = items(store);
  assert.equal(asins(filterWishlist(list, { shelf: 'purchased' })), '13');
  assert.equal(asins(filterWishlist(list, { shelf: 'kindle' })), '2');
  assert.equal(asins(filterWishlist(list, { shelf: 'bookmeter' })), '4');
  assert.deepEqual(shelfCounts(list), { all: 2, kindle: 1, bookmeter: 1, purchased: 2 });
  assert.deepEqual(shelfCounts(items()), { all: 3, kindle: 2, bookmeter: 2, purchased: 1 }, 'タグが無ければ公開データどおり');
  assert.equal(inShelf(list[0], 'all'), false);
});

test('inShelf: 購入済み（公開データ・このブラウザのタグ）の本は「すべて」に出さず、「購入済み」でだけ見る（NIH-425）', () => {
  const list = items(memoryStore({ 'book-tag:B0AAAAAAA1': 'purchased' }));
  assert.equal(asins(filterWishlist(list, {})), '24');
  assert.equal(asins(filterWishlist(list, { shelf: 'all' })), '24');
  assert.equal(asins(filterWishlist(list, { shelf: 'purchased' })), '13');
});

test('shelfChipHidden: 0 冊の分類のチップは隠す（「すべて」と、いま選んでいる分類は 0 冊でも隠さない）', () => {
  assert.equal(shelfChipHidden('purchased', 0, 'all'), true);
  assert.equal(shelfChipHidden('kindle', 0, 'all'), true);
  assert.equal(shelfChipHidden('purchased', 1, 'all'), false);
  assert.equal(shelfChipHidden('all', 0, 'all'), false, '「すべて」は 0 冊でも出す');
  assert.equal(shelfChipHidden('purchased', 0, 'purchased'), false, '選んだまま隠れて戻れなくならないように');
});

test('priceTotal: 表示中の本の合計金額（KU・価格なしは数えず、その冊数も返す）', () => {
  assert.deepEqual(priceTotal(items()), { total: 1700, priced: 2, unpriced: 2 });
  assert.deepEqual(priceTotal([]), { total: 0, priced: 0, unpriced: 0 });
});

test('formatPrice: KU・価格なし・通常', () => {
  assert.equal(formatPrice({ ku: true, price: null }), 'Kindle Unlimited 対象');
  assert.equal(formatPrice({ ku: false, price: null }), '価格情報なし');
  assert.equal(formatPrice({ ku: false, price: 1234 }), '¥1,234');
});

test('collectMarks / marksFile: 押した項目だけを kindle-marks v1 で書き出す', () => {
  const store = memoryStore({ 'book-tag:B0AAAAAAA1': 'seen', 'book-rating:B0AAAAAAA1': '4', 'book-mark-at:B0AAAAAAA1': '500', 'book-kind:B0AAAAAAA2': 'book', 'book-mark-at:B0AAAAAAA2': '50', 'book-marks-exported-at': '100' });
  const s = collectMarks(items(store), store);
  assert.deepEqual([s.seen, s.rated, s.unexported], [1, 1, 1]);
  assert.deepEqual(s.items, [
    { asin: 'B0AAAAAAA1', title: 'すごい本 上', tag: 'seen', rating: 4 },
    { asin: 'B0AAAAAAA2', title: 'まんが 1巻', kind: 'book' },
  ]);
  const f = marksFile(s.items, new Date(2026, 8, 27, 7, 5));
  assert.equal(f.name, 'kindle-marks-20260927-0705.json');
  assert.deepEqual(Object.keys(f.data), ['format', 'version', 'exported_at', 'items']);
  assert.equal(f.data.format, 'kindle-marks');
  assert.equal(f.data.version, 1);
});

test('collectMarks: 保存できないブラウザでは公開データとの差を書き出す', () => {
  const list = items();
  list[0].marks = { ...list[0].marks, tag: 'wanted' };
  const s = collectMarks(list, memoryStore(), { canStore: false });
  assert.deepEqual(s.items, [{ asin: 'B0AAAAAAA1', title: 'すごい本 上', tag: 'wanted', rating: null }]);
  assert.equal(s.unexported, 1);
});

test('wishlistSummary: ホームに出す件数と Kindle Unlimited で読める本（購入済み・読んだを除き、読みたいを先頭に最大 3 冊）', () => {
  const { books } = parseWishlist({ format: 'kindle-wishlist', version: 1, books: [
    { asin: 'B0AAAAAAA1', title: 'KU 1', ku: true },
    { asin: 'B0AAAAAAA2', title: '通常', price: 990 },
    { asin: 'B0AAAAAAA3', title: 'KU 購入済み', ku: true, purchased: true },
    { asin: 'B0AAAAAAA4', title: 'KU 読みたくない', ku: true },
    { asin: 'B0AAAAAAA5', title: 'KU 見た', ku: true, tag: 'seen', rating: 4 },
    { asin: 'B0AAAAAAA6', title: 'KU 2', ku: true },
    { asin: 'B0AAAAAAA7', title: 'KU 読みたい（公開データ）', ku: true, wanted: true },
    { asin: 'B0AAAAAAA8', title: 'KU 3', ku: true },
    { asin: 'B0AAAAAAA9', title: 'KU 購入済み（このブラウザのタグ）', ku: true },
  ] });
  const store = memoryStore({ 'book-tag:B0AAAAAAA4': 'unwanted', 'book-tag:B0AAAAAAA9': 'purchased', 'book-tag:B0AAAAAAA8': 'wanted' });
  const items = books.map((book) => ({ book, marks: loadMarks(book, store) }));
  const s = wishlistSummary(items);
  assert.equal(s.total, 7, '購入済み（公開データ・このブラウザのタグ）は数えない（NIH-425）');
  // 件数は「KU のみ」で絞り込んだ欲しい本の画面（#/wishlist?ku=1）と同じ数にする
  assert.equal(s.kuCount, filterWishlist(items, { ku: true }).items.length);
  assert.equal(s.kuCount, 6);
  assert.deepEqual(s.picks.map((b) => b.asin), ['B0AAAAAAA7', 'B0AAAAAAA8', 'B0AAAAAAA1']);
  assert.deepEqual(wishlistSummary([]), { total: 0, kuCount: 0, dropCount: 0, picks: [] });
});

const TAGGED = { format: 'kindle-wishlist', version: 1, books: [
  { asin: 'B0CNT00001', title: '本1', tag: 'unwanted' },
  { asin: 'B0CNT00002', title: '本2', tag: 'seen', rating: 4 },
  { asin: 'B0CNT00003', title: '本3' },
  { asin: 'B0CNT00004', title: '本4', tag: 'wanted' },
] };

test('tagCounts: タグの絞り込みの選択肢ごとに、選ぶと出る件数を返す', () => {
  const { books } = parseWishlist(TAGGED);
  const items = books.map((book) => ({ book, marks: loadMarks(book, memoryStore({ 'book-tag:B0CNT00003': 'purchased' })) }));
  // 画面と同じく、いまの分類（すべて）に入る本で数える。「購入済み」タグの本は分類「購入済み」へ移る
  const counts = tagCounts(items.filter((item) => inShelf(item, 'all')));
  assert.deepEqual(counts, { all: 3, wanted: 1, purchased: 0, seen: 1, untagged: 1 }, '廃止した「読みたくない」の本はタグなし');
  for (const [filter, n] of Object.entries(counts)) {
    assert.equal(filterWishlist(items, { tag: filter }).items.length, n, `絞り込みの結果と件数が一致する: ${filter}`);
  }
});

test('parseMarksFile: 書き出しファイル（kindle-marks v1）を確かめ、使える項目だけ返す', () => {
  const file = marksFile([
    { asin: 'B0CNT00001', title: '本1', tag: 'seen', rating: 5 },
    { asin: 'B0CNT00002', title: '本2', kind: 'manga' },
    { asin: 'B0CNT00003', title: '本3', tag: '', rating: null },
    { asin: 'B0CNT00004', title: '本4', tag: 'wanted', rating: 3 },
    { asin: 'bad', tag: 'seen' },
    { asin: 'B0CNT00005', tag: 'bogus', kind: 'novel' },
  ]).data;
  assert.deepEqual(parseMarksFile(JSON.parse(JSON.stringify(file))).entries, [
    { asin: 'B0CNT00001', tag: 'seen', rating: '5' },
    { asin: 'B0CNT00002', kind: 'manga' },
    { asin: 'B0CNT00003', tag: '', rating: '' },
    { asin: 'B0CNT00004', tag: 'wanted', rating: '' },
  ]);
  assert.equal(parseMarksFile(file).exportedAt, Date.parse(file.exported_at), '書き出した時刻も返す（端末側の新しい変更を上書きしないため）');
  assert.equal(parseMarksFile({ format: 'kindle-marks', version: 1, items: [] }).exportedAt, 0);
  assert.throws(() => parseMarksFile({ format: 'kindle-wishlist', version: 1, books: [] }), /書き出したタグのファイル/);
  assert.throws(() => parseMarksFile(null), /書き出したタグのファイル/);
  assert.throws(() => parseMarksFile({ format: 'kindle-marks', version: 2, items: [] }), /版（2）/);
});

test('applyImportedMarks: 読み込んだタグ・★・種別をブラウザに保存し、書き出すと同じ内容に戻る（端末の移し替え）', () => {
  const { books } = parseWishlist(TAGGED);
  // 移し元の端末
  const from = memoryStore();
  const fromItems = books.map((book) => ({ book, marks: loadMarks(book, from) }));
  saveMarks(from, 'B0CNT00001', { tag: 'seen', rating: '5', kind: 'book' }, 'tag', 1);
  saveMarks(from, 'B0CNT00003', { tag: '', rating: '', kind: 'manga' }, 'kind', 1);
  for (const item of fromItems) item.marks = loadMarks(item.book, from);
  const file = JSON.parse(JSON.stringify(marksFile(collectMarks(fromItems, from).items).data));

  // 移し先の端末（何も保存していない）。一覧に無い本は飛ばす
  file.items.push({ asin: 'B0NOTLIST1', title: '一覧に無い本', tag: 'wanted', rating: null });
  const to = memoryStore();
  const toItems = books.map((book) => ({ book, marks: loadMarks(book, to) }));
  const result = applyImportedMarks(toItems, to, parseMarksFile(file), 2);
  assert.deepEqual(result, { applied: 2, skipped: 1, kept: 0 });
  assert.deepEqual(toItems[0].marks, { tag: 'seen', rating: '5', kind: 'book' });
  assert.equal(toItems[2].marks.kind, 'manga');
  assert.deepEqual(toItems[1].marks, { tag: 'seen', rating: '4', kind: 'book' }, 'ファイルに無い本はそのまま');
  assert.equal(to.get('book-tag:B0NOTLIST1'), null);
  // 画面を開き直しても（保存値から読み直しても）同じ
  assert.deepEqual(loadMarks(books[0], to), { tag: 'seen', rating: '5', kind: 'book' });
  assert.deepEqual(collectMarks(toItems, to).items, collectMarks(fromItems, from).items);
});

test('applyImportedMarks: ファイルを書き出した後にこの端末で変えた本は上書きしない（書き出していない唯一の変更を消さない）', () => {
  const { books } = parseWishlist(TAGGED);
  const store = memoryStore();
  const items = books.map((book) => ({ book, marks: loadMarks(book, store) }));
  const exportedAt = Date.parse('2026-10-01T00:00:00Z');
  // 本3: ファイルより後に「見た ★5」を付けた / 本4: ファイルより前に変えた
  saveMarks(store, 'B0CNT00003', { tag: 'seen', rating: '5', kind: 'book' }, 'tag', exportedAt + 1000);
  saveMarks(store, 'B0CNT00004', { tag: 'purchased', rating: '', kind: 'book' }, 'tag', exportedAt - 1000);
  for (const item of items) item.marks = loadMarks(item.book, store);
  const file = { format: 'kindle-marks', version: 1, exported_at: new Date(exportedAt).toISOString(), items: [
    { asin: 'B0CNT00003', tag: 'wanted', rating: null },
    { asin: 'B0CNT00004', tag: 'wanted', rating: null },
  ] };
  const result = applyImportedMarks(items, store, parseMarksFile(file), exportedAt + 5000);
  assert.deepEqual(result, { applied: 1, skipped: 0, kept: 1 });
  assert.deepEqual(loadMarks(books[2], store), { tag: 'seen', rating: '5', kind: 'book' }, '新しい方（端末）が残る');
  assert.equal(items[2].marks.tag, 'seen');
  assert.equal(loadMarks(books[3], store).tag, 'wanted', '古い方（端末）はファイルで戻す');
});

test('openWishlistFilters: おすすめの「購入済み」から来たリンク（shelf=purchased）は分類「購入済み」で開く。知らない分類は「すべて」（NIH-425）', () => {
  const list = items();
  const opened = openWishlistFilters({}, null, { q: 'B0AAAAAAA3', shelf: 'purchased' }).filters;
  assert.equal(opened.shelf, 'purchased');
  assert.equal(asins(filterWishlist(list, opened)), '3', '購入済みの本がリンク先に出る');
  assert.equal(openWishlistFilters({}, null, { q: 'x', shelf: 'nope' }).filters.shelf, 'all');
  assert.equal(openWishlistFilters({}, null, { q: 'x' }).filters.shelf, 'all');
});

test('openWishlistFilters: リンクから開いた条件は描き直しで戻さず、普通に開き直したらリンク前の条件に戻す', () => {
  const normal = { shelf: 'kindle', q: '自分の語', sort: 'price-asc', ku: false, min: '100', max: '900', tag: 'seen', kind: 'manga' };
  // ホームの「Kindle Unlimited 対象をすべて見る」から開く: KU だけで絞り込み、それまでの条件は取っておく
  let s = openWishlistFilters(normal, null, { ku: true });
  assert.deepEqual(s.filters, { shelf: 'all', reading: 'all', q: '', sort: 'default', ku: true, min: '', max: '', tag: 'all', kind: 'all', label: '', price: 'all' });
  assert.equal(s.normal, normal);
  // リンク先で利用者が条件を変えた後、同期などで同じ画面を描き直しても変えた条件のまま
  const changed = { ...s.filters, shelf: 'kindle', q: '猫' };
  s = openWishlistFilters(changed, s.normal, { ku: true, refresh: true });
  assert.equal(s.filters, changed);
  assert.equal(s.normal, normal);
  // 別の画面から同じリンクをもう一度押したら、リンクの条件で開き直す（リンクに出した件数と合わせる）
  s = openWishlistFilters(changed, s.normal, { ku: true });
  assert.equal(s.filters.q, '');
  assert.equal(s.filters.shelf, 'all');
  assert.equal(s.normal, normal, 'リンクを続けて開いても、取っておくのは最初のリンクの前の条件');
  // 検索のリンクに移っても同じ
  s = openWishlistFilters(s.filters, s.normal, { q: '本' });
  assert.equal(s.filters.q, '本');
  assert.equal(s.filters.ku, false);
  // 普通に開き直すと、リンク前の条件にそのまま戻る
  assert.deepEqual(openWishlistFilters(s.filters, s.normal, {}), { filters: normal, normal: null });
  // 普通に開いているときは条件を変えない（描き直しでも同じ）
  assert.deepEqual(openWishlistFilters(normal, null, {}), { filters: normal, normal: null });
  assert.deepEqual(openWishlistFilters(normal, null, { refresh: true }), { filters: normal, normal: null });
});

test('filterWishlist: 値下がり額が大きい順（値下がりした本が先・値上がり / 変化なし / 価格なしは元の順で後ろ）', () => {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: '値上がり', price: 1500, price_prev: 1200 }),
    book({ asin: 'B0AAAAAAA2', title: '少し値下がり', price: 900, price_prev: 1000 }),
    book({ asin: 'B0AAAAAAA3', title: '変化なし', price: 800 }),
    book({ asin: 'B0AAAAAAA4', title: '大きく値下がり', price: 500, price_prev: 1500 }),
    book({ asin: 'B0AAAAAAA5', title: 'KU', price: null, ku: true }),
    book({ asin: 'B0AAAAAAA6', title: '同じ額の値下がり', price: 400, price_prev: 500 }),
  ]));
  const list = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.equal(asins(filterWishlist(list, { sort: 'price-drop' })), '426135', '同じ下げ幅は元の順');
});

test('filterWishlist: 価格の印（値下がりした・最安値・取得できず）で絞り込み、選択肢ごとの件数を数える（NIH-138）', async () => {
  const { PRICE_MARK_LABELS, priceMarkCounts } = await import('../web/core/wishlist.js');
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: '値下がりして最安値', price: 500, price_prev: 800, price_low: 500 }),
    book({ asin: 'B0AAAAAAA2', title: '値上がり', price: 1200, price_prev: 1000, price_low: 900 }),
    book({ asin: 'B0AAAAAAA3', title: '値下がりしたが最安値ではない', price: 700, price_prev: 900, price_low: 600 }),
    book({ asin: 'B0AAAAAAA4', title: '取得に失敗', price: null, price_reason: 'blocked' }),
    book({ asin: 'B0AAAAAAA5', title: 'KU', price: null, ku: true }),
    book({ asin: 'B0AAAAAAA6', title: '値動きなし', price: 800 }),
    book({ asin: 'B0AAAAAAA7', title: '理由なしの価格なし', price: null }),
  ]));
  const list = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.deepEqual(Object.keys(PRICE_MARK_LABELS), ['all', 'drop', 'lowest', 'missing']);
  assert.equal(asins(filterWishlist(list, { price: 'drop' })), '13', '前回より安い本だけ（値上がり・値動きなしは出ない）');
  assert.equal(asins(filterWishlist(list, { price: 'lowest' })), '1', 'カードの「最安値」バッジと同じ本');
  assert.equal(asins(filterWishlist(list, { price: 'missing' })), '47', 'KU でなく価格の無い本（KU は出さない）');
  assert.equal(asins(filterWishlist(list, { price: 'all' })), '1234567');
  assert.equal(asins(filterWishlist(list, { price: '不明な値' })), '1234567', '知らない値は絞り込まない');
  assert.equal(asins(filterWishlist(list, { price: 'drop', sort: 'price-desc' })), '31', 'ほかの並べ替えと組み合わせられる');
  assert.deepEqual(priceMarkCounts(list), { all: 7, drop: 2, lowest: 1, missing: 2 });
  for (const [mark, n] of Object.entries(priceMarkCounts(list))) {
    assert.equal(filterWishlist(list, { price: mark }).items.length, n, `件数と絞り込みの結果が一致する: ${mark}`);
  }
  assert.deepEqual(priceTotal(filterWishlist(list, { price: 'drop' }).items), { total: 1200, priced: 2, unpriced: 0 }, '合計金額は絞り込んだ本だけで出る');
});

test('openWishlistFilters: リンクから開いたときは価格の印の条件も外す（NIH-138）', () => {
  const s = openWishlistFilters({ q: '', ku: false, price: 'drop' }, null, { q: '本' });
  assert.equal(s.filters.price, 'all');
  assert.equal(s.normal.price, 'drop', '普通に開き直したら戻す');
});

test('openWishlistFilters: ホームの「値下がりした N 冊を見る」（price=drop）は価格の印だけで絞って開き、普通に開き直したら戻す（NIH-158）', () => {
  const normal = { shelf: 'kindle', q: '自分の語', sort: 'price-asc', ku: true, min: '100', max: '900', tag: 'seen', kind: 'manga', label: 'x', price: 'missing' };
  const s = openWishlistFilters(normal, null, { price: 'drop' });
  assert.deepEqual(s.filters, { shelf: 'all', reading: 'all', q: '', sort: 'default', ku: false, min: '', max: '', tag: 'all', kind: 'all', label: '', price: 'drop' });
  assert.equal(s.normal, normal);
  assert.deepEqual(openWishlistFilters(s.filters, s.normal, {}), { filters: normal, normal: null }, '普通に開き直すとリンク前の条件');
  // 知らない値・all はリンクとして扱わない（いまの条件のまま）
  assert.deepEqual(openWishlistFilters(normal, null, { price: 'all' }), { filters: normal, normal: null });
  assert.deepEqual(openWishlistFilters(normal, null, { price: '不明な値' }), { filters: normal, normal: null });
});

test('wishlistSummary: dropCount は価格の印「値下がりした」で絞った価格チェックの件数と同じ（NIH-158）', () => {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: '値下がり', price: 500, price_prev: 800 }),
    book({ asin: 'B0AAAAAAA2', title: '値上がり', price: 1200, price_prev: 1000 }),
    book({ asin: 'B0AAAAAAA3', title: '購入済みで値下がり', price: 700, price_prev: 900, purchased: true }),
    book({ asin: 'B0AAAAAAA4', title: 'KU', price: null, ku: true }),
  ]));
  const items = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  const s = wishlistSummary(items);
  assert.equal(s.dropCount, 1, '購入済みの本の値下がりは数えない（価格を取りに行かない。NIH-355 / 一覧にも出さない。NIH-425）');
  const opened = openWishlistFilters({}, null, { price: 'drop' }).filters;
  assert.equal(filterWishlist(items, opened).items.length, s.dropCount, 'リンクに出した件数と開いた件数が一致する');
});

test('積読: 購入済みの本を本棚と ASIN（無ければ書名）で照合し、「まだ線が無い」「読書中」に分けて絞り込む', async () => {
  const { readingLookup, readingCounts } = await import('../web/core/wishlist.js');
  const wl = parseWishlist({
    format: 'kindle-wishlist',
    version: 1,
    books: [
      { asin: 'B0RD000001', title: '線を引いた本', purchased: true },
      { asin: 'B0RD000002', title: '積んだ本', purchased: true },
      { asin: 'B0RD000003', title: '書名で一致する本（新潮文庫）', purchased: true },
      { asin: 'B0RD000004', title: '欲しいだけの本', wanted: true },
    ],
  });
  // listBooks の結果（線のある本だけ）
  const shelf = [
    { asin: 'B0RD000001', title: '別の書名', count: 12, lastHighlightedAt: '2026-09-30T10:00:00.000Z' },
    { asin: '', title: '書名で一致する本', count: 1, lastHighlightedAt: '2026-08-01T00:00:00.000Z' },
    { asin: 'B0RD000004', title: '欲しいだけの本', count: 3, lastHighlightedAt: '2026-07-01T00:00:00.000Z' },
  ];
  const lookup = readingLookup(shelf);
  const its = wl.books.map((book) => ({ book, marks: loadMarks(book, memoryStore()), reading: lookup(book) }));
  assert.deepEqual(its[0].reading, { count: 12, lastHighlightedAt: '2026-09-30T10:00:00.000Z' });
  assert.equal(its[1].reading, null);
  assert.equal(its[2].reading.count, 1, '本棚側に ASIN が無くても書名で照合する');
  assert.deepEqual(readingCounts(its), { all: 3, unread: 1, reading: 2 }, '数えるのは購入済みだけ');
  const titles = (f) => filterWishlist(its, f).items.map((i) => i.book.title);
  assert.deepEqual(titles({ shelf: 'purchased', reading: 'unread' }), ['積んだ本']);
  assert.deepEqual(titles({ shelf: 'purchased', reading: 'reading' }), ['線を引いた本', '書名で一致する本（新潮文庫）']);
  assert.equal(titles({ shelf: 'all', reading: 'unread' }).length, 1, '購入済み以外の分類では使わない（「すべて」には購入済みが入らない）');
});

test('Amazon の URL: おすすめの書名で Kindle ストアを検索する URL を作り、ASIN があれば商品ページにする', async () => {
  const { amazonKindleUrl } = await import('../web/core/wishlist.js');
  assert.equal(amazonKindleUrl({ title: '習慣の科学 & 実践 #1' }), 'https://www.amazon.co.jp/s?k=%E7%BF%92%E6%85%A3%E3%81%AE%E7%A7%91%E5%AD%A6%20%26%20%E5%AE%9F%E8%B7%B5%20%231&i=digital-text');
  assert.equal(amazonKindleUrl({ title: '  余白  ' }), 'https://www.amazon.co.jp/s?k=%E4%BD%99%E7%99%BD&i=digital-text');
  assert.equal(amazonKindleUrl({ title: '本', asin: 'B0H28J797V' }), 'https://www.amazon.co.jp/dp/B0H28J797V');
  // ASIN の形でない値は URL に入れず、書名の検索にする
  assert.equal(amazonKindleUrl({ title: '本', asin: '../evil?x=1' }), 'https://www.amazon.co.jp/s?k=%E6%9C%AC&i=digital-text');
  assert.equal(amazonKindleUrl({ title: '' }), '');
});

test('価格推移のグラフ: 価格のある履歴を時刻順に並べ、幅・高さに収まる座標にする', async () => {
  const { priceSparkline } = await import('../web/core/wishlist.js');
  const h = [
    { at: '2026-10-03T00:00:00Z', price: 880, ku: false },
    { at: '2026-09-29T00:00:00Z', price: 1430, ku: false },
    { at: '2026-10-01T00:00:00Z', price: null, ku: true },
    { at: '2026-10-01T00:00:00Z', price: 1210, ku: false },
  ];
  const s = priceSparkline(h, { width: 100, height: 20, pad: 2 });
  assert.deepEqual({ min: s.min, max: s.max, first: s.first, last: s.last, count: s.count }, { min: 880, max: 1430, first: 1430, last: 880, count: 3 });
  assert.deepEqual(s.points, [[2, 2], [50, 20 - 2 - ((1210 - 880) / (1430 - 880)) * 16], [98, 18]], '古い順・時刻の間隔どおり・高いほど上');
  // 価格が変わらなければ真ん中の高さの横線
  const flat = priceSparkline([{ at: '2026-10-01T00:00:00Z', price: 500 }, { at: '2026-10-02T00:00:00Z', price: 500 }], { width: 100, height: 20, pad: 2 });
  assert.deepEqual(flat.points, [[2, 10], [98, 10]]);
  // 価格のある点が 2 つ未満なら描かない
  assert.equal(priceSparkline([{ at: '2026-10-01T00:00:00Z', price: 500 }]), null);
  assert.equal(priceSparkline([]), null);
});

test('価格が無い理由（price_reason）: 読み込んで、販売終了の可能性か取得の失敗かを価格の欄に出す', () => {
  const w = parseWishlist({
    format: 'kindle-wishlist',
    version: 1,
    books: [
      { asin: 'B0REASON01', title: 'a', price: null, scraped_at: '2026-10-01T00:00:00', price_reason: 'not_found' },
      { asin: 'B0REASON02', title: 'b', price: null, scraped_at: '2026-10-01T00:00:00', price_reason: 'no_price' },
      { asin: 'B0REASON03', title: 'c', price: null, scraped_at: '2026-10-01T00:00:00', price_reason: 'blocked' },
      { asin: 'B0REASON04', title: 'd', price: null, scraped_at: '2026-10-01T00:00:00', price_reason: 'page_error' },
      { asin: 'B0REASON05', title: 'e', price: null, scraped_at: null, price_reason: 'not_scraped' },
      { asin: 'B0REASON06', title: 'f', price: null, price_reason: 'unknown' },
      { asin: 'B0REASON07', title: 'g', price: null, price_reason: '<b>x</b>' },
      { asin: 'B0REASON08', title: 'h', price: 500, price_reason: 'not_found' },
      { asin: 'B0REASON09', title: 'i', ku: true, price_reason: 'ku' },
      { asin: 'B0REASON10', title: 'j', price: null },
    ],
  });
  assert.deepEqual(
    w.books.map((b) => b.priceReason),
    ['not_found', 'no_price', 'blocked', 'page_error', 'not_scraped', '', '', '', '', ''],
    '知らない値・価格のある本・KU では理由を持たない',
  );
  assert.deepEqual(w.books.map(formatPrice), [
    '価格情報なし（販売終了の可能性）',
    '価格情報なし（販売停止・予約前の可能性）',
    '価格情報なし（取得に失敗。次の取得待ち）',
    '価格情報なし（取得に失敗。次の取得待ち）',
    '価格情報なし（まだ取得していません）',
    '価格情報なし',
    '価格情報なし',
    '¥500',
    'Kindle Unlimited 対象',
    '価格情報なし',
  ]);
});

test('読書メーターの本 ID（bookmeter_id）: 数字だけを読み、読書メーターの本のページの URL にする', async () => {
  const { bookmeterUrl } = await import('../web/core/wishlist.js');
  const w = parseWishlist({
    format: 'kindle-wishlist',
    version: 1,
    books: [
      { asin: 'B0BMID0001', title: 'a', price: 500, sources: ['bookmeter'], bookmeter_id: '22690039' },
      { asin: 'B0BMID0002', title: 'b', price: 500, sources: ['bookmeter'], bookmeter_id: '../evil' },
      { asin: 'B0BMID0003', title: 'c', price: 500, sources: ['bookmeter'], bookmeter_id: 12345 },
      { asin: 'B0BMID0004', title: 'd', price: 500, sources: ['kindle'] },
      { asin: 'B0BMID0005', title: 'e', price: 500, sources: ['bookmeter'], bookmeter_id: '1'.repeat(13) },
    ],
  });
  assert.deepEqual(w.books.map((b) => b.bookmeterId), ['22690039', '', '', '', '']);
  assert.deepEqual(w.books.map(bookmeterUrl), ['https://bookmeter.com/books/22690039', '', '', '', '']);
  assert.equal(bookmeterUrl({ bookmeterId: 'javascript:alert(1)' }), '', '画面側でも形を確かめてから URL にする');
});

test('FEED_URL: 欲しい本の画面が案内するフィードは、wishlist.json と同じ公開先の feed.xml', async () => {
  const { FEED_URL, WISHLIST_URLS } = await import('../web/js/wishlist-data.js');
  const published = WISHLIST_URLS.find((url) => url.startsWith('https://'));
  assert.equal(FEED_URL, published.replace(/wishlist\.json$/, 'feed.xml'));
});

test('FEED_WANTED_URL: 読みたい本・大きな値下がりだけのフィードも同じ公開先（kindle_system/report.py の PICKED_FEED_FILE）', async () => {
  const { FEED_URL, FEED_WANTED_URL } = await import('../web/js/wishlist-data.js');
  const { readFile } = await import('node:fs/promises');
  const report = await readFile(new URL('../kindle_system/report.py', import.meta.url), 'utf8');
  const name = /^PICKED_FEED_FILE = "([^"]+)"$/m.exec(report)?.[1];
  assert.ok(name, 'report.py に PICKED_FEED_FILE がある');
  assert.equal(FEED_WANTED_URL, FEED_URL.replace(/feed\.xml$/, name));
});

test('wishlistLabel: 書名の末尾の括弧からレーベル（出版社の叢書名）を取り出し、番号・版・巻は落とす', () => {
  const cases = [
    ['1985年の無条件降伏～プラザ合意とバブル～ (光文社新書)', '光文社新書'],
    ['星を数える少年（岩波ジュニア新書 912）', '岩波ジュニア新書'],
    ['古典の手引き (岩波文庫 赤435-5)', '岩波文庫'],
    ['古典の手引き (岩波文庫 青 609-1)', '岩波文庫'],
    ['ある随筆 (文春文庫 し 4-1)', '文春文庫'],
    ['ある入門 (日経文庫 E 52)', '日経文庫'],
    ['ある新書 (平凡社新書0911)', '平凡社新書'],
    ['ある本 (BOW BOOKS010)', 'BOW BOOKS'],
    ['ある新書 (ＮＨＫ出版新書 552)', 'NHK出版新書'],
    ['ある経済書 (日本経済新聞出版)', '日本経済新聞出版'],
    ['あるガイド ［AWS深掘りガイド］', 'AWS深掘りガイド'],
    ['ある小説 上 (新潮文庫)', '新潮文庫'],
    ['ある新書（岩波新書 新赤版 1234）', '岩波新書'],
    ['ある文庫（ちくま学芸文庫 ミ 1-1）', 'ちくま学芸文庫'],
    ['ある文庫（中公文庫ま-1-1）', '中公文庫'],
    ['ある新書 (ブルーバックス 2100)', 'ブルーバックス'],
    ['ある新書 (光文社新書) [Kindle版]', '光文社新書'],
    ['ある新書 (光文社新書)【電子書籍限定特典付き】', '光文社新書'],
    ['ある本【電子書籍限定特典付き】', ''],
    ['ある本（Vol.3）', ''],
    ['ある本（第1部）', ''],
    ['サピエンス全史（上）', ''],
    ['ある本 (1)', ''],
    ['ある本 (新装版)', ''],
    ['ある本 (増補新版)', ''],
    ['ある本 (電子書籍版)', ''],
    ['（新潮文庫）が途中にある 書名', ''],
    ['サンプル技術書 第2版', ''],
    ['', ''],
  ];
  for (const [title, label] of cases) assert.equal(wishlistLabel(title), label, title);
});

test('parseWishlist: 書名からレーベルを持ち、filterWishlist はレーベルで絞り込める', () => {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: '森の歩き方 (岩波ジュニア新書)' }),
    book({ asin: 'B0AAAAAAA2', title: '海辺の経済学 (光文社新書)' }),
    book({ asin: 'B0AAAAAAA3', title: '星の少年 (岩波ジュニア新書 912)' }),
    book({ asin: 'B0AAAAAAA4', title: 'レーベルの無い本' }),
  ]));
  assert.deepEqual(w.books.map((b) => b.label), ['岩波ジュニア新書', '光文社新書', '岩波ジュニア新書', '']);
  const all = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.equal(asins(filterWishlist(all, { label: '岩波ジュニア新書' })), '13');
  assert.equal(asins(filterWishlist(all, { label: '' })), '1234', '空ならレーベルで絞り込まない');
  assert.equal(asins(filterWishlist(all, { label: '無いレーベル' })), '');
  assert.equal(asins(filterWishlist(all, { q: '光文社' })), '2', '出版社名の一部でも検索窓で当たる（レーベルは書名に入っている）');
});

test('parseWishlist: 出版社（publisher）があればそれで、無ければ書名のレーベルで絞り込む（NIH-104）', () => {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: 'ある技術書', publisher: '技術評論社' }),
    book({ asin: 'B0AAAAAAA2', title: '海辺の経済学 (光文社新書)', publisher: '光文社' }),
    book({ asin: 'B0AAAAAAA3', title: '単行本の随筆', publisher: ' 光文社 ' }),
    book({ asin: 'B0AAAAAAA4', title: '星の少年 (岩波ジュニア新書 912)', publisher: null }),
    book({ asin: 'B0AAAAAAA5', title: 'まだ出版社を読んでいない本' }),
    book({ asin: 'B0AAAAAAA6', title: 'おかしな値', publisher: ['光文社'] }),
  ]));
  assert.deepEqual(w.books.map((b) => b.publisher), ['技術評論社', '光文社', '光文社', '', '', '']);
  assert.deepEqual(w.books.map((b) => b.label), ['技術評論社', '光文社', '光文社', '岩波ジュニア新書', '', '']);
  const all = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.equal(asins(filterWishlist(all, { label: '光文社' })), '23', '書名にレーベルが無い単行本も出版社で当たる');
  assert.equal(asins(filterWishlist(all, { label: '技術評論社' })), '1');
  assert.equal(asins(filterWishlist(all, { label: '岩波ジュニア新書' })), '4');
  assert.equal(asins(filterWishlist(all, { q: '技術評論' })), '1', '検索窓でも出版社に当たる');
  assert.deepEqual(labelCounts(all)[0], ['光文社', 2], '出版社とレーベルを同じ選択肢で数える');
  assert.equal(labelCounts(all).length, 3);
});

test('labelCounts: レーベルごとの冊数を、多い順（同数は名前順）に返す。レーベルの無い本は数えない', () => {
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: 'A (講談社学術文庫)' }),
    book({ asin: 'B0AAAAAAA2', title: 'B (中公新書)' }),
    book({ asin: 'B0AAAAAAA3', title: 'C (講談社学術文庫)' }),
    book({ asin: 'B0AAAAAAA4', title: 'D (ちくま新書)' }),
    book({ asin: 'B0AAAAAAA5', title: 'E' }),
  ]));
  const all = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.deepEqual(labelCounts(all), [['講談社学術文庫', 2], ['ちくま新書', 1], ['中公新書', 1]]);
  assert.deepEqual(labelCounts([]), []);
});

test('pageWishlist: 絞り込み結果から先頭の表示件数分だけ切り出し、残りの件数と次に足す件数を返す（NIH-23）', async () => {
  const { pageWishlist, WISHLIST_PAGE_SIZE } = await import('../web/core/wishlist.js');
  assert.equal(WISHLIST_PAGE_SIZE, 100);
  const items = Array.from({ length: 773 }, (_, i) => ({ i }));
  const first = pageWishlist(items, WISHLIST_PAGE_SIZE);
  assert.equal(first.visible.length, 100);
  assert.deepEqual(first.visible.map(({ i }) => i).slice(0, 2), [0, 1]);
  assert.equal(first.rest, 673);
  assert.equal(first.next, 100);
  // 最後のページは端数だけ足す
  const last = pageWishlist(items, 700);
  assert.equal(last.visible.length, 700);
  assert.equal(last.rest, 73);
  assert.equal(last.next, 73);
  // 件数より多く表示しても、ある分だけ・残り 0
  const all = pageWishlist(items.slice(0, 30), WISHLIST_PAGE_SIZE);
  assert.equal(all.visible.length, 30);
  assert.equal(all.rest, 0);
  assert.equal(all.next, 0);
  // 不正な表示件数は 1 ページ分として扱う（0 件にしない）
  assert.equal(pageWishlist(items, 0).visible.length, 100);
  assert.equal(pageWishlist(items, Number.NaN).visible.length, 100);
});

test('価格チェックの画面: 一覧は pageWishlist で切り出した分だけ描き、絞り込みのたびに 1 ページ目に戻す（NIH-23）', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../web/js/views/wishlist.js', import.meta.url), 'utf8');
  assert.match(src, /pageWishlist\(/);
  assert.doesNotMatch(src, /r\.items\.map\(itemRow\)/, '絞り込み結果の全件を描かない');
  assert.match(src, /id="wl-more"/);
});

test('価格チェックの画面: 「さらに表示」の横の「残りをすべて表示」で残りを一度に描き、絞り込みでは 100 件に戻す（NIH-100）', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../web/js/views/wishlist.js', import.meta.url), 'utf8');
  assert.match(src, /id="wl-more"[^\n]*id="wl-more-all"/, '「さらに表示」の横に置く');
  // 残りがあるときだけ出し、ボタンに残りの件数を書く
  assert.match(src, /\$\('wl-more-all'\)\.hidden = p\.rest === 0;/);
  assert.match(src, /\$\('wl-more-all'\)\.textContent = `残りをすべて表示（\$\{p\.rest\}件）`;/);
  // 押すと残り全件を足す（showMore に足す件数を渡す）
  assert.match(src, /if \(btn\.id === 'wl-more-all'\) return showMore\(current\.length\);/);
  assert.match(src, /if \(btn\.id === 'wl-more'\) return showMore\(WISHLIST_PAGE_SIZE\);/);
  assert.match(src, /const showMore = \(count\) => \{[\s\S]*?shown = from \+ count;/);
  // 絞り込みでは今までどおり 1 ページ目に戻す
  assert.match(src, /const refilter = \(\) => \{\s*shown = WISHLIST_PAGE_SIZE;/);
});

test('価格チェックの画面: 同期・編集のあとの描き直し（refresh）では「さらに表示」で増やした件数を保ち、別の画面から来たら 1 ページ目に戻す（NIH-23）', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../web/js/views/wishlist.js', import.meta.url), 'utf8');
  assert.match(src, /^let shown = WISHLIST_PAGE_SIZE;/m, '表示件数は画面の描き直しをまたいで持つ');
  assert.match(src, /if \(!ctx\?\.refresh\) shown = WISHLIST_PAGE_SIZE;/);
  // 行頭の字下げは [ \t] で見る（\s だと Windows の作業ツリーの CRLF の \n に当たり、字下げの無い行まで拾う）
  assert.doesNotMatch(src, /^[ \t]+let shown =/m, 'mountList の中で毎回 100 に戻さない');
});

test('priceStopReason: 価格を取りに行かなくなった本（マンガ・購入済み・読んだ）を見分け、値下がり・最安値の印を付けない（NIH-355）', async () => {
  const { priceStopReason, priceMarkCounts } = await import('../web/core/wishlist.js');
  const moved = { price: 500, price_prev: 800, price_low: 500 };
  const w = parseWishlist(data([
    book({ asin: 'B0AAAAAAA1', title: '取りに行く本', ...moved }),
    book({ asin: 'B0AAAAAAA2', title: 'マンガ', kind: 'manga', ...moved }),
    book({ asin: 'B0AAAAAAA3', title: '購入済み', purchased: true, ...moved }),
    book({ asin: 'B0AAAAAAA4', title: '読んだ', tag: 'seen', rating: 4, ...moved }),
    book({ asin: 'B0AAAAAAA5', title: '読みたい', tag: 'wanted', ...moved }),
  ]));
  const list = w.books.map((b) => ({ book: b, marks: loadMarks(b, memoryStore()) }));
  assert.deepEqual(list.map(priceStopReason), [null, 'manga', 'purchased', 'seen', null]);
  assert.deepEqual(priceChange(list[0].book, list[0].marks), { diff: -300, changedAt: null, lowest: true });
  assert.equal(priceChange(list[1].book, list[1].marks), null, '止めた本には古い差分の印を付けない');
  assert.deepEqual(priceChange(list[1].book), { diff: -300, changedAt: null, lowest: true }, '印を渡さなければ従来どおり');
  assert.equal(asins(filterWishlist(list, { price: 'drop' })), '15', '「値下がりした」の絞り込みにも止めた本を出さない');
  assert.equal(asins(filterWishlist(list, { price: 'lowest' })), '15');
  assert.deepEqual(priceMarkCounts(list), { all: 5, drop: 2, lowest: 2, missing: 0 });
  assert.equal(wishlistSummary(list).dropCount, 2, 'ホームの値下がりの件数も同じ');
  const local = { ...list[0], marks: { ...list[0].marks, kind: 'manga' } };
  assert.equal(priceStopReason(local), 'manga', 'この端末で切り替えた種別でも止まったとみなす');
});

test('detailFilterCount: 「詳しい条件」に入れた条件のうち、効いているものの数（NIH-406）', async () => {
  const { detailFilterCount } = await import('../web/core/wishlist.js');
  const base = { shelf: 'all', reading: 'all', q: '', sort: 'default', ku: false, min: '', max: '', tag: 'all', kind: 'all', label: '', price: 'all' };
  assert.equal(detailFilterCount(base), 0);
  assert.equal(detailFilterCount({ ...base, q: '本', shelf: 'kindle' }), 0, '検索と分類は常に見えるので数えない');
  assert.equal(detailFilterCount({ ...base, sort: 'title', tag: 'seen', price: 'drop', label: '新潮文庫', ku: true, kind: 'manga' }), 6);
  assert.equal(detailFilterCount({ ...base, min: '100', max: '500' }), 1, '価格の範囲は下限・上限で 1 つ');
  assert.equal(detailFilterCount({ ...base, max: '500' }), 1);
});

test('dropStrip: 値下がりした本だけを、新しい値下がり順（同じ日は下げ幅の大きい順）に最大 limit 冊返す', () => {
  const mk = (asin, price, prev, changedAt, marks = {}) => ({ book: { asin, title: `本${asin}`, price, trend: { prev, changedAt, low: null } }, marks: { tag: '', kind: 'book', ...marks } });
  const items = [
    mk('A', 900, 1200, '2026-12-20T09:00:00'), // -300
    mk('B', 1100, 1000, '2026-12-25T09:00:00'), // 値上がり
    mk('C', 500, 1000, '2026-12-25T09:00:00'), // -500（最新）
    mk('D', 800, 1000, '2026-12-25T09:00:00'), // -200（同日で C より小さい）
    mk('E', 700, 1000, '2026-12-26T09:00:00', { tag: 'seen' }), // 読んだ本は価格を追わない
    mk('F', null, 1000, '2026-12-26T09:00:00'), // 価格なし
  ];
  assert.deepEqual(dropStrip(items).map((d) => d.asin), ['C', 'D', 'A']);
  assert.deepEqual(dropStrip(items, 2).map((d) => d.asin), ['C', 'D']);
  assert.deepEqual(dropStrip(items)[0], { asin: 'C', title: '本C', price: 500, diff: -500, changedAt: '2026-12-25T09:00:00', book: items[2].book });
  assert.deepEqual(dropStrip([]), []);
});

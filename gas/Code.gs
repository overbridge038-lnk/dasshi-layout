/**
 * 脱脂 作業手順書 — GAS（Google Apps Script）側のしくみ
 *
 * ・手順書は、Google スプレッドシートの「手順」シートに書きます。
 *   スプレッドシートの「拡張機能」→「Apps Script」から作ったときは、そのスプレッドシートを読みます。
 *   単体で作ったときは、スクリプト プロパティの SHEET_ID にスプレッドシートのID
 *   （URL の /d/ と /edit のあいだ）を入れます。
 * ・写真は Google Drive に置き、「写真」列にファイルの名前（例 lift01.jpg）かリンクを書きます。
 * ・パスワードは、このファイルには書きません。
 *   エディタの「プロジェクトの設定」→「スクリプト プロパティ」に PASSWORD を入れます。
 * ・tejun.html からパスワードが送られてきたときだけ、手順書を返します。
 * ・レイアウト図の「全部の端末へ送信」：送信用の合言葉（スクリプト プロパティ SEND_KEY）が合ったときだけ、
 *   配置などのデータを Drive のファイル（dasshi_map_share.json）に入れます。受け取り（getMap）は合言葉なし。
 *
 * このファイルは Public のリポジトリに置くので、パスワード・手順の中身・URL は書かないでください。
 */

const SHEET = '手順';
const LANGS = ['ja', 'id', 'ne', 'en'];   // 日本語・インドネシア語・ネパール語・英語
const PROCS = { '設備': 'setsubi', setsubi: 'setsubi', '掛け': 'kake', '検査': 'kensa', 'リフト': 'lift', '集荷': 'shuka',
                kake: 'kake', kensa: 'kensa', lift: 'lift', shuka: 'shuka' };
const HEAD = ['工程', '手順書', '順',
              '手順(日本語)', '手順(Indonesia)', '手順(Nepali)', '手順(English)',
              '急所(日本語)', '急所(Indonesia)', '急所(Nepali)', '急所(English)', '写真'];
const MAX_PHOTO = 8 * 1024 * 1024;   // これより大きい写真は送らない（知らせる）
const LOCK_FAILS = 20;               // 10分で20回まちがえたら、10分止める（総当たりのポカヨケ）

function doGet() {
  // ブラウザで URL を開いたときの確認用（手順書は返さない）
  return out({ ok: false, err: 'post' });
}

function doPost(e) {
  try { return doPostMain(e); }
  catch (x) { return out({ ok: false, err: 'gas', msg: String(x && x.message || x).slice(0, 200) }); }   // 止まった理由をそのまま返す（自働化）
}
function doPostMain(e) {
  const cache = CacheService.getScriptCache();
  let req = {};
  try { req = JSON.parse(e.postData.contents); } catch (x) { return out({ ok: false, err: 'bad' }); }
  if (req.act === 'getMap') return out(getMap());          // 受け取り：合言葉なし（配置は外に出してよいと確認済み）

  const fails = Number(cache.get('fails') || 0);
  if (fails >= LOCK_FAILS) return out({ ok: false, err: 'locked' });
  if (req.act === 'putMap') {                              // 送信：送信用の合言葉が合ったときだけ
    const key = PropertiesService.getScriptProperties().getProperty('SEND_KEY');
    if (!key) return out({ ok: false, err: 'nokey' });
    if (String(req.key || '') !== key) {
      cache.put('fails', String(fails + 1), 600);
      Utilities.sleep(1500);
      return out({ ok: false, err: 'pw' });
    }
    cache.remove('fails');
    return out(putMap(req.data));
  }

  const pw = PropertiesService.getScriptProperties().getProperty('PASSWORD');
  if (!pw) return out({ ok: false, err: 'nopw' });
  if (String(req.pw || '') !== pw) {
    cache.put('fails', String(fails + 1), 600);
    Utilities.sleep(1500);
    return out({ ok: false, err: 'pw' });
  }
  cache.remove('fails');
  return out(readDocs());
}

/* ===== 全部の端末へ送信（配置・スタッフ・時間の表・出荷時間の文など） ===== */
const MAP_FILE = 'dasshi_map_share.json';
function mapFile(create) {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('MAP_FILE_ID');
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (x) {} }
  if (!create) return null;
  const f = DriveApp.createFile(MAP_FILE, '{}', 'application/json');
  props.setProperty('MAP_FILE_ID', f.getId());
  return f;
}
function putMap(data) {
  if (!data || !Array.isArray(data.blocks)) return { ok: false, err: 'bad' };   // 配置のデータでなければ入れない（ポカヨケ）
  const at = new Date().toISOString(), txt = JSON.stringify({ at: at, data: data });
  if (txt.length > 5 * 1024 * 1024) return { ok: false, err: 'big' };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { mapFile(true).setContent(txt); } finally { lock.releaseLock(); }
  return { ok: true, at: at };
}
/** 確かめ用：エディタで実行すると、送信の置き場（Drive のファイル）を作って読めるかを実行ログに出す。
 *  ほかの端末のデータは書きかえない。はじめて実行すると、Drive の「承認」を求められることがある。 */
function shareTest() {
  const key = PropertiesService.getScriptProperties().getProperty('SEND_KEY');
  Logger.log('SEND_KEY：' + (key ? '入っている（' + key.length + '文字）' : '入っていない ← スクリプト プロパティに入れてください'));
  const f = mapFile(true);
  Logger.log('置き場のファイル：' + f.getName() + '（ID ' + f.getId().slice(0, 6) + '…）');
  const r = getMap();
  Logger.log('受け取り：' + (r.ok ? (r.at ? '最後の送信 ' + r.at : 'まだ送信されていません') : 'NG ' + r.err));
  Logger.log('OK：送信の準備はできています。「新バージョン」で公開し直してから、タブレットで送信してください');
}
function getMap() {
  const f = mapFile(false); if (!f) return { ok: true, at: '', data: null };
  try { const j = JSON.parse(f.getBlob().getDataAsString('UTF-8')); return { ok: true, at: j.at || '', data: j.data || null }; }
  catch (x) { return { ok: false, err: 'bad' }; }
}

/** 読むスプレッドシート：つながっているもの → なければ SHEET_ID のもの */
function book() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id.trim()) : null;
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 「手順」シートを読み、手順書の一覧にします。おかしな行は飛ばして warn で知らせます（自働化）。 */
function readDocs() {
  let ss = null;
  try { ss = book(); } catch (x) {}
  const sh = ss && ss.getSheetByName(SHEET);
  if (!sh) return { ok: false, err: 'nosheet' };
  const rows = sh.getDataRange().getValues();
  const docs = {}, order = [], photos = {}, warn = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const cell = c => String.fromCharCode(65 + c) + (r + 1);   // 例 A12（列は L まで）
    if (row.slice(0, 12).every(v => String(v).trim() === '')) continue;
    const proc = PROCS[String(row[0]).trim()];
    if (!proc) { warn.push(cell(0) + ' 工程「' + row[0] + '」'); continue; }
    const key = String(row[1]).trim() || '-';
    const id = proc + '/' + key;
    if (!docs[id]) { docs[id] = { proc: proc, key: key, title: {}, steps: [] }; order.push(id); }
    const no = Number(row[2]);
    const txt = i => { const o = {}; LANGS.forEach((l, j) => { const v = String(row[i + j]).trim(); if (v) o[l] = v; }); return o; };

    if (row[2] !== '' && no === 0) { docs[id].title = txt(3); continue; }   // 順＝0 の行は手順書の名前
    const ph = [];
    String(row[11]).split(/[\s,、]+/).filter(Boolean).forEach(s => {
      const fid = fileId(s, cell(11), warn);
      if (!fid) return;
      if (!(fid in photos)) photos[fid] = photo(fid, cell(11), warn);
      if (photos[fid]) ph.push(fid);
    });
    docs[id].steps.push({ no: isNaN(no) ? 999 : no, text: txt(3), point: txt(7), photos: ph });
  }
  order.forEach(id => docs[id].steps.sort((a, b) => a.no - b.no));
  Object.keys(photos).forEach(k => { if (!photos[k]) delete photos[k]; });
  return { ok: true, at: new Date().toISOString(), docs: order.map(id => docs[id]), photos: photos, warn: warn };
}

/** 写真の列：Drive のリンク・ID、またはファイル名（例 lift01.jpg）から、ファイルのIDを出します。 */
function fileId(s, at, warn) {
  const m = s.match(/[-\w]{25,}/);
  if (m && !/\.(jpe?g|png|gif|webp|heic)$/i.test(s)) return m[0];
  const it = DriveApp.getFilesByName(s);
  if (!it.hasNext()) { warn.push(at + ' 写真「' + s + '」が見つかりません'); return null; }
  const id = it.next().getId();
  if (it.hasNext()) warn.push(at + ' 同じ名前の写真が2つ以上あります「' + s + '」');
  return id;
}

/** Drive の写真を data URL にします。読めないときは null（warn に番地を入れる）。 */
function photo(fid, at, warn) {
  try {
    let blob = DriveApp.getFileById(fid).getBlob();
    if (!/^image\/(jpeg|png|gif|webp)$/.test(blob.getContentType())) blob = blob.getAs('image/jpeg');
    const b = blob.getBytes();
    if (b.length > MAX_PHOTO) { warn.push(at + ' 写真が大きすぎます'); return null; }
    return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(b);
  } catch (x) {
    warn.push(at + ' 写真が読めません');
    return null;
  }
}

/** はじめに1回だけ実行：「手順」シートを作り、見出しとサンプルを入れます。 */
function setup() {
  const ss = book();
  if (!ss) throw new Error('スプレッドシートが見つかりません。SHEET_ID を入れてください');
  let sh = ss.getSheetByName(SHEET);
  if (sh) { Logger.log('「' + SHEET + '」シートはもうあります。'); return; }
  sh = ss.insertSheet(SHEET);
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#fde68a');
  sh.setFrozenRows(1);
  sh.getRange(2, 1, 3, HEAD.length).setValues([
    ['掛け', '標準', 0, '掛け（サンプル）', 'Gantung (contoh)', 'झुण्ड्याउने (नमुना)', 'Hanging (sample)', '', '', '', '', ''],
    ['掛け', '標準', 1, 'ここに1つ目の手順を書きます', 'Tulis langkah pertama di sini', 'यहाँ पहिलो चरण लेख्नुहोस्', 'Write the first step here',
     'ここに急所を書きます', 'Tulis poin penting di sini', 'यहाँ मुख्य बुँदा लेख्नुहोस्', 'Write the key point here', ''],
    ['掛け', '標準', 2, 'ここに2つ目の手順を書きます', 'Tulis langkah kedua di sini', 'यहाँ दोस्रो चरण लेख्नुहोस्', 'Write the second step here', '', '', '', '', '']
  ]);
  const proc = SpreadsheetApp.newDataValidation().requireValueInList(['設備', '掛け', '検査', 'リフト', '集荷'], true).build();
  sh.getRange(2, 1, 500, 1).setDataValidation(proc);
  sh.setColumnWidths(4, 8, 220);
  sh.getRange(1, 1, 503, HEAD.length).setWrap(true).setVerticalAlignment('top');
}

/** 確かめ用：エディタで実行すると、読んだ手順書の数と読めなかったところを「実行ログ」に出します。 */
function check() {
  const r = readDocs();
  if (!r.ok) { Logger.log('NG：' + r.err + '（nosheet＝「手順」シートが見つかりません）'); return; }
  Logger.log('手順書 ' + r.docs.length + ' 件：' + r.docs.map(d => d.key + '（' + d.steps.length + '手順）').join('、'));
  Logger.log('写真 ' + Object.keys(r.photos).length + ' 枚');
  Logger.log(r.warn.length ? '読めなかったところ：' + r.warn.join(' / ') : '読めなかったところ：なし');
}

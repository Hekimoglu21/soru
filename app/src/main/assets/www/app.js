'use strict';
/* Soru Tekrar — internetsiz flash kart + quiz + özet uygulaması.
   Tüm veriler cihazda (localStorage) tutulur.

   Ders yapısı:
     cards: flash kartlar      [{id, q, a, box, seen, right, wrong, last}]
     quiz : çoktan seçmeli     [{id, q, opts:[...], ans:<doğru şıkkın sırası>, box, seen, right, wrong, last}]
     sums : özet belgeleri     [{id, title, added, size}]  (içerik ayrı anahtarda: soruTekrar.sum.<id>) */

const KEY = 'soruTekrar.v1';
const SUM_KEY = 'soruTekrar.sum.';
const POS_KEY = 'soruTekrar.pos.';
const COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#ea580c', '#db2777', '#7c3aed', '#ca8a04', '#dc2626'];
const LEARNED_BOX = 3; // üst üste bu kadar doğru → "öğrenildi"
const LETTERS = 'ABCDEFGH';

/* ---------- Veri ---------- */
let db = loadDb();

function fixCourse(c) {
  c.cards = Array.isArray(c.cards) ? c.cards : [];
  c.quiz = Array.isArray(c.quiz) ? c.quiz : [];
  c.sums = Array.isArray(c.sums) ? c.sums : [];
  return c;
}
function loadDb() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.courses)) { d.courses.forEach(fixCourse); return d; }
  } catch (e) { /* bozuk veri */ }
  return { version: 2, courses: [] };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch (e) { toast('Kaydedilemedi! Depolama dolu olabilir.'); return false; }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const course = id => db.courses.find(c => c.id === id);
const STAT0 = () => ({ box: 0, seen: 0, right: 0, wrong: 0, last: 0 });
const newCard = (q, a) => ({ id: uid(), q, a, ...STAT0() });
const newQuiz = (q, opts, ans) => ({ id: uid(), q, opts, ans, ...STAT0() });

function addCourse(name) {
  const c = fixCourse({ id: uid(), name: name.trim(), color: COLORS[db.courses.length % COLORS.length], created: Date.now() });
  db.courses.push(c);
  save();
  return c;
}
// kind: 'cards' | 'quiz';  cid === 'all' → bütün dersler
function pairsOf(cid, kind) {
  const list = cid === 'all' ? db.courses : [course(cid)].filter(Boolean);
  return list.flatMap(c => c[kind].map(k => ({ c, k })));
}
function statsOf(items) {
  const s = { total: items.length, learned: 0, fresh: 0, hard: 0 };
  for (const k of items) {
    if ((k.box || 0) >= LEARNED_BOX) s.learned++;
    if (!k.seen) s.fresh++;
    if ((k.wrong || 0) > 0 && (k.box || 0) < LEARNED_BOX) s.hard++;
  }
  return s;
}
function mark(k, ok) {
  k.seen = (k.seen || 0) + 1;
  k.last = Date.now();
  if (ok) { k.right = (k.right || 0) + 1; k.box = Math.min((k.box || 0) + 1, 5); }
  else { k.wrong = (k.wrong || 0) + 1; k.box = 0; }
}
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- Özet içerik deposu ---------- */
function loadSum(sid) { try { return JSON.parse(localStorage.getItem(SUM_KEY + sid)) || []; } catch (e) { return []; } }
function storeSum(sid, blocks) {
  try { localStorage.setItem(SUM_KEY + sid, JSON.stringify(blocks)); return true; }
  catch (e) { toast('Özet kaydedilemedi: cihaz depolaması dolu olabilir.'); return false; }
}
function dropSum(sid) { localStorage.removeItem(SUM_KEY + sid); localStorage.removeItem(POS_KEY + sid); }
function addSummary(c, title, blocks) {
  const sid = uid();
  if (!storeSum(sid, blocks)) return null;
  const meta = { id: sid, title: title || 'Özet', added: Date.now(), size: Docs.blocksText(blocks).length };
  c.sums.push(meta);
  if (!save()) { dropSum(sid); c.sums.pop(); return null; }
  return meta;
}

/* ---------- Metin ayrıştırma ----------
   Satır başında "Ders:" → ders başlığı (toplu aktarım), "Soru:" / "Soru 1:" → yeni soru. */
const RE_MARK = /^[ \t]*(?:[-*•]\s*)?(?:\d+[.)]\s*)?(Ders|DERS|Soru|SORU|soru)\s*(?:\d+\s*)?[:.)\-–]/gm;
const RE_ANS = /(?:^|[\s?.!)"'”])(Cevap|CEVAP|cevap|Yanıt|YANIT|yanıt)\s*[:\-–]/;
const RE_ANS_ALL = /(?:^|[\s?.!)"'”])(?:Doğru\s+[Cc]evap|DOĞRU\s+CEVAP|Cevap|CEVAP|cevap|Yanıt|YANIT|yanıt)\s*[:\-–]\s*/g;

function scan(text) {
  text = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  const marks = [];
  let m;
  RE_MARK.lastIndex = 0;
  while ((m = RE_MARK.exec(text))) marks.push({ type: m[1].toLowerCase() === 'ders' ? 'ders' : 'soru', start: m.index, end: m.index + m[0].length });
  return marks.map((mk, i) => ({ type: mk.type, body: text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : text.length) }));
}
function cleanAnswer(a) {
  a = a.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  if (/\.$/.test(a) && !/\.\s/.test(a.slice(0, -1)) && !/\.\.$/.test(a)) a = a.slice(0, -1).trim();
  return a;
}
// Flash kart metni: Soru ... Cevap ...
function parseText(text) {
  const sections = [];
  let cur = { course: null, items: [] };
  const bad = [];
  for (const { type, body } of scan(text)) {
    if (type === 'ders') {
      if (cur.items.length || cur.course) sections.push(cur);
      cur = { course: body.split('\n')[0].trim(), items: [] };
      continue;
    }
    const am = RE_ANS.exec(body);
    if (!am) { if (body.trim()) bad.push(body.trim().slice(0, 70)); continue; }
    const lead = am[0].length - am[0].replace(/^[\s?.!)"'”]/, '').length;
    const q = body.slice(0, am.index + lead).replace(/\s+/g, ' ').trim();
    const a = cleanAnswer(body.slice(am.index + am[0].length));
    if (q && a) cur.items.push({ q, a }); else bad.push(body.trim().slice(0, 70));
  }
  if (cur.items.length || cur.course) sections.push(cur);
  return { sections, total: sections.reduce((n, s) => n + s.items.length, 0), bad };
}
// Quiz metni: Soru ... A) ... B) ... Cevap: B
function splitOptions(pre) {
  const lines = pre.split('\n');
  const qLines = [], opts = [];
  for (const line of lines) {
    const m = line.match(/^\s*\(?([A-Ha-h])\s*[).:\-–]\s*(.*)$/);
    if (m && m[1].toUpperCase() === LETTERS[opts.length]) { opts.push(m[2].trim()); continue; }
    if (opts.length) { if (line.trim()) opts[opts.length - 1] += ' ' + line.trim(); }
    else qLines.push(line);
  }
  if (opts.length >= 2) return { q: qLines.join(' '), opts };
  // aynı satırda şıklar: "... ? A) x B) y C) z"
  const re = /(^|\s)\(?([A-Ha-h])\)\s*/g;
  const found = [];
  let m;
  while ((m = re.exec(pre))) {
    if (m[2].toUpperCase() === LETTERS[found.length]) found.push({ at: m.index + m[1].length, end: m.index + m[0].length });
  }
  if (found.length >= 2) {
    return {
      q: pre.slice(0, found[0].at),
      opts: found.map((f, i) => pre.slice(f.end, i + 1 < found.length ? found[i + 1].at : pre.length).trim()),
    };
  }
  return { q: pre, opts: [] };
}
function resolveAnswer(ans, opts) {
  const s = ans.trim();
  const n = norm(s);
  let i = opts.findIndex(o => norm(o) === n);
  if (i >= 0) return i;
  const m = s.match(/^\(?([A-Ha-h])(?:\s*[).:\-–]|\s|$)/);
  if (m) { i = LETTERS.indexOf(m[1].toUpperCase()); if (i < opts.length) return i; }
  const cands = opts.map((o, j) => ({ j, ok: similar(norm(o), n) })).filter(x => x.ok);
  return cands.length === 1 ? cands[0].j : -1;
}
function parseQuiz(text) {
  const sections = [];
  let cur = { course: null, items: [] };
  const bad = [];
  for (const { type, body } of scan(text)) {
    if (type === 'ders') {
      if (cur.items.length || cur.course) sections.push(cur);
      cur = { course: body.split('\n')[0].trim(), items: [] };
      continue;
    }
    const snip = body.trim().slice(0, 60);
    if (!snip) continue;
    let am, last = null;
    RE_ANS_ALL.lastIndex = 0;
    while ((am = RE_ANS_ALL.exec(body))) last = { at: am.index, end: am.index + am[0].length, lead: am[0].length - am[0].replace(/^[\s?.!)"'”]/, '').length };
    if (!last) { bad.push({ snip, why: '"Cevap:" satırı yok' }); continue; }
    const pre = body.slice(0, last.at + last.lead);
    const ansText = body.slice(last.end).split('\n')[0];
    const { q, opts } = splitOptions(pre);
    const qClean = q.replace(/\s+/g, ' ').trim();
    if (opts.length < 2) { bad.push({ snip, why: 'şıklar (A, B, C…) bulunamadı' }); continue; }
    if (opts.some(o => !o)) { bad.push({ snip, why: 'boş şık var' }); continue; }
    const ans = resolveAnswer(cleanAnswer(ansText), opts);
    if (ans < 0) { bad.push({ snip, why: `cevap (“${ansText.trim().slice(0, 20)}”) şıklarla eşleşmedi` }); continue; }
    if (!qClean) { bad.push({ snip, why: 'soru metni boş' }); continue; }
    cur.items.push({ q: qClean, opts: opts.map(o => o.replace(/\s+/g, ' ').trim()), ans });
  }
  if (cur.items.length || cur.course) sections.push(cur);
  return { sections, total: sections.reduce((n, s) => n + s.items.length, 0), bad };
}

/* ---------- Metin karşılaştırma ---------- */
const TR_MAP = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
function norm(s) {
  return String(s).toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, c => TR_MAP[c])
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function similar(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const L = Math.max(a.length, b.length);
  return L >= 5 && lev(a, b) / L <= 0.2;
}

/* ---------- Yardımcı arayüz ---------- */
const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
let toastTimer;
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function modal(html, onMount) {
  $modal.innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
  const back = $modal.firstElementChild;
  const close = () => { $modal.innerHTML = ''; };
  back.addEventListener('click', e => { if (e.target === back) close(); });
  if (onMount) onMount(back.firstElementChild, close);
  return close;
}
function confirmBox(msg, okText = 'Evet', danger = false) {
  return new Promise(res => {
    modal(`<h3>Emin misin?</h3><p>${esc(msg)}</p>
      <div class="row end"><button class="btn ghost" data-x="no">Vazgeç</button><button class="btn ${danger ? 'bad' : 'primary'}" data-x="yes">${esc(okText)}</button></div>`,
    (el, close) => {
      el.querySelector('[data-x=no]').onclick = () => { close(); res(false); };
      el.querySelector('[data-x=yes]').onclick = () => { close(); res(true); };
    });
  });
}
function promptBox(title, value = '', placeholder = '') {
  return new Promise(res => {
    modal(`<h3>${esc(title)}</h3><input type="text" value="${esc(value)}" placeholder="${esc(placeholder)}">
      <div class="row end"><button class="btn ghost" data-x="no">Vazgeç</button><button class="btn primary" data-x="yes">Kaydet</button></div>`,
    (el, close) => {
      const inp = el.querySelector('input');
      setTimeout(() => inp.focus(), 50);
      const ok = () => { const v = inp.value.trim(); close(); res(v || null); };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
      el.querySelector('[data-x=no]').onclick = () => { close(); res(null); };
      el.querySelector('[data-x=yes]').onclick = ok;
    });
  });
}
function topbar(title, backTo, extra = '') {
  return `<div class="topbar">${backTo !== null ? `<button class="icon-btn" data-act="back" data-to="${esc(backTo)}" aria-label="Geri">←</button>` : ''}
    <h1>${esc(title)}</h1>${extra}</div>`;
}
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

// Dosya seçme (WebView içinde de çalışır). accept: input'un accept değeri
function pickFile(accept) {
  return new Promise(res => {
    const inp = document.getElementById('file-input');
    inp.value = '';
    inp.accept = accept || '';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return res(null);
      const r = new FileReader();
      r.onload = () => res({ name: f.name, buf: r.result, get text() { return Docs.decodeText(r.result); } });
      r.onerror = () => res(null);
      r.readAsArrayBuffer(f);
    };
    inp.click();
  });
}
const ACCEPT_TXT = '.txt,.docx,.doc,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ACCEPT_SUM = '.docx,.doc,.txt,.json,.md,.rtf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/json';

// Dosya kaydetme: Android'de sistem "kaydet" penceresi, tarayıcıda indirme
function saveFile(name, content, mime) {
  if (window.Android && window.Android.saveFile) { window.Android.saveFile(name, content, mime); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
window.onNativeSaved = ok => toast(ok ? 'Dosya kaydedildi ✓' : 'Dosya kaydedilemedi');
const stamp = () => new Date().toISOString().slice(0, 10);
const safeName = s => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'ders';

/* ---------- Yönlendirme ---------- */
let session = null; // aktif flash/quiz oturumu
let readerCleanup = null;

function render() {
  if (readerCleanup) { readerCleanup(); readerCleanup = null; }
  const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  window.scrollTo(0, 0);
  $modal.innerHTML = '';
  if (!parts.length) return renderHome();
  if (parts[0] === 'settings') return renderSettings();
  if (parts[0] === 'import') return renderImport(null, null);
  if (parts[0] === 'help') return renderHelp();
  if (parts[0] === 'c') {
    const cid = parts[1];
    if (cid !== 'all' && !course(cid)) return go('#/');
    const page = parts[2] || '';
    if (page === 'flash') return renderFlash(cid);
    if (page === 'quiz') return renderQuiz(cid);
    if (cid === 'all') return go('#/');
    if (page === 'cards') return renderCardList(cid);
    if (page === 'qlist') return renderQuizList(cid);
    if (page === 'add-cards') return renderImport(cid, 'flash');
    if (page === 'add-quiz') return renderImport(cid, 'quiz');
    if (page === 'ozet') return parts[3] ? renderReader(cid, parts[3]) : renderSummaries(cid);
    return renderCourse(cid);
  }
  go('#/');
}

/* ---------- Ana sayfa ---------- */
function renderHome() {
  session = null;
  const cards = pairsOf('all', 'cards').length, quiz = pairsOf('all', 'quiz').length;
  const sums = db.courses.reduce((n, c) => n + c.sums.length, 0);
  const tiles = db.courses.map(c => {
    const s = statsOf([...c.cards, ...c.quiz]);
    const pct = s.total ? Math.round(s.learned / s.total * 100) : 0;
    const bits = [`🃏 ${c.cards.length} kart`, `📝 ${c.quiz.length} quiz`];
    if (c.sums.length) bits.push(`📖 ${c.sums.length} özet`);
    return `<div class="course-tile" style="--c:${c.color}" data-act="open" data-id="${c.id}">
      <b>${esc(c.name)}</b>
      <span class="muted small">${bits.join(' · ')}</span>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <span class="muted tiny">%${pct} öğrenildi${s.hard ? ` · ${s.hard} zor` : ''}</span></div>`;
  }).join('');
  $app.innerHTML = `${topbar('📚 Soru Tekrar', null, `<button class="icon-btn" data-act="nav" data-to="#/help" aria-label="Yardım">?</button><button class="icon-btn" data-act="nav" data-to="#/settings" aria-label="Ayarlar">⚙️</button>`)}
    ${db.courses.length ? `
      <div class="stats">
        <div class="stat"><b>${db.courses.length}</b><span>Ders</span></div>
        <div class="stat"><b>${cards}</b><span>Flash kart</span></div>
        <div class="stat"><b>${quiz}</b><span>Quiz sorusu</span></div>
        <div class="stat"><b>${sums}</b><span>Özet</span></div></div>
      <div class="course-grid">${tiles}</div>
      <div class="row" style="margin-bottom:14px">
        <button class="btn primary grow" data-act="add-course">＋ Ders ekle</button>
        <button class="btn grow" data-act="nav" data-to="#/import">📥 Toplu içe aktar</button>
      </div>
      ${db.courses.length > 1 && (cards || quiz) ? `<div class="panel"><h2>🔀 Tüm dersler karışık</h2>
        <div class="row">${cards ? `<button class="btn grow" data-act="nav" data-to="#/c/all/flash">🃏 Flash kart</button>` : ''}
        ${quiz ? `<button class="btn grow" data-act="nav" data-to="#/c/all/quiz">📝 Quiz</button>` : ''}</div></div>` : ''}
    ` : `<div class="empty"><div class="ico">📚</div><h2>Hoş geldin!</h2>
      <p class="muted">Önce bir ders ekle; sonra flash kartlarını, quiz sorularını ve özetini yükle.<br>Birden fazla dersi tek seferde de aktarabilirsin.</p>
      <div class="stack" style="max-width:360px;margin:20px auto 0">
        <button class="btn primary block" data-act="add-course">＋ Ders ekle</button>
        <button class="btn block" data-act="nav" data-to="#/import">📥 Toplu içe aktar</button>
        <button class="btn ghost block" data-act="nav" data-to="#/help">Metin nasıl olmalı?</button>
      </div></div>`}`;
}

/* ---------- Ders sayfası ---------- */
function renderCourse(cid) {
  session = null;
  const c = course(cid);
  const fs = statsOf(c.cards), qs = statsOf(c.quiz);
  const pctF = fs.total ? Math.round(fs.learned / fs.total * 100) : 0;
  const pctQ = qs.total ? Math.round(qs.learned / qs.total * 100) : 0;
  $app.innerHTML = `${topbar(c.name, '#/')}
    <div class="section-grid">
    <div class="panel section" style="--c:#0891b2">
      <div class="sec-head"><span class="ico">🃏</span><div><h2>Flash kartlar</h2>
        <span class="muted small">${fs.total ? `${fs.total} kart · %${pctF} öğrenildi${fs.hard ? ` · ${fs.hard} zor` : ''}` : 'Henüz kart yok'}</span></div></div>
      ${fs.total ? `<div class="bar"><i style="width:${pctF}%"></i></div>` : ''}
      <div class="row">
        ${fs.total ? `<button class="btn primary grow" data-act="nav" data-to="#/c/${cid}/flash">Çalış</button>` : ''}
        <button class="btn grow" data-act="nav" data-to="#/c/${cid}/add-cards">＋ Kart ekle</button>
        ${fs.total ? `<button class="btn ghost grow" data-act="nav" data-to="#/c/${cid}/cards">Kartlar</button>` : ''}
      </div></div>
    <div class="panel section" style="--c:#7c3aed">
      <div class="sec-head"><span class="ico">📝</span><div><h2>Quiz (çoktan seçmeli)</h2>
        <span class="muted small">${qs.total ? `${qs.total} soru · %${pctQ} öğrenildi${qs.hard ? ` · ${qs.hard} zor` : ''}` : 'Henüz quiz sorusu yok'}</span></div></div>
      ${qs.total ? `<div class="bar"><i style="width:${pctQ}%"></i></div>` : ''}
      <div class="row">
        ${qs.total ? `<button class="btn primary grow" data-act="nav" data-to="#/c/${cid}/quiz">Quiz'e başla</button>` : ''}
        <button class="btn grow" data-act="nav" data-to="#/c/${cid}/add-quiz">＋ Soru ekle</button>
        ${qs.total ? `<button class="btn ghost grow" data-act="nav" data-to="#/c/${cid}/qlist">Sorular</button>` : ''}
      </div></div>
    <div class="panel section" style="--c:#16a34a">
      <div class="sec-head"><span class="ico">📖</span><div><h2>Özet</h2>
        <span class="muted small">${c.sums.length ? c.sums.map(s => esc(s.title)).slice(0, 3).join(' · ') + (c.sums.length > 3 ? ` +${c.sums.length - 3}` : '') : 'Henüz özet yok (.docx, .doc, .txt, .json)'}</span></div></div>
      <div class="row">
        ${c.sums.length === 1 ? `<button class="btn primary grow" data-act="nav" data-to="#/c/${cid}/ozet/${c.sums[0].id}">Özeti oku</button>` : ''}
        ${c.sums.length > 1 ? `<button class="btn primary grow" data-act="nav" data-to="#/c/${cid}/ozet">Özetler (${c.sums.length})</button>` : ''}
        <button class="btn grow" data-act="sum-import" data-id="${cid}">＋ Özet ekle</button>
        ${c.sums.length === 1 ? `<button class="btn ghost grow" data-act="nav" data-to="#/c/${cid}/ozet">Yönet</button>` : ''}
      </div></div>
    </div>
    <div class="panel"><h2>Ders ayarları</h2>
      <div class="row">
        <button class="btn ghost" data-act="rename-course" data-id="${cid}">✏️ Adını değiştir</button>
        <button class="btn ghost" data-act="export-course" data-id="${cid}" ${fs.total + qs.total ? '' : 'disabled'}>📤 Soruları metin olarak dışa aktar</button>
        <button class="btn ghost" data-act="reset-course" data-id="${cid}" ${fs.total + qs.total ? '' : 'disabled'}>↺ İlerlemeyi sıfırla</button>
        <button class="btn danger" data-act="delete-course" data-id="${cid}">🗑 Dersi sil</button>
      </div></div>`;
}

/* ---------- Soru ekleme (flash ve quiz ayrı düzende) ---------- */
const EX_FLASH = 'Soru 1: Bilgi işleme sürecinin ham maddesi olan işlenmemiş gerçeklere ne ad verilir? Cevap: Veri.\nSoru 2: İşlenmiş, anlam katılmış verilere ne denir?\nCevap: Enformasyon.';
const EX_QUIZ = 'Soru 1: Rekabetin kısıtlandığı durumlarda toplam fazlada meydana gelen azalmaya ne ad verilir?\nA) Tüketici fazlası\nB) Dara kaybı\nC) Üretici fazlası\nD) Fırsat maliyeti\nE) Marjinal fayda\nCevap: B';
let importType = 'flash';
let importTypeTouched = false;

function renderImport(cid, kind) {
  const c = cid ? course(cid) : null;
  if (kind) importType = kind;
  else importTypeTouched = false;
  const isQuiz = () => importType === 'quiz';
  const title = c ? `${c.name} · ${kind === 'quiz' ? 'Quiz sorusu ekle' : 'Flash kart ekle'}` : 'Toplu içe aktar';
  const single = !c ? '' : kind === 'quiz' ? quizFormHtml() : `
    <div class="field-label">Soru (ön yüz)</div><textarea id="one-q" class="short" placeholder="Kartın ön yüzü"></textarea>
    <div class="field-label">Cevap (arka yüz)</div><input type="text" id="one-a" placeholder="Kartın arka yüzü">
    <button class="btn primary block" style="margin-top:12px" data-act="add-one-card" data-id="${cid}">Kartı ekle</button>`;
  $app.innerHTML = `${topbar(title, c ? `#/c/${cid}` : '#/')}
    ${c ? `<div class="panel ${kind === 'quiz' ? 'quiz-theme' : 'flash-theme'}"><h2>${kind === 'quiz' ? '✍️ Tek soru ekle' : '✍️ Tek kart ekle'}</h2>${single}</div>` : `
    <div class="panel"><h2>Ne aktarıyorsun?</h2>
      ${chips('importType', [['flash', '🃏 Flash kart (Soru – Cevap)'], ['quiz', '📝 Quiz (şıklı soru)']], importType)}
      <p class="muted small" style="margin-bottom:0">Her dersin başına <b>Ders: Ders Adı</b> satırı yaz. Aynı adlı ders varsa ona eklenir, yoksa yeni ders oluşturulur.</p></div>`}
    <div class="panel"><h2>📋 Toplu ekle</h2>
      <p class="muted small" style="margin-top:0" id="fmt-hint"></p>
      <div class="example" id="fmt-example"></div>
      <div class="row" style="margin:12px 0 8px"><button class="btn" data-act="load-txt">📂 Dosya seç (.txt, .docx, .doc)</button><span class="muted small" id="file-name"></span></div>
      <textarea id="bulk" placeholder="Metni buraya yapıştır…"></textarea>
      <label class="check"><input type="checkbox" id="skip-dup" checked> Aynı soru zaten varsa atla</label>
      ${c ? `<label class="check"><input type="checkbox" id="replace-all"> Bu dersteki mevcut ${kind === 'quiz' ? 'quiz sorularını' : 'kartları'} sil, yenileriyle değiştir</label>` : ''}
      <div id="preview" class="muted small" style="margin-top:10px">Metin bekleniyor…</div>
      <button class="btn primary block" style="margin-top:12px" id="bulk-go" data-act="bulk-import" data-id="${cid || ''}" disabled>İçe aktar</button>
    </div>`;
  const setHint = () => {
    document.getElementById('fmt-hint').innerHTML = isQuiz()
      ? 'Her soru <b>Soru:</b> ile başlar, şıklar alt alta <b>A)</b> <b>B)</b> <b>C)</b>… şeklinde yazılır, doğru cevap en alta <b>Cevap: B</b> olarak eklenir. Cevap satırı quizde görünmez.'
      : 'Her soru <b>Soru:</b> ile başlar, cevap <b>Cevap:</b> ile verilir (aynı satırda veya alt satırda).';
    document.getElementById('fmt-example').textContent = c ? (isQuiz() ? EX_QUIZ : EX_FLASH)
      : (isQuiz() ? 'Ders: Mikro İktisat\n' + EX_QUIZ : 'Ders: Yönetim Bilişim Sistemleri\n' + EX_FLASH + '\n\nDers: E-Ticaret\nSoru: ... ? Cevap: Dolaylı e-ticaret.');
  };
  setHint();
  renderImport.refresh = () => { setHint(); updatePreview(cid); };
  document.getElementById('bulk').addEventListener('input', () => updatePreview(cid));
  if (c && kind === 'quiz') bindQuizForm(document.querySelector('.quiz-form'));
}
function looksLikeQuiz(text) {
  const r = parseQuiz(text);
  return r.total > 0 && r.total >= parseText(text).total * 0.5;
}
function updatePreview(cid) {
  const text = document.getElementById('bulk').value;
  if (!cid && !importTypeTouched && text.trim()) {
    const want = looksLikeQuiz(text) ? 'quiz' : 'flash';
    if (want !== importType) {
      importType = want;
      document.querySelectorAll('[data-chips=importType] .chip').forEach(x => x.classList.toggle('on', x.dataset.v === want));
      renderImport.refresh();
      return;
    }
  }
  const quiz = importType === 'quiz';
  const res = quiz ? parseQuiz(text) : parseText(text);
  const pv = document.getElementById('preview');
  const btn = document.getElementById('bulk-go');
  btn.disabled = res.total === 0;
  if (!text.trim()) { pv.innerHTML = 'Metin bekleniyor…'; return; }
  if (!res.total) {
    pv.innerHTML = `<span class="t-bad">Hiç soru bulunamadı.</span>` + badList(res.bad, quiz);
    return;
  }
  let html = `<b class="t-ok">✓ ${res.total} ${quiz ? 'quiz sorusu' : 'flash kart'} bulundu</b>`;
  if (!cid) {
    html += res.sections.filter(s => s.course).map(s => `<br>• ${esc(s.course)}: ${s.items.length} ${findCourseByName(s.course) ? '(mevcut derse eklenecek)' : '(yeni ders)'}`).join('');
    const unnamed = res.sections.filter(s => !s.course).reduce((n, s) => n + s.items.length, 0);
    if (unnamed) html += `<br><span class="t-warn">⚠ ${unnamed} soru "Ders:" başlığı olmadan yazılmış; "Diğer" dersine eklenecek.</span>`;
  }
  html += badList(res.bad, quiz);
  const first = res.sections.flatMap(s => s.items).slice(0, 3);
  html += `<div class="preview-list">${first.map(k => quiz ? quizItemHtml(k) : `<div class="qa-item"><div class="q">${esc(k.q)}</div><div class="a">${esc(k.a)}</div></div>`).join('')}
    ${res.total > 3 ? `<div class="muted small center">… ve ${res.total - 3} soru daha</div>` : ''}</div>`;
  pv.innerHTML = html;
}
function badList(bad, quiz) {
  if (!bad.length) return '';
  const items = bad.slice(0, 5).map(b => quiz ? `<li>“${esc(b.snip)}…” → ${esc(b.why)}</li>` : `<li>“${esc(b)}…” → "Cevap:" bulunamadı</li>`).join('');
  return `<div class="t-warn" style="margin-top:6px">⚠ ${bad.length} soru okunamadı ve atlanacak:<ul class="bad-list">${items}</ul>${bad.length > 5 ? `<div>… ve ${bad.length - 5} tane daha</div>` : ''}</div>`;
}
function quizItemHtml(k, showStats) {
  return `<div class="qa-item">
    <div class="q">${esc(k.q)}</div>
    <div class="opt-list">${k.opts.map((o, i) => `<div class="${i === k.ans ? 'right' : ''}"><b>${LETTERS[i]})</b> ${esc(o)}${i === k.ans ? ' ✓' : ''}</div>`).join('')}</div>
    ${showStats ? `<div class="meta">${k.seen ? `✓ ${k.right || 0} · ✗ ${k.wrong || 0}${(k.box || 0) >= LEARNED_BOX ? ' · öğrenildi' : ''}` : 'Henüz çözülmedi'}</div>` : ''}</div>`;
}
function findCourseByName(name) {
  const n = norm(name);
  return db.courses.find(c => norm(c.name) === n);
}
function insertItems(list, items, skipDup, make) {
  const seen = new Set(list.map(k => norm(k.q)));
  let added = 0, skipped = 0;
  for (const it of items) {
    const key = norm(it.q);
    if (skipDup && seen.has(key)) { skipped++; continue; }
    seen.add(key);
    list.push(make(it));
    added++;
  }
  return { added, skipped };
}
const makeCard = it => newCard(it.q, it.a);
const makeQuiz = it => newQuiz(it.q, it.opts, it.ans);

/* Quiz tek soru formu (ekleme ve düzenleme için ortak) */
function quizFormHtml(k) {
  const opts = k ? k.opts.slice() : ['', '', '', '', ''];
  const nm = 'qf' + uid();
  return `<div class="quiz-form" data-name="${nm}">
    <div class="field-label">Soru</div><textarea class="qf-q short" placeholder="Sorunun metni">${esc(k ? k.q : '')}</textarea>
    <div class="field-label">Şıklar <span class="muted">— doğru şıkkın solundaki daireye dokun</span></div>
    <div class="qf-opts">${opts.map((o, i) => qfRow(i, o, k ? k.ans === i : false, nm)).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="btn ghost qf-add" type="button">＋ Şık ekle</button><button class="btn ghost qf-del" type="button">− Son şıkkı sil</button></div>
    ${k ? '' : `<button class="btn primary block qf-save" style="margin-top:12px">Soruyu ekle</button>`}
  </div>`;
}
function qfRow(i, val, checked, nm) {
  return `<label class="qf-row"><input type="radio" name="${nm}" value="${i}" ${checked ? 'checked' : ''}><span class="letter">${LETTERS[i]}</span><input type="text" class="qf-opt" value="${esc(val)}" placeholder="${LETTERS[i]} şıkkı"></label>`;
}
function bindQuizForm(form) {
  const box = form.querySelector('.qf-opts');
  form.querySelector('.qf-add').onclick = () => {
    const n = box.children.length;
    if (n >= LETTERS.length) return toast(`En fazla ${LETTERS.length} şık eklenebilir`);
    box.insertAdjacentHTML('beforeend', qfRow(n, '', false, form.dataset.name));
  };
  form.querySelector('.qf-del').onclick = () => { if (box.children.length > 2) box.lastElementChild.remove(); };
}
function readQuizForm(form) {
  const q = form.querySelector('.qf-q').value.trim();
  const rows = Array.from(form.querySelectorAll('.qf-row'));
  const checked = form.querySelector('input[type=radio]:checked');
  const ansRow = checked ? +checked.value : -1;
  const opts = [];
  let ans = -1;
  rows.forEach((r, i) => {
    const v = r.querySelector('.qf-opt').value.trim();
    if (!v) return;
    if (i === ansRow) ans = opts.length;
    opts.push(v);
  });
  if (!q) return toast('Soru metni boş olamaz'), null;
  if (opts.length < 2) return toast('En az 2 şık yazmalısın'), null;
  if (ans < 0) return toast('Doğru şıkkı işaretle (soldaki daire)'), null;
  return { q, opts, ans };
}

/* ---------- Listeler ---------- */
let listFilter = '';
function renderCardList(cid) { renderList(cid, 'cards'); }
function renderQuizList(cid) { renderList(cid, 'quiz'); }
function renderList(cid, kind) {
  const c = course(cid);
  $app.innerHTML = `${topbar(`${c.name} · ${kind === 'quiz' ? 'Quiz soruları' : 'Flash kartlar'}`, `#/c/${cid}`,
    `<button class="icon-btn" data-act="nav" data-to="#/c/${cid}/${kind === 'quiz' ? 'add-quiz' : 'add-cards'}" aria-label="Ekle">＋</button>`)}
    <input type="search" id="search" placeholder="Ara…" value="${esc(listFilter)}" style="margin-bottom:12px">
    <div id="list"></div>`;
  const inp = document.getElementById('search');
  inp.addEventListener('input', () => { listFilter = inp.value; drawList(cid, kind); });
  drawList(cid, kind);
}
function drawList(cid, kind) {
  const c = course(cid);
  const f = norm(listFilter);
  const all = c[kind];
  const text = k => kind === 'quiz' ? k.q + ' ' + k.opts.join(' ') : k.q + ' ' + k.a;
  const items = all.map((k, i) => ({ k, i })).filter(({ k }) => !f || norm(text(k)).includes(f));
  document.getElementById('list').innerHTML = items.length
    ? `<p class="muted small">${items.length} ${kind === 'quiz' ? 'soru' : 'kart'} · düzenlemek için dokun</p>` + items.map(({ k, i }) =>
      kind === 'quiz'
        ? `<div data-act="edit-item" data-kind="quiz" data-cid="${cid}" data-id="${k.id}">${quizItemHtml({ ...k, q: `${i + 1}. ${k.q}` }, true)}</div>`
        : `<div class="qa-item" data-act="edit-item" data-kind="cards" data-cid="${cid}" data-id="${k.id}">
          <div class="q">${i + 1}. ${esc(k.q)}</div><div class="a">${esc(k.a)}</div>
          <div class="meta">${k.seen ? `✓ ${k.right || 0} · ✗ ${k.wrong || 0}${(k.box || 0) >= LEARNED_BOX ? ' · öğrenildi' : ''}` : 'Henüz çalışılmadı'}</div></div>`).join('')
    : `<div class="empty muted">${all.length ? 'Sonuç yok.' : 'Henüz bir şey eklenmemiş.'}</div>`;
}
function editItem(cid, kind, id) {
  const c = course(cid);
  const k = c[kind].find(x => x.id === id);
  if (!k) return;
  const body = kind === 'quiz' ? quizFormHtml(k)
    : `<div class="field-label">Soru</div><textarea id="e-q">${esc(k.q)}</textarea>
       <div class="field-label">Cevap</div><textarea id="e-a" class="short">${esc(k.a)}</textarea>`;
  modal(`<h3>${kind === 'quiz' ? 'Quiz sorusunu düzenle' : 'Kartı düzenle'}</h3>${body}
    <div class="row" style="justify-content:space-between;margin-top:16px">
      <div class="row"><button class="btn danger" data-x="del">🗑 Sil</button><button class="btn ghost" data-x="reset" title="İstatistiği sıfırla">↺</button></div>
      <div class="row"><button class="btn ghost" data-x="no">Vazgeç</button><button class="btn primary" data-x="yes">Kaydet</button></div>
    </div>`, (el, close) => {
    if (kind === 'quiz') bindQuizForm(el.querySelector('.quiz-form'));
    el.querySelector('[data-x=no]').onclick = close;
    el.querySelector('[data-x=yes]').onclick = () => {
      if (kind === 'quiz') {
        const v = readQuizForm(el.querySelector('.quiz-form'));
        if (!v) return;
        Object.assign(k, v);
      } else {
        const q = el.querySelector('#e-q').value.trim(), a = el.querySelector('#e-a').value.trim();
        if (!q || !a) return toast('Soru ve cevap boş olamaz');
        k.q = q; k.a = a;
      }
      save(); close(); drawList(cid, kind); toast('Kaydedildi');
    };
    el.querySelector('[data-x=reset]').onclick = () => { Object.assign(k, STAT0()); save(); close(); drawList(cid, kind); toast('İstatistik sıfırlandı'); };
    el.querySelector('[data-x=del]').onclick = async () => {
      close();
      if (await confirmBox('Bu soru silinsin mi?', 'Sil', true)) { c[kind] = c[kind].filter(x => x !== k); save(); drawList(cid, kind); toast('Silindi'); }
    };
  });
}

/* ---------- Seçim çipleri ve tercihler ---------- */
function chips(name, opts, val) {
  return `<div class="chips" data-chips="${name}">${opts.map(([v, label]) => `<button class="chip ${String(v) === String(val) ? 'on' : ''}" data-act="chip" data-v="${v}">${label}</button>`).join('')}</div>`;
}
function chipVal(name) { const el = document.querySelector(`[data-chips="${name}"] .chip.on`); return el ? el.dataset.v : null; }
const prefs = Object.assign({ fFilter: 'all', fOrder: 'shuffle', fReverse: '0', qCount: '20', qFilter: 'all', qShuffle: '0', readFont: 18 },
  JSON.parse(localStorage.getItem('soruTekrar.prefs') || '{}'));
function savePrefs() { localStorage.setItem('soruTekrar.prefs', JSON.stringify(prefs)); }

function filterPairs(pairs, filter) {
  if (filter === 'unlearned') return pairs.filter(p => (p.k.box || 0) < LEARNED_BOX);
  if (filter === 'hard') return pairs.filter(p => (p.k.wrong || 0) > 0 && (p.k.box || 0) < LEARNED_BOX).sort((a, b) => (b.k.wrong || 0) - (a.k.wrong || 0));
  if (filter === 'fresh') return pairs.filter(p => !p.k.seen);
  return pairs;
}
const FILTERS = [['all', 'Tümü'], ['unlearned', 'Öğrenilmemiş'], ['hard', 'Zor olanlar'], ['fresh', 'Hiç çalışılmamış']];
const titleOf = cid => cid === 'all' ? 'Tüm dersler' : course(cid).name;
const backOf = cid => cid === 'all' ? '#/' : `#/c/${cid}`;

/* ---------- Flash kart ---------- */
function renderFlash(cid) {
  if (session && session.type === 'flash' && session.cid === cid) return drawFlash();
  const pairs = pairsOf(cid, 'cards');
  if (!pairs.length) { toast('Bu derste flash kart yok'); return go(cid === 'all' ? '#/' : `#/c/${cid}/add-cards`); }
  $app.innerHTML = `${topbar(`${titleOf(cid)} · Flash kart`, backOf(cid))}
    <div class="panel">
      <div class="field-label">Hangi kartlar?</div>${chips('fFilter', FILTERS.map(([v, l]) => [v, `${l} (${filterPairs(pairs, v).length})`]), prefs.fFilter)}
      <div class="field-label">Sıra</div>${chips('fOrder', [['shuffle', '🔀 Karışık'], ['seq', '↓ Sıralı']], prefs.fOrder)}
      <div class="field-label">Ön yüz</div>${chips('fReverse', [['0', 'Soru → Cevap'], ['1', 'Cevap → Soru']], prefs.fReverse)}
      <button class="btn primary block" style="margin-top:18px" data-act="flash-start" data-id="${cid}">Başla</button>
    </div>
    <p class="muted small center">İpucu: Karta dokunarak çevir. Sağa kaydır = Bildim, sola kaydır = Bilmedim.</p>`;
}
function startFlash(cid, pairs) {
  if (!pairs.length) return toast('Bu seçimde kart yok');
  session = { type: 'flash', cid, list: pairs, idx: 0, flipped: false, known: [], unknown: [], history: [], reverse: prefs.fReverse === '1' };
  drawFlash();
}
function drawFlash() {
  const s = session;
  if (s.idx >= s.list.length) return drawFlashEnd();
  const { c, k } = s.list[s.idx];
  const front = s.reverse ? k.a : k.q, back = s.reverse ? k.q : k.a;
  const pct = Math.round(s.idx / s.list.length * 100);
  $app.innerHTML = `${topbar(`${titleOf(s.cid)} · Flash kart`, backOf(s.cid), `<span class="counter" aria-label="Kart numarası">${s.idx + 1} / ${s.list.length}</span>`)}
    <div class="progress-line"><span>✓ Bildim: ${s.known.length}</span><span>✗ Bilmedim: ${s.unknown.length}</span></div>
    <div class="bar" style="margin:0 0 10px"><i style="width:${pct}%;background:var(--primary)"></i></div>
    <div class="flash-wrap"><div class="flash ${s.flipped ? 'flipped' : ''}" id="flash" data-act="flip">
      <div class="face front"><span class="tag">${s.reverse ? 'CEVAP' : 'SORU'}</span>${s.cid === 'all' ? `<span class="course-name">${esc(c.name)}</span>` : ''}<div class="txt">${esc(front)}</div><span class="hint">Çevirmek için dokun</span></div>
      <div class="face back"><span class="tag">${s.reverse ? 'SORU' : 'CEVAP'}</span><div class="txt">${esc(back)}</div></div>
    </div></div>
    <div class="flash-btns">
      <button class="btn bad" data-act="flash-mark" data-ok="0">✗ Bilmedim</button>
      <button class="btn ok" data-act="flash-mark" data-ok="1">✓ Bildim</button>
    </div>
    <div class="row center-row" style="margin-top:12px">
      <button class="btn ghost" data-act="flash-prev" ${s.idx ? '' : 'disabled'}>← Önceki</button>
      <button class="btn ghost" data-act="flash-end">Bitir</button>
    </div>`;
  bindSwipe(document.getElementById('flash'));
}
function bindSwipe(el) {
  let x0 = null, y0 = 0;
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { el.dataset.swiped = '1'; flashMark(dx > 0); }
  });
}
function flashMark(ok) {
  const s = session;
  if (!s || s.type !== 'flash' || s.idx >= s.list.length || s.busy) return;
  s.busy = true;
  const p = s.list[s.idx];
  mark(p.k, ok);
  save();
  (ok ? s.known : s.unknown).push(p);
  s.history.push(ok);
  const el = document.getElementById('flash');
  if (el) el.classList.add(ok ? 'swipe-right' : 'swipe-left');
  setTimeout(() => { s.busy = false; s.idx++; s.flipped = false; drawFlash(); }, 200);
}
function drawFlashEnd() {
  const s = session;
  const total = s.known.length + s.unknown.length;
  const pct = total ? Math.round(s.known.length / total * 100) : 0;
  $app.innerHTML = `${topbar(`${titleOf(s.cid)} · Flash kart`, backOf(s.cid))}
    <div class="panel center">
      <h2>Tur bitti 🎉</h2>
      <div class="score-circle" style="--p:${pct}"><div><b>%${pct}</b><span class="muted small">${s.known.length}/${total}</span></div></div>
      <p>✓ Bildiğin: <b>${s.known.length}</b> &nbsp; ✗ Bilmediğin: <b>${s.unknown.length}</b></p>
      <div class="stack">
        ${s.unknown.length ? `<button class="btn primary block" data-act="flash-again-unknown">Bilmediklerini tekrar çalış (${s.unknown.length})</button>` : ''}
        <button class="btn block" data-act="flash-restart">Yeni tur</button>
        <button class="btn ghost block" data-act="nav" data-to="${backOf(s.cid)}">Geri dön</button>
      </div>
    </div>
    ${s.unknown.length ? `<div class="panel"><h2>Bilmediklerin</h2>${s.unknown.map(({ k }) => `<div class="qa-item review-item"><div class="q">${esc(k.q)}</div><div class="a">${esc(k.a)}</div></div>`).join('')}</div>` : ''}`;
}

/* ---------- Quiz (çoktan seçmeli, ayrı soru havuzu) ---------- */
function renderQuiz(cid) {
  if (session && session.type === 'quiz' && session.cid === cid) return drawQuiz();
  const pairs = pairsOf(cid, 'quiz');
  if (!pairs.length) { toast('Bu derste quiz sorusu yok'); return go(cid === 'all' ? '#/' : `#/c/${cid}/add-quiz`); }
  $app.innerHTML = `${topbar(`${titleOf(cid)} · Quiz`, backOf(cid))}
    <div class="panel">
      <div class="field-label">Soru sayısı</div>${chips('qCount', [['10', '10'], ['20', '20'], ['50', '50'], ['0', `Tümü (${pairs.length})`]], prefs.qCount)}
      <div class="field-label">Hangi sorular?</div>${chips('qFilter', FILTERS.map(([v, l]) => [v, `${l} (${filterPairs(pairs, v).length})`]), prefs.qFilter)}
      <div class="field-label">Şık sırası</div>${chips('qShuffle', [['0', 'Orijinal sıra'], ['1', '🔀 Karıştır']], prefs.qShuffle)}
      <p class="muted tiny" style="margin:6px 0 0">“Karıştır”, “A ve B” veya “Hepsi” gibi şıklar içeren sorularda otomatik olarak kapalı kalır.</p>
      <button class="btn primary block" style="margin-top:18px" data-act="quiz-start" data-id="${cid}">Quiz'e başla</button>
    </div>`;
}
// Başka şıklara gönderme yapan şıklar varsa karıştırma
const REF_OPT = /\b([A-H])\s*(ve|veya|ile|,)\s*[A-H]\b|\b(hepsi|hiçbiri|tümü|yukarıdakiler|yalnız\s+[A-H]\b)/i;
function startQuiz(cid, pairs, mix) {
  if (!pairs.length) return toast('Bu seçimde soru yok');
  const items = pairs.map(p => {
    const idx = p.k.opts.map((_, i) => i);
    const order = mix && !p.k.opts.some(o => REF_OPT.test(o)) ? shuffle(idx) : idx;
    return { ...p, order, answered: false, correct: null, given: null };
  });
  session = { type: 'quiz', cid, items, idx: 0, mix };
  drawQuiz();
}
function drawQuiz() {
  const s = session;
  if (s.idx >= s.items.length) return drawQuizEnd();
  const it = s.items[s.idx];
  const score = s.items.filter(x => x.correct).length;
  const pct = Math.round(s.idx / s.items.length * 100);
  const opts = it.order.map((oi, di) => {
    let cls = '';
    if (it.answered) { if (oi === it.k.ans) cls = 'correct'; else if (oi === it.given) cls = 'wrong'; }
    return `<button class="opt ${cls}" data-act="quiz-pick" data-i="${oi}" ${it.answered ? 'disabled' : ''}><span class="letter">${LETTERS[di]}</span><span>${esc(it.k.opts[oi])}</span></button>`;
  }).join('');
  const rightLetter = LETTERS[it.order.indexOf(it.k.ans)];
  let fb = '';
  if (it.answered) {
    fb = it.correct ? `<div class="feedback ok">✓ Doğru!</div>`
      : `<div class="feedback bad">✗ Yanlış. Doğru cevap: <b class="ans">${rightLetter}) ${esc(it.k.opts[it.k.ans])}</b></div>`;
    fb += `<button class="btn primary block" style="margin-top:14px" data-act="quiz-next" id="next-btn">${s.idx + 1 < s.items.length ? 'Sonraki soru →' : 'Sonucu gör'}</button>`;
  }
  $app.innerHTML = `${topbar(`${titleOf(s.cid)} · Quiz`, backOf(s.cid), `<span class="counter">${s.idx + 1} / ${s.items.length}</span>`)}
    <div class="progress-line"><span>Doğru: ${score}</span><span>Yanlış: ${s.items.filter(x => x.answered && !x.correct).length}</span></div>
    <div class="bar" style="margin:0 0 12px"><i style="width:${pct}%;background:var(--primary)"></i></div>
    <div class="panel">
      ${s.cid === 'all' ? `<div class="muted small" style="margin-bottom:6px">${esc(it.c.name)}</div>` : ''}
      <div class="q-text">${esc(it.k.q)}</div>
      <div class="options">${opts}</div>
      ${fb}
    </div>
    <div class="row center-row">${it.answered ? '' : `<button class="btn ghost" data-act="quiz-skip">Boş bırak</button>`}<button class="btn ghost" data-act="quiz-finish">Quiz'i bitir</button></div>`;
  const nb = document.getElementById('next-btn');
  if (nb) nb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function quizAnswer(given) {
  const it = session.items[session.idx];
  if (it.answered) return;
  it.answered = true; it.given = given; it.correct = given === it.k.ans;
  mark(it.k, it.correct);
  save();
  drawQuiz();
}
function drawQuizEnd() {
  const s = session;
  const done = s.items.filter(x => x.answered);
  const right = done.filter(x => x.correct).length;
  const wrong = done.filter(x => !x.correct);
  const pct = done.length ? Math.round(right / done.length * 100) : 0;
  const msg = pct >= 90 ? 'Harika! 🏆' : pct >= 70 ? 'Çok iyi! 👏' : pct >= 50 ? 'Fena değil, devam! 💪' : 'Tekrar zamanı 📖';
  $app.innerHTML = `${topbar(`${titleOf(s.cid)} · Quiz sonucu`, backOf(s.cid))}
    <div class="panel center">
      <h2>${msg}</h2>
      <div class="score-circle" style="--p:${pct}"><div><b>%${pct}</b><span class="muted small">${right}/${done.length}</span></div></div>
      <p>✓ Doğru: <b>${right}</b> &nbsp; ✗ Yanlış: <b>${wrong.length}</b>${done.length < s.items.length ? ` &nbsp; – Cevaplanmayan: <b>${s.items.length - done.length}</b>` : ''}</p>
      <div class="stack">
        ${wrong.length ? `<button class="btn primary block" data-act="quiz-retry-wrong">Yanlışları tekrar çöz (${wrong.length})</button>` : ''}
        <button class="btn block" data-act="quiz-new">Yeni quiz</button>
        <button class="btn ghost block" data-act="nav" data-to="${backOf(s.cid)}">Geri dön</button>
      </div>
    </div>
    ${wrong.length ? `<div class="panel"><h2>Yanlış yaptıkların</h2>${wrong.map(it => `<div class="qa-item review-item">
      <div class="q">${esc(it.k.q)}</div>
      <div class="a">✓ ${esc(it.k.opts[it.k.ans])}</div>
      <div class="meta t-bad">Senin cevabın: ${it.given == null ? 'boş' : esc(it.k.opts[it.given])}</div></div>`).join('')}</div>` : ''}`;
}

/* ---------- Özetler ---------- */
function renderSummaries(cid) {
  const c = course(cid);
  $app.innerHTML = `${topbar(`${c.name} · Özet`, `#/c/${cid}`)}
    ${c.sums.length ? `<div class="stack" style="margin-bottom:14px">${c.sums.map(s => `
      <div class="sum-item" data-act="nav" data-to="#/c/${cid}/ozet/${s.id}">
        <span class="ico">📖</span>
        <div class="grow"><b>${esc(s.title)}</b><div class="muted tiny">${new Date(s.added).toLocaleDateString('tr-TR')} · yaklaşık ${Math.max(1, Math.round(s.size / 1000))} dk okuma${readPct(s.id) ? ` · %${readPct(s.id)} okundu` : ''}</div></div>
        <button class="icon-btn sm" data-act="sum-rename" data-cid="${cid}" data-id="${s.id}" aria-label="Adını değiştir">✏️</button>
        <button class="icon-btn sm" data-act="sum-delete" data-cid="${cid}" data-id="${s.id}" aria-label="Sil">🗑</button>
      </div>`).join('')}</div>` : `<div class="empty"><div class="ico">📖</div><p class="muted">Bu derse henüz özet eklenmemiş.</p></div>`}
    <div class="panel"><h2>📂 Dosyadan özet ekle</h2>
      <p class="muted small" style="margin-top:0">Word (<b>.docx</b>, <b>.doc</b>), metin (<b>.txt</b>, <b>.md</b>) veya <b>.json</b> dosyası seç. Başlıklar, kalın yazılar, listeler ve tablolar korunur; okuma kolaylığı için otomatik düzenlenir.</p>
      <button class="btn primary block" data-act="sum-import" data-id="${cid}">Dosya seç</button></div>
    <div class="panel"><h2>✍️ Metin yapıştırarak ekle</h2>
      <input type="text" id="sum-title" placeholder="Başlık (örn: 1. Ünite)" style="margin-bottom:10px">
      <textarea id="sum-text" placeholder="Özet metnini buraya yapıştır…"></textarea>
      <button class="btn block" style="margin-top:10px" data-act="sum-paste" data-id="${cid}">Kaydet</button></div>`;
}
function readPct(sid) { const p = parseFloat(localStorage.getItem(POS_KEY + sid)); return p > 0.02 ? Math.min(100, Math.round(p * 100)) : 0; }

function runsHtml(runs) {
  return runs.map(([t, f]) => {
    let h = esc(t).replace(/\n/g, '<br>');
    if (f & 1) h = `<b>${h}</b>`;
    if (f & 2) h = `<i>${h}</i>`;
    if (f & 4) h = `<u>${h}</u>`;
    return h;
  }).join('');
}
function blocksHtml(blocks) {
  let hi = 0;
  return blocks.map(b => {
    if (b.t === 'h') return `<h${b.l + 1} id="h-${hi++}" class="rh">${runsHtml(b.r)}</h${b.l + 1}>`;
    if (b.t === 'p') return `<p>${runsHtml(b.r)}</p>`;
    if (b.t === 'li') return `<div class="li d${b.d || 0}"><span class="mk">${b.o ? Docs.listMark(b) : ['•', '◦', '▪', '–'][(b.d || 0) % 4]}</span><div>${runsHtml(b.r)}</div></div>`;
    if (b.t === 'hr') return '<hr>';
    if (b.t === 'tb') return `<div class="tbl-wrap"><table>${b.rows.map((r, ri) => `<tr>${r.map(cell => ri === 0 ? `<th>${runsHtml(cell)}</th>` : `<td>${runsHtml(cell)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    return '';
  }).join('');
}
function renderReader(cid, sid) {
  const c = course(cid);
  const meta = c.sums.find(s => s.id === sid);
  if (!meta) return go(`#/c/${cid}/ozet`);
  const blocks = loadSum(sid);
  const heads = blocks.filter(b => b.t === 'h');
  $app.innerHTML = `<div class="read-progress"><i id="rp"></i></div>
    ${topbar(meta.title, c.sums.length > 1 ? `#/c/${cid}/ozet` : `#/c/${cid}`, `
      <button class="icon-btn" data-act="read-search" aria-label="Ara">🔍</button>
      <button class="icon-btn" data-act="read-font" aria-label="Yazı boyutu">Aa</button>
      ${heads.length ? `<button class="icon-btn" data-act="read-toc" aria-label="İçindekiler">☰</button>` : ''}`)}
    <div id="read-tools"></div>
    <article class="reader" id="reader" style="font-size:${prefs.readFont}px">${blocksHtml(blocks)}</article>
    <p class="muted tiny center" style="margin-top:30px">— Özetin sonu —</p>
    <button class="fab" id="to-top" data-act="to-top" aria-label="Başa dön" hidden>↑</button>`;
  const rp = document.getElementById('rp'), top = document.getElementById('to-top');
  let saveT;
  const onScroll = () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    const p = h > 0 ? Math.min(1, scrollY / h) : 1;
    rp.style.width = (p * 100) + '%';
    top.hidden = scrollY < 600;
    clearTimeout(saveT);
    saveT = setTimeout(() => localStorage.setItem(POS_KEY + sid, String(p)), 300);
  };
  addEventListener('scroll', onScroll, { passive: true });
  readerCleanup = () => { removeEventListener('scroll', onScroll); clearTimeout(saveT); };
  const pos = parseFloat(localStorage.getItem(POS_KEY + sid));
  requestAnimationFrame(() => {
    if (pos > 0.02 && pos < 0.98) {
      scrollTo(0, pos * (document.documentElement.scrollHeight - innerHeight));
      toast('Kaldığın yerden devam ediyorsun');
    }
    onScroll();
  });
}
// Özette arama: eşleşmeleri işaretle, ileri/geri gez
const readSearch = { hits: [], cur: -1 };
function clearMarks(root) {
  root.querySelectorAll('mark.hl').forEach(m => m.replaceWith(document.createTextNode(m.textContent)));
  root.normalize();
}
function doSearch(q) {
  const root = document.getElementById('reader');
  clearMarks(root);
  readSearch.hits = []; readSearch.cur = -1;
  const ql = q.trim().toLocaleLowerCase('tr');
  if (ql.length >= 2) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const txt = node.textContent, low = txt.toLocaleLowerCase('tr');
      if (low.length !== txt.length || !low.includes(ql)) continue;
      const frag = document.createDocumentFragment();
      let last = 0, i;
      while ((i = low.indexOf(ql, last)) >= 0) {
        frag.appendChild(document.createTextNode(txt.slice(last, i)));
        const m = document.createElement('mark'); m.className = 'hl'; m.textContent = txt.slice(i, i + ql.length);
        frag.appendChild(m); readSearch.hits.push(m);
        last = i + ql.length;
      }
      frag.appendChild(document.createTextNode(txt.slice(last)));
      node.replaceWith(frag);
    }
  }
  if (readSearch.hits.length) stepSearch(1);
  updateSearchCount(ql.length >= 2);
}
function stepSearch(d) {
  const h = readSearch.hits;
  if (!h.length) return;
  if (readSearch.cur >= 0) h[readSearch.cur].classList.remove('cur');
  readSearch.cur = (readSearch.cur + d + h.length) % h.length;
  h[readSearch.cur].classList.add('cur');
  h[readSearch.cur].scrollIntoView({ block: 'center', behavior: 'smooth' });
  updateSearchCount(true);
}
function updateSearchCount(active) {
  const el = document.getElementById('sr-count');
  if (el) el.textContent = !active ? '' : readSearch.hits.length ? `${readSearch.cur + 1}/${readSearch.hits.length}` : 'Yok';
}

/* ---------- Yardım ---------- */
function renderHelp() {
  $app.innerHTML = `${topbar('Nasıl kullanılır?', '#/')}
    <div class="panel"><h2>🃏 Flash kart metni</h2>
      <p>Her soru satır başında <b>Soru:</b> (veya <b>Soru 1:</b>) ile başlar, cevap <b>Cevap:</b> ile verilir. Cevap aynı satırda ya da alt satırda olabilir.</p>
      <div class="example">Soru 1: Çeşitli sembol, harf, rakam ve işaretlerle temsil edilen ... ne ad verilir? Cevap: Veri.
Soru: Tam rekabetçi duruma nazaran ... ne ad verilir?
Cevap: Dara kaybı.</div></div>
    <div class="panel"><h2>📝 Quiz metni (çoktan seçmeli)</h2>
      <p>Soru, alt alta şıklar (<b>A)</b>, <b>B)</b>, <b>C)</b>…) ve en altta doğru cevap. <b>Cevap:</b> satırı quizde gösterilmez; yalnızca doğru şıkkı belirlemek için kullanılır.</p>
      <div class="example">${esc(EX_QUIZ)}</div>
      <p class="small muted">Cevap harf (<b>Cevap: B</b>), harf+metin (<b>Cevap: B) Dara kaybı</b>) veya şıkkın metni (<b>Cevap: Dara kaybı</b>) olabilir. Şıklar <b>A.</b> / <b>a)</b> şeklinde de yazılabilir, 2 ile 8 arası şık desteklenir.</p>
      <p class="small muted">Flash kartlar ve quiz soruları birbirinden tamamen ayrıdır: flash karta eklenen sorular quizde çıkmaz.</p></div>
    <div class="panel"><h2>📖 Özet</h2>
      <p>Her derse bir veya birden fazla özet ekleyebilirsin: <b>.docx</b>, <b>.doc</b>, <b>.txt</b>, <b>.md</b>, <b>.json</b>. Okurken yazı boyutunu değiştirebilir (Aa), içindekiler listesinden (☰) başlıklara atlayabilir, metin içinde arama yapabilirsin (🔍). Kaldığın yer hatırlanır.</p>
      <p class="small muted">Düz metinde: BÜYÜK HARFLİ veya kısa satırlar başlık, “- madde” satırları liste, “Terim: açıklama” satırlarında terim kalın gösterilir. <b>#</b> başlık ve <b>**kalın**</b> yazımı da desteklenir.</p></div>
    <div class="panel"><h2>Birden fazla dersi tek seferde eklemek</h2>
      <p>Ana sayfadaki <b>Toplu içe aktar</b>'da önce türü seç (Flash kart / Quiz), sonra her dersin başına <b>Ders:</b> satırı ekle:</p>
      <div class="example">Ders: Yönetim Bilişim Sistemleri
Soru 1: ... Cevap: Veri.

Ders: E-Ticaret
Soru: ... Cevap: Dolaylı e-ticaret.</div></div>
    <div class="panel"><h2>İlerleme</h2>
      <p>Bir soruyu üst üste ${LEARNED_BOX} kez doğru bilince “öğrenildi” sayılır; yanlış yaparsan sayaç sıfırlanır. “Zor olanlar” filtresi yanlış yaptığın ve henüz öğrenmediğin soruları getirir.</p></div>
    <div class="panel"><h2>Yedekleme</h2><p>Veriler yalnızca bu cihazda saklanır, internet gerekmez. ⚙️ Ayarlar'dan yedek al; yedeği diğer cihazına (telefon ↔ tablet) aktarabilirsin. Yedek; kartları, quiz sorularını, özetleri ve ilerlemeyi içerir.</p></div>`;
}

/* ---------- Ayarlar / Yedek ---------- */
function storageSize() {
  let n = 0;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('soruTekrar')) n += (localStorage.getItem(k) || '').length; }
  return n;
}
function renderSettings() {
  const cards = pairsOf('all', 'cards').length, quiz = pairsOf('all', 'quiz').length;
  const sums = db.courses.reduce((n, c) => n + c.sums.length, 0);
  $app.innerHTML = `${topbar('Ayarlar ve yedek', '#/')}
    <div class="panel"><h2>💾 Yedek al</h2>
      <p class="muted small">Tüm dersler, flash kartlar, quiz soruları, özetler ve ilerleme tek bir dosyaya kaydedilir. Bu dosyayı diğer cihazına (telefon ↔ tablet) aktarıp “Yedeği geri yükle” ile açabilirsin.</p>
      <button class="btn primary block" data-act="backup" ${db.courses.length ? '' : 'disabled'}>Yedek dosyası oluştur</button></div>
    <div class="panel"><h2>♻️ Yedeği geri yükle</h2>
      <p class="muted small">Daha önce aldığın .json yedek dosyasını seç.</p>
      <button class="btn block" data-act="restore">Yedek dosyası seç</button></div>
    <div class="panel"><h2>Bilgi</h2>
      <p class="small">${db.courses.length} ders · ${cards} flash kart · ${quiz} quiz sorusu · ${sums} özet<br>${(storageSize() / 1024).toFixed(0)} KB veri. Tüm veriler yalnızca bu cihazda saklanır.</p>
      <button class="btn danger" data-act="wipe">Tüm verileri sil</button></div>`;
}
function exportData() {
  return {
    app: 'SoruTekrar', version: 2, exported: new Date().toISOString(),
    courses: db.courses.map(c => ({ ...c, sums: c.sums.map(s => ({ ...s, blocks: loadSum(s.id) })) })),
  };
}
async function restoreBackup() {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  let data;
  try { data = JSON.parse(f.text); } catch (e) { return toast('Bu dosya geçerli bir yedek değil'); }
  if (!data || !Array.isArray(data.courses)) return toast('Bu dosya geçerli bir yedek değil');
  const nC = data.courses.reduce((t, c) => t + (c.cards || []).length, 0);
  const nQ = data.courses.reduce((t, c) => t + (c.quiz || []).length, 0);
  const nS = data.courses.reduce((t, c) => t + (c.sums || []).length, 0);
  modal(`<h3>Yedeği geri yükle</h3><p>Dosyada <b>${data.courses.length} ders</b>, ${nC} flash kart, ${nQ} quiz sorusu, ${nS} özet var.</p>
    <div class="stack"><button class="btn primary block" data-x="merge">Mevcut verilerle birleştir</button>
    <button class="btn danger block" data-x="replace">Mevcut verileri sil, yedeği yükle</button>
    <button class="btn ghost block" data-x="no">Vazgeç</button></div>`, (el, close) => {
    el.querySelector('[data-x=no]').onclick = close;
    el.querySelector('[data-x=replace]').onclick = () => {
      wipeAll();
      db = { version: 2, courses: data.courses.map(sanitizeCourse) };
      save(); close(); session = null; toast('Yedek yüklendi'); go('#/');
    };
    el.querySelector('[data-x=merge]').onclick = () => {
      let added = 0;
      for (const ic of data.courses.map(sanitizeCourse)) {
        const ex = findCourseByName(ic.name);
        if (!ex) { ic.color = COLORS[db.courses.length % COLORS.length]; db.courses.push(ic); added += ic.cards.length + ic.quiz.length; continue; }
        for (const kind of ['cards', 'quiz']) {
          const map = new Map(ex[kind].map(k => [norm(k.q), k]));
          for (const k of ic[kind]) {
            const old = map.get(norm(k.q));
            if (!old) { ex[kind].push(k); added++; }
            else if ((k.seen || 0) > (old.seen || 0)) Object.assign(old, { box: k.box, seen: k.seen, right: k.right, wrong: k.wrong, last: k.last });
          }
        }
        const titles = new Set(ex.sums.map(s => norm(s.title)));
        for (const s of ic.sums) { if (titles.has(norm(s.title))) dropSum(s.id); else ex.sums.push(s); }
      }
      save(); close(); session = null; toast(`Birleştirildi: ${added} yeni soru`); go('#/');
    };
  });
}
function sanitizeCourse(c) {
  const stats = k => ({ box: +k.box || 0, seen: +k.seen || 0, right: +k.right || 0, wrong: +k.wrong || 0, last: +k.last || 0 });
  const sums = [];
  for (const s of (c.sums || [])) {
    if (!Array.isArray(s.blocks)) continue;
    const id = uid();
    if (storeSum(id, s.blocks)) sums.push({ id, title: String(s.title || 'Özet'), added: +s.added || Date.now(), size: +s.size || Docs.blocksText(s.blocks).length });
  }
  return {
    id: uid(), name: String(c.name || 'Ders'), color: c.color || COLORS[0], created: c.created || Date.now(),
    cards: (c.cards || []).filter(k => k && k.q && k.a).map(k => ({ id: uid(), q: String(k.q), a: String(k.a), ...stats(k) })),
    quiz: (c.quiz || []).filter(k => k && k.q && Array.isArray(k.opts) && k.opts.length >= 2 && k.opts[k.ans] !== undefined)
      .map(k => ({ id: uid(), q: String(k.q), opts: k.opts.map(String), ans: +k.ans, ...stats(k) })),
    sums,
  };
}
function wipeAll() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(SUM_KEY) || k.startsWith(POS_KEY)) keys.push(k); }
  keys.forEach(k => localStorage.removeItem(k));
  db = { version: 2, courses: [] };
}
async function importSummaryFile(cid) {
  const c = course(cid);
  const f = await pickFile(ACCEPT_SUM);
  if (!f) return;
  toast('Özet okunuyor…', 10000);
  await new Promise(r => setTimeout(r, 30)); // bildirimin görünmesi için
  let blocks;
  try { blocks = Docs.parseFile(f.name, f.buf); }
  catch (e) { return toast('Dosya okunamadı: ' + (e && e.message || e), 5000); }
  const title = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Özet';
  const meta = addSummary(c, title, blocks);
  if (!meta) return;
  toast(`“${title}” eklendi`);
  go(`#/c/${cid}/ozet/${meta.id}`);
}

/* ---------- Olaylar ---------- */
const actions = {
  nav: el => go(el.dataset.to),
  back: el => location.replace(el.dataset.to),
  open: el => go(`#/c/${el.dataset.id}`),
  chip: el => {
    const box = el.closest('[data-chips]');
    box.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === el));
    const name = box.dataset.chips;
    if (name === 'importType') { importType = el.dataset.v; importTypeTouched = true; renderImport.refresh(); return; }
    prefs[name] = el.dataset.v; savePrefs();
  },
  'add-course': async () => {
    const name = await promptBox('Yeni ders', '', 'Örn: Mikro İktisat');
    if (!name) return;
    if (findCourseByName(name)) return toast('Bu isimde bir ders zaten var');
    const c = addCourse(name);
    toast('Ders eklendi');
    go(`#/c/${c.id}`);
  },
  'rename-course': async el => {
    const c = course(el.dataset.id);
    const name = await promptBox('Ders adı', c.name);
    if (!name) return;
    c.name = name; save(); render();
  },
  'delete-course': async el => {
    const c = course(el.dataset.id);
    if (!await confirmBox(`"${c.name}" dersi; ${c.cards.length} flash kart, ${c.quiz.length} quiz sorusu ve ${c.sums.length} özetiyle birlikte silinecek. Bu işlem geri alınamaz.`, 'Sil', true)) return;
    c.sums.forEach(s => dropSum(s.id));
    db.courses = db.courses.filter(x => x !== c); save(); toast('Ders silindi'); go('#/');
  },
  'reset-course': async el => {
    const c = course(el.dataset.id);
    if (!await confirmBox('Bu dersteki flash kart ve quiz ilerlemesi sıfırlanacak. Sorular silinmez.', 'Sıfırla', true)) return;
    [...c.cards, ...c.quiz].forEach(k => Object.assign(k, STAT0())); save(); render(); toast('İlerleme sıfırlandı');
  },
  'export-course': el => {
    const c = course(el.dataset.id);
    if (c.cards.length) saveFile(`${safeName(c.name)}_flash.txt`, c.cards.map((k, i) => `Soru ${i + 1}: ${k.q}\nCevap: ${k.a}`).join('\n\n') + '\n', 'text/plain');
    if (c.quiz.length) {
      const txt = c.quiz.map((k, i) => `Soru ${i + 1}: ${k.q}\n${k.opts.map((o, j) => `${LETTERS[j]}) ${o}`).join('\n')}\nCevap: ${LETTERS[k.ans]}`).join('\n\n') + '\n';
      if (c.cards.length) setTimeout(() => saveFile(`${safeName(c.name)}_quiz.txt`, txt, 'text/plain'), window.Android ? 1500 : 300);
      else saveFile(`${safeName(c.name)}_quiz.txt`, txt, 'text/plain');
    }
  },
  'add-one-card': el => {
    const c = course(el.dataset.id);
    const q = document.getElementById('one-q').value.trim(), a = document.getElementById('one-a').value.trim();
    if (!q || !a) return toast('Soru ve cevap boş olamaz');
    c.cards.push(newCard(q, a)); save();
    document.getElementById('one-q').value = ''; document.getElementById('one-a').value = '';
    document.getElementById('one-q').focus();
    toast(`Kart eklendi (toplam ${c.cards.length})`);
  },
  'load-txt': async () => {
    const f = await pickFile(ACCEPT_TXT);
    if (!f) return;
    let text = f.text;
    if (/\.(docx?|rtf)$/i.test(f.name)) { try { text = Docs.blocksText(Docs.parseFile(f.name, f.buf)); } catch (e) { return toast('Dosya okunamadı'); } }
    document.getElementById('bulk').value = text;
    document.getElementById('file-name').textContent = f.name;
    updatePreview(document.getElementById('bulk-go').dataset.id || null);
  },
  'bulk-import': async el => {
    const cid = el.dataset.id || null;
    const quiz = importType === 'quiz';
    const kind = quiz ? 'quiz' : 'cards';
    const res = quiz ? parseQuiz(document.getElementById('bulk').value) : parseText(document.getElementById('bulk').value);
    if (!res.total) return;
    const skipDup = document.getElementById('skip-dup').checked;
    const make = quiz ? makeQuiz : makeCard;
    let added = 0, skipped = 0;
    if (cid) {
      const c = course(cid);
      if (document.getElementById('replace-all')?.checked && c[kind].length) {
        if (!await confirmBox(`Bu dersteki ${c[kind].length} ${quiz ? 'quiz sorusu' : 'kart'} silinip yerine ${res.total} yenisi eklenecek.`, 'Değiştir', true)) return;
        c[kind] = [];
      }
      ({ added, skipped } = insertItems(c[kind], res.sections.flatMap(s => s.items), skipDup, make));
      save();
      toast(`${added} ${quiz ? 'quiz sorusu' : 'kart'} eklendi${skipped ? `, ${skipped} tekrar atlandı` : ''}`);
      go(`#/c/${cid}`);
    } else {
      let made = 0;
      for (const sec of res.sections) {
        if (!sec.items.length) continue;
        const name = sec.course || 'Diğer';
        let c = findCourseByName(name);
        if (!c) { c = addCourse(name); made++; }
        const r = insertItems(c[kind], sec.items, skipDup, make);
        added += r.added; skipped += r.skipped;
      }
      save();
      toast(`${added} ${quiz ? 'quiz sorusu' : 'kart'} eklendi${made ? `, ${made} yeni ders` : ''}${skipped ? `, ${skipped} tekrar atlandı` : ''}`);
      go('#/');
    }
  },
  'edit-item': el => editItem(el.dataset.cid, el.dataset.kind, el.dataset.id),

  'flash-start': el => {
    const cid = el.dataset.id;
    let pairs = filterPairs(pairsOf(cid, 'cards'), chipVal('fFilter'));
    if (chipVal('fOrder') === 'shuffle') pairs = shuffle(pairs);
    startFlash(cid, pairs);
  },
  flip: el => {
    if (el.dataset.swiped) { delete el.dataset.swiped; return; }
    session.flipped = !session.flipped;
    el.classList.toggle('flipped', session.flipped);
  },
  'flash-mark': el => flashMark(el.dataset.ok === '1'),
  'flash-prev': () => {
    const s = session;
    if (!s.idx) return;
    s.idx--; s.flipped = false;
    (s.history.pop() ? s.known : s.unknown).pop();
    drawFlash();
  },
  'flash-end': () => { session.list = session.list.slice(0, session.idx); drawFlash(); },
  'flash-again-unknown': () => startFlash(session.cid, shuffle(session.unknown)),
  'flash-restart': () => { const cid = session.cid; session = null; renderFlash(cid); },

  'quiz-start': el => {
    const cid = el.dataset.id;
    const filter = chipVal('qFilter');
    let pairs = filterPairs(pairsOf(cid, 'quiz'), filter);
    if (filter !== 'hard') pairs = shuffle(pairs);
    const n = +chipVal('qCount');
    if (n) pairs = pairs.slice(0, n);
    startQuiz(cid, shuffle(pairs), chipVal('qShuffle') === '1');
  },
  'quiz-pick': el => quizAnswer(+el.dataset.i),
  'quiz-skip': () => { session.idx++; drawQuiz(); },
  'quiz-next': () => { session.idx++; drawQuiz(); },
  'quiz-finish': () => { session.idx = session.items.length; drawQuiz(); },
  'quiz-retry-wrong': () => {
    const wrong = session.items.filter(x => x.answered && !x.correct).map(({ c, k }) => ({ c, k }));
    startQuiz(session.cid, shuffle(wrong), session.mix);
  },
  'quiz-new': () => { const cid = session.cid; session = null; renderQuiz(cid); },

  'sum-import': el => importSummaryFile(el.dataset.id),
  'sum-paste': el => {
    const c = course(el.dataset.id);
    const text = document.getElementById('sum-text').value;
    if (!text.trim()) return toast('Önce özet metnini yapıştır');
    const title = document.getElementById('sum-title').value.trim() || `Özet ${c.sums.length + 1}`;
    const meta = addSummary(c, title, Docs.fromText(text));
    if (meta) { toast('Özet kaydedildi'); go(`#/c/${c.id}/ozet/${meta.id}`); }
  },
  'sum-rename': async (el, e) => {
    e.stopPropagation();
    const s = course(el.dataset.cid).sums.find(x => x.id === el.dataset.id);
    const t = await promptBox('Özet başlığı', s.title);
    if (t) { s.title = t; save(); render(); }
  },
  'sum-delete': async (el, e) => {
    e.stopPropagation();
    const c = course(el.dataset.cid);
    const s = c.sums.find(x => x.id === el.dataset.id);
    if (!await confirmBox(`“${s.title}” özeti silinsin mi?`, 'Sil', true)) return;
    dropSum(s.id); c.sums = c.sums.filter(x => x !== s); save(); render(); toast('Özet silindi');
  },
  'read-font': () => {
    const tools = document.getElementById('read-tools');
    if (tools.dataset.mode === 'font') { tools.innerHTML = ''; tools.dataset.mode = ''; return; }
    tools.dataset.mode = 'font';
    tools.innerHTML = `<div class="read-bar"><span class="muted small">Yazı boyutu</span>
      <button class="btn ghost sm" data-act="font-step" data-d="-1">A−</button><b id="fs-val">${prefs.readFont}</b>
      <button class="btn ghost sm" data-act="font-step" data-d="1">A+</button></div>`;
  },
  'font-step': el => {
    prefs.readFont = Math.max(14, Math.min(30, prefs.readFont + (+el.dataset.d) * 2)); savePrefs();
    document.getElementById('reader').style.fontSize = prefs.readFont + 'px';
    document.getElementById('fs-val').textContent = prefs.readFont;
  },
  'read-search': () => {
    const tools = document.getElementById('read-tools');
    if (tools.dataset.mode === 'search') { tools.innerHTML = ''; tools.dataset.mode = ''; clearMarks(document.getElementById('reader')); return; }
    tools.dataset.mode = 'search';
    tools.innerHTML = `<div class="read-bar"><input type="search" id="sr-q" placeholder="Özette ara…" enterkeyhint="search">
      <span class="muted small" id="sr-count"></span>
      <button class="btn ghost sm" data-act="sr-step" data-d="-1">↑</button><button class="btn ghost sm" data-act="sr-step" data-d="1">↓</button></div>`;
    const q = document.getElementById('sr-q');
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => doSearch(q.value), 250); });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); stepSearch(1); } });
    setTimeout(() => q.focus(), 50);
  },
  'sr-step': el => stepSearch(+el.dataset.d),
  'read-toc': () => {
    const hs = Array.from(document.querySelectorAll('#reader .rh'));
    modal(`<h3>İçindekiler</h3><div class="toc">${hs.map(h => `<button class="toc-item l${h.tagName[1]}" data-h="${h.id}">${esc(h.textContent)}</button>`).join('')}</div>
      <div class="row end"><button class="btn ghost" data-x="no">Kapat</button></div>`, (el, close) => {
      el.querySelector('[data-x=no]').onclick = close;
      el.querySelectorAll('.toc-item').forEach(b => { b.onclick = () => { close(); document.getElementById(b.dataset.h).scrollIntoView({ block: 'start' }); }; });
    });
  },
  'to-top': () => scrollTo({ top: 0, behavior: 'smooth' }),

  backup: () => saveFile(`soru-tekrar-yedek-${stamp()}.json`, JSON.stringify(exportData()), 'application/json'),
  restore: () => restoreBackup(),
  wipe: async () => {
    if (!await confirmBox('Tüm dersler, sorular, özetler ve ilerleme kalıcı olarak silinecek. Önce yedek almanı öneririz.', 'Hepsini sil', true)) return;
    if (!await confirmBox('Son kez soruyorum: tüm veriler silinsin mi?', 'Evet, sil', true)) return;
    wipeAll(); save(); session = null; toast('Tüm veriler silindi'); go('#/');
  },
};

document.addEventListener('click', e => {
  // Quiz tek soru formundaki "Soruyu ekle" düğmesi
  const qs = e.target.closest('.qf-save');
  if (qs) {
    const cid = location.hash.split('/')[2];
    const c = course(cid);
    const form = qs.closest('.quiz-form');
    const v = readQuizForm(form);
    if (!v || !c) return;
    c.quiz.push(newQuiz(v.q, v.opts, v.ans)); save();
    form.querySelector('.qf-q').value = '';
    form.querySelectorAll('.qf-opt').forEach(i => { i.value = ''; });
    form.querySelectorAll('input[type=radio]').forEach(i => { i.checked = false; });
    form.querySelector('.qf-q').focus();
    toast(`Quiz sorusu eklendi (toplam ${c.quiz.length})`);
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || (!$app.contains(el) && !$modal.contains(el))) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el, e);
});
// Klavye kısayolları (tablet klavyesi için)
document.addEventListener('keydown', e => {
  if (!session || $modal.innerHTML) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (session.type === 'flash' && session.idx < session.list.length) {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); const el = document.getElementById('flash'); if (el) actions.flip(el); }
    else if (e.key === 'ArrowRight') flashMark(true);
    else if (e.key === 'ArrowLeft') flashMark(false);
  } else if (session.type === 'quiz' && session.idx < session.items.length) {
    const it = session.items[session.idx];
    if (it.answered && e.key === 'Enter') actions['quiz-next']();
    else if (!it.answered) {
      const k = e.key.toUpperCase();
      const di = /^[1-8]$/.test(k) ? +k - 1 : LETTERS.indexOf(k);
      if (di >= 0 && di < it.order.length) quizAnswer(it.order[di]);
    }
  }
});
window.addEventListener('hashchange', render);
// Android geri tuşu: açık pencereyi kapat veya bir üst sayfaya dön. false → uygulamadan çık.
window.appBack = () => {
  if ($modal.innerHTML) { $modal.innerHTML = ''; return true; }
  const b = document.querySelector('#app [data-act=back]');
  if (b) { location.replace(b.dataset.to); return true; }
  return false;
};
render();

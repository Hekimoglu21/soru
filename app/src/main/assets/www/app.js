'use strict';
/* Soru Tekrar — internetsiz flash kart + quiz uygulaması.
   Tüm veriler cihazda (localStorage) tutulur. */

const KEY = 'soruTekrar.v1';
const COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#ea580c', '#db2777', '#7c3aed', '#ca8a04', '#dc2626'];
const LEARNED_BOX = 3; // bu kutuya ulaşan kart "öğrenildi" sayılır

/* ---------- Veri ---------- */
let db = loadDb();

function loadDb() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.courses)) return d;
  } catch (e) { /* bozuk veri */ }
  return { version: 1, courses: [] };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('Kaydedilemedi! Depolama dolu olabilir.'); }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const course = id => db.courses.find(c => c.id === id);
const newCard = (q, a) => ({ id: uid(), q, a, box: 0, seen: 0, right: 0, wrong: 0, last: 0 });

function addCourse(name) {
  const c = { id: uid(), name: name.trim(), color: COLORS[db.courses.length % COLORS.length], created: Date.now(), cards: [] };
  db.courses.push(c);
  save();
  return c;
}
// cid === 'all' → bütün derslerin kartları
function pairsOf(cid) {
  const list = cid === 'all' ? db.courses : [course(cid)].filter(Boolean);
  return list.flatMap(c => c.cards.map(k => ({ c, k })));
}
function statsOf(cards) {
  const s = { total: cards.length, learned: 0, fresh: 0, hard: 0 };
  for (const k of cards) {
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

/* ---------- Metin ayrıştırma ----------
   Desteklenen kalıplar:
     Soru 1: ... Cevap: ...          (aynı satırda)
     Soru: ...  \n  Cevap: ...       (alt satırda)
     Ders: İktisat                   (toplu içe aktarmada ders başlığı)
   "Yanıt:" da "Cevap:" yerine kabul edilir. */
const RE_MARK = /^[ \t]*(?:[-*•]\s*)?(?:\d+[.)]\s*)?(Ders|DERS|Soru|SORU|soru)\s*(?:\d+\s*)?[:.)\-–]/gm;
const RE_ANS = /(?:^|[\s?.!)"'”])(Cevap|CEVAP|cevap|Yanıt|YANIT|yanıt)\s*[:\-–]/;

function cleanAnswer(a) {
  a = a.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  // tek cümlelik cevaplarda sondaki noktayı kaldır ("Veri." → "Veri")
  if (/\.$/.test(a) && !/\.\s/.test(a.slice(0, -1)) && !/\.\.$/.test(a)) a = a.slice(0, -1).trim();
  return a;
}
function parseText(text) {
  text = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  const marks = [];
  let m;
  RE_MARK.lastIndex = 0;
  while ((m = RE_MARK.exec(text))) marks.push({ type: m[1].toLowerCase() === 'ders' ? 'ders' : 'soru', start: m.index, end: m.index + m[0].length });
  const sections = [];
  let cur = { course: null, cards: [] };
  let bad = [];
  marks.forEach((mk, i) => {
    const body = text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : text.length);
    if (mk.type === 'ders') {
      if (cur.cards.length || cur.course) sections.push(cur);
      cur = { course: body.split('\n')[0].trim(), cards: [] };
      return;
    }
    const am = RE_ANS.exec(body);
    if (!am) { if (body.trim()) bad.push(body.trim().slice(0, 80)); return; }
    const ansStart = am.index + am[0].length;
    const lead = am[0].length - am[0].replace(/^[\s?.!)"'”]/, '').length; // soru metnine ait ? işaretini koru
    const q = body.slice(0, am.index + lead).replace(/\s+/g, ' ').trim();
    const a = cleanAnswer(body.slice(ansStart));
    if (q && a) cur.cards.push({ q, a });
    else bad.push(body.trim().slice(0, 80));
  });
  if (cur.cards.length || cur.course) sections.push(cur);
  const total = sections.reduce((n, s) => n + s.cards.length, 0);
  return { sections, total, bad };
}

/* ---------- Cevap karşılaştırma (yazılı quiz) ---------- */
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
  const d = lev(a, b), L = Math.max(a.length, b.length);
  return L >= 5 && d / L <= 0.2;
}
function checkAnswer(given, correct) {
  const g = norm(given);
  if (!g) return false;
  const variants = new Set([norm(correct), norm(correct.replace(/\([^)]*\)/g, ' '))]);
  (correct.match(/\(([^)]*)\)/g) || []).forEach(p => variants.add(norm(p)));
  correct.split(/\s*(?:\/|;|\bveya\b)\s*/i).forEach(p => variants.add(norm(p)));
  variants.delete('');
  for (const v of variants) if (similar(g, v)) return true;
  return false;
}

/* ---------- Yardımcı arayüz ---------- */
const $app = document.getElementById('app');
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function modal(html, onMount) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
  const back = root.firstElementChild;
  const close = () => { root.innerHTML = ''; };
  back.addEventListener('click', e => { if (e.target === back) close(); });
  if (onMount) onMount(back.firstElementChild, close);
  return close;
}
function confirmBox(msg, okText = 'Evet', danger = false) {
  return new Promise(res => {
    modal(`<h3>Emin misin?</h3><p>${esc(msg)}</p>
      <div class="row"><button class="btn ghost" data-x="no">Vazgeç</button><button class="btn ${danger ? 'bad' : 'primary'}" data-x="yes">${esc(okText)}</button></div>`,
    (el, close) => {
      el.querySelector('[data-x=no]').onclick = () => { close(); res(false); };
      el.querySelector('[data-x=yes]').onclick = () => { close(); res(true); };
    });
  });
}
function promptBox(title, value = '', placeholder = '') {
  return new Promise(res => {
    modal(`<h3>${esc(title)}</h3><input type="text" value="${esc(value)}" placeholder="${esc(placeholder)}">
      <div class="row"><button class="btn ghost" data-x="no">Vazgeç</button><button class="btn primary" data-x="yes">Kaydet</button></div>`,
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

// Dosya seçme (WebView içinde de çalışır)
function pickFile() {
  return new Promise(res => {
    const inp = document.getElementById('file-input');
    inp.value = '';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return res(null);
      const r = new FileReader();
      r.onload = () => {
        const buf = r.result;
        let txt = new TextDecoder('utf-8').decode(buf);
        if (txt.includes('�')) { // UTF-8 değilse Türkçe Windows kodlamasını dene
          try { txt = new TextDecoder('windows-1254').decode(buf); } catch (e) { /* yoksay */ }
        }
        res({ name: f.name, text: txt.replace(/^﻿/, '') });
      };
      r.onerror = () => res(null);
      r.readAsArrayBuffer(f);
    };
    inp.click();
  });
}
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

/* ---------- Sayfalar ---------- */
let session = null; // aktif flash/quiz oturumu

function render() {
  const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  window.scrollTo(0, 0);
  document.getElementById('modal-root').innerHTML = '';
  if (!parts.length) return renderHome();
  if (parts[0] === 'settings') return renderSettings();
  if (parts[0] === 'import') return renderImport(null);
  if (parts[0] === 'help') return renderHelp();
  if (parts[0] === 'c') {
    const cid = parts[1];
    if (cid !== 'all' && !course(cid)) return go('#/');
    const page = parts[2] || '';
    if (page === 'flash') return renderFlash(cid);
    if (page === 'quiz') return renderQuiz(cid);
    if (cid === 'all') return go('#/');
    if (page === 'list') return renderList(cid);
    if (page === 'import') return renderImport(cid);
    return renderCourse(cid);
  }
  go('#/');
}

function renderHome() {
  session = null;
  const all = pairsOf('all').map(p => p.k);
  const st = statsOf(all);
  const tiles = db.courses.map(c => {
    const s = statsOf(c.cards);
    const pct = s.total ? Math.round(s.learned / s.total * 100) : 0;
    return `<div class="course-tile" style="--c:${c.color}" data-act="open" data-id="${c.id}">
      <b>${esc(c.name)}</b>
      <span class="muted small">${s.total} soru · %${pct} öğrenildi${s.hard ? ` · ${s.hard} zor` : ''}</span>
      <div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('');
  $app.innerHTML = `${topbar('📚 Soru Tekrar', null, `<button class="icon-btn" data-act="nav" data-to="#/help" aria-label="Yardım">?</button><button class="icon-btn" data-act="nav" data-to="#/settings" aria-label="Ayarlar">⚙️</button>`)}
    ${db.courses.length ? `
      ${st.total ? `<div class="stats">
        <div class="stat"><b>${db.courses.length}</b><span>Ders</span></div>
        <div class="stat"><b>${st.total}</b><span>Soru</span></div>
        <div class="stat"><b>${st.learned}</b><span>Öğrenilen</span></div>
        <div class="stat"><b>${st.hard}</b><span>Zor</span></div></div>` : ''}
      <div class="course-grid">${tiles}</div>
      <div class="row" style="margin-bottom:14px">
        <button class="btn primary grow" data-act="add-course">＋ Ders ekle</button>
        <button class="btn grow" data-act="nav" data-to="#/import">📥 Toplu içe aktar</button>
      </div>
      ${db.courses.length > 1 && st.total ? `<div class="panel"><h2>🔀 Tüm dersler karışık</h2>
        <div class="row"><button class="btn grow" data-act="nav" data-to="#/c/all/flash">🃏 Kartlar</button>
        <button class="btn grow" data-act="nav" data-to="#/c/all/quiz">📝 Quiz</button></div></div>` : ''}
    ` : `<div class="empty"><div class="ico">📚</div><h2>Hoş geldin!</h2>
      <p class="muted">Önce bir ders ekle, sonra soru-cevap metnini yapıştır.<br>Birden fazla dersi tek seferde de aktarabilirsin.</p>
      <div class="stack" style="max-width:360px;margin:20px auto 0">
        <button class="btn primary block" data-act="add-course">＋ Ders ekle</button>
        <button class="btn block" data-act="nav" data-to="#/import">📥 Toplu içe aktar</button>
        <button class="btn ghost block" data-act="nav" data-to="#/help">Metin nasıl olmalı?</button>
      </div></div>`}`;
}

function renderCourse(cid) {
  session = null;
  const c = course(cid);
  const s = statsOf(c.cards);
  const has = s.total > 0;
  $app.innerHTML = `${topbar(c.name, '#/')}
    <div class="stats">
      <div class="stat"><b>${s.total}</b><span>Toplam</span></div>
      <div class="stat"><b style="color:var(--ok)">${s.learned}</b><span>Öğrenilen</span></div>
      <div class="stat"><b>${s.fresh}</b><span>Yeni</span></div>
      <div class="stat"><b style="color:var(--bad)">${s.hard}</b><span>Zor</span></div>
    </div>
    ${has ? '' : `<div class="panel center"><p>Bu derste henüz soru yok.</p><button class="btn primary" data-act="nav" data-to="#/c/${cid}/import">📥 Soru ekle</button></div>`}
    <div class="big-actions">
      <button class="big-action" data-act="nav" data-to="#/c/${cid}/flash" ${has ? '' : 'disabled'}><span class="ico">🃏</span><b>Flash kart</b><span class="muted">Kartı çevir, bildin mi?</span></button>
      <button class="big-action" data-act="nav" data-to="#/c/${cid}/quiz" ${has ? '' : 'disabled'}><span class="ico">📝</span><b>Quiz</b><span class="muted">Çoktan seçmeli / yazılı</span></button>
      <button class="big-action" data-act="nav" data-to="#/c/${cid}/import"><span class="ico">📥</span><b>Soru ekle</b><span class="muted">Toplu metin veya tek tek</span></button>
      <button class="big-action" data-act="nav" data-to="#/c/${cid}/list"><span class="ico">📋</span><b>Sorular</b><span class="muted">Gör, ara, düzenle</span></button>
    </div>
    <div class="panel"><h2>Ders ayarları</h2>
      <div class="row">
        <button class="btn ghost" data-act="rename-course" data-id="${cid}">✏️ Adını değiştir</button>
        <button class="btn ghost" data-act="export-course" data-id="${cid}" ${has ? '' : 'disabled'}>📤 Metin olarak dışa aktar</button>
        <button class="btn ghost" data-act="reset-course" data-id="${cid}" ${has ? '' : 'disabled'}>↺ İlerlemeyi sıfırla</button>
        <button class="btn danger" data-act="delete-course" data-id="${cid}">🗑 Dersi sil</button>
      </div></div>`;
}

/* ----- Soru ekleme / içe aktarma ----- */
function renderImport(cid) {
  const c = cid ? course(cid) : null;
  const title = c ? `${c.name} · Soru ekle` : 'Toplu içe aktar';
  $app.innerHTML = `${topbar(title, c ? `#/c/${cid}` : '#/')}
    ${c ? `<div class="panel"><h2>✍️ Tek soru ekle</h2>
      <div class="field-label">Soru</div><textarea id="one-q" style="min-height:90px" placeholder="Sorunun metni"></textarea>
      <div class="field-label">Cevap</div><input type="text" id="one-a" placeholder="Cevap">
      <button class="btn primary block" style="margin-top:12px" data-act="add-one" data-id="${cid}">Ekle</button></div>` : ''}
    <div class="panel"><h2>📋 ${c ? 'Toplu metin ekle' : 'Birden çok derse toplu aktar'}</h2>
      <p class="muted small" style="margin-top:0">${c
        ? 'Soru-cevap metnini aşağıya yapıştır veya .txt dosyası seç.'
        : 'Her dersin başına <b>Ders: Ders Adı</b> satırı yaz. Aynı adlı ders varsa sorular ona eklenir, yoksa yeni ders oluşturulur.'}</p>
      <div class="example">${c ? 'Soru 1: ... sorusu? Cevap: Veri.\nSoru: ... sorusu?\nCevap: Enformasyon.'
        : 'Ders: Yönetim Bilişim Sistemleri\nSoru 1: ... ? Cevap: Veri.\nSoru 2: ... ? Cevap: Enformasyon.\n\nDers: Mikro İktisat\nSoru: ... ?\nCevap: Dara kaybı.'}</div>
      <div class="row" style="margin:12px 0 8px"><button class="btn" data-act="load-txt">📂 .txt dosyası seç</button><span class="muted small" id="file-name"></span></div>
      <textarea id="bulk" placeholder="Metni buraya yapıştır…"></textarea>
      <label class="check"><input type="checkbox" id="skip-dup" checked> Aynı soru zaten varsa atla</label>
      ${c ? `<label class="check"><input type="checkbox" id="replace-all"> Bu dersteki mevcut soruları sil, yenileriyle değiştir</label>` : ''}
      <div id="preview" class="muted small" style="margin-top:10px">Metin bekleniyor…</div>
      <button class="btn primary block" style="margin-top:12px" id="bulk-go" data-act="bulk-import" data-id="${cid || ''}" disabled>İçe aktar</button>
    </div>`;
  const ta = document.getElementById('bulk');
  ta.addEventListener('input', () => updatePreview(cid));
}
function updatePreview(cid) {
  const res = parseText(document.getElementById('bulk').value);
  const pv = document.getElementById('preview');
  const btn = document.getElementById('bulk-go');
  btn.disabled = res.total === 0;
  if (!document.getElementById('bulk').value.trim()) { pv.innerHTML = 'Metin bekleniyor…'; return; }
  if (!res.total) { pv.innerHTML = `<span style="color:var(--bad)">Hiç soru bulunamadı. Her soru <b>Soru:</b> ile başlamalı ve <b>Cevap:</b> içermeli.</span>`; return; }
  let html = `<b style="color:var(--ok)">✓ ${res.total} soru bulundu</b>`;
  if (!cid) {
    const named = res.sections.filter(s => s.course);
    const unnamed = res.sections.filter(s => !s.course).reduce((n, s) => n + s.cards.length, 0);
    html += named.map(s => `<br>• ${esc(s.course)}: ${s.cards.length} soru ${course(findCourseByName(s.course)?.id) ? '(mevcut derse eklenecek)' : '(yeni ders)'}`).join('');
    if (unnamed) html += `<br><span style="color:var(--warn)">⚠ ${unnamed} soru "Ders:" başlığı olmadan yazılmış; bunlar "Diğer" dersine eklenecek.</span>`;
  }
  if (res.bad.length) html += `<br><span style="color:var(--warn)">⚠ ${res.bad.length} parça okunamadı (Cevap: bulunamadı): ${res.bad.slice(0, 3).map(b => `“${esc(b)}…”`).join(', ')}</span>`;
  const first = res.sections.flatMap(s => s.cards).slice(0, 3);
  html += `<div class="preview-list">${first.map(k => `<div class="qa-item"><div class="q">${esc(k.q)}</div><div class="a">${esc(k.a)}</div></div>`).join('')}${res.total > 3 ? `<div class="muted small center">… ve ${res.total - 3} soru daha</div>` : ''}</div>`;
  pv.innerHTML = html;
}
function findCourseByName(name) {
  const n = norm(name);
  return db.courses.find(c => norm(c.name) === n);
}
function insertCards(c, cards, skipDup) {
  const seen = new Set(c.cards.map(k => norm(k.q)));
  let added = 0, skipped = 0;
  for (const { q, a } of cards) {
    const key = norm(q);
    if (skipDup && seen.has(key)) { skipped++; continue; }
    seen.add(key);
    c.cards.push(newCard(q, a));
    added++;
  }
  return { added, skipped };
}

/* ----- Soru listesi ----- */
let listFilter = '';
function renderList(cid) {
  const c = course(cid);
  $app.innerHTML = `${topbar(`${c.name} · Sorular`, `#/c/${cid}`, `<button class="icon-btn" data-act="nav" data-to="#/c/${cid}/import" aria-label="Soru ekle">＋</button>`)}
    <input type="search" id="search" placeholder="Soru veya cevapta ara…" value="${esc(listFilter)}" style="margin-bottom:12px">
    <div id="list"></div>`;
  const inp = document.getElementById('search');
  inp.addEventListener('input', () => { listFilter = inp.value; drawList(cid); });
  drawList(cid);
}
function drawList(cid) {
  const c = course(cid);
  const f = norm(listFilter);
  const items = c.cards.map((k, i) => ({ k, i })).filter(({ k }) => !f || norm(k.q + ' ' + k.a).includes(f));
  document.getElementById('list').innerHTML = items.length
    ? `<p class="muted small">${items.length} soru · düzenlemek için dokun</p>` + items.map(({ k, i }) => `<div class="qa-item" data-act="edit-card" data-cid="${cid}" data-id="${k.id}">
        <div class="q">${i + 1}. ${esc(k.q)}</div><div class="a">${esc(k.a)}</div>
        <div class="meta">${k.seen ? `✓ ${k.right || 0} · ✗ ${k.wrong || 0} · kutu ${k.box || 0}/5${(k.box || 0) >= LEARNED_BOX ? ' · öğrenildi' : ''}` : 'Henüz çalışılmadı'}</div></div>`).join('')
    : `<div class="empty muted">${c.cards.length ? 'Sonuç yok.' : 'Bu derste soru yok.'}</div>`;
}
function editCard(cid, id) {
  const c = course(cid);
  const k = c.cards.find(x => x.id === id);
  if (!k) return;
  modal(`<h3>Soruyu düzenle</h3>
    <div class="field-label">Soru</div><textarea id="e-q">${esc(k.q)}</textarea>
    <div class="field-label">Cevap</div><textarea id="e-a" style="min-height:70px">${esc(k.a)}</textarea>
    <div class="row" style="justify-content:space-between">
      <div class="row"><button class="btn danger" data-x="del">🗑 Sil</button><button class="btn ghost" data-x="reset">↺</button></div>
      <div class="row" style="margin:0"><button class="btn ghost" data-x="no">Vazgeç</button><button class="btn primary" data-x="yes">Kaydet</button></div>
    </div>`, (el, close) => {
    el.querySelector('[data-x=no]').onclick = close;
    el.querySelector('[data-x=yes]').onclick = () => {
      const q = el.querySelector('#e-q').value.trim(), a = el.querySelector('#e-a').value.trim();
      if (!q || !a) return toast('Soru ve cevap boş olamaz');
      k.q = q; k.a = a; save(); close(); drawList(cid); toast('Kaydedildi');
    };
    el.querySelector('[data-x=reset]').onclick = () => {
      Object.assign(k, { box: 0, seen: 0, right: 0, wrong: 0, last: 0 }); save(); close(); drawList(cid); toast('Bu sorunun istatistiği sıfırlandı');
    };
    el.querySelector('[data-x=del]').onclick = async () => {
      close();
      if (await confirmBox('Bu soru silinsin mi?', 'Sil', true)) { c.cards = c.cards.filter(x => x !== k); save(); drawList(cid); toast('Soru silindi'); }
    };
  });
}

/* ----- Seçim çipleri ----- */
function chips(name, opts, val) {
  return `<div class="chips" data-chips="${name}">${opts.map(([v, label]) => `<button class="chip ${String(v) === String(val) ? 'on' : ''}" data-act="chip" data-v="${v}">${label}</button>`).join('')}</div>`;
}
function chipVal(name) { const el = document.querySelector(`[data-chips="${name}"] .chip.on`); return el ? el.dataset.v : null; }
const prefs = Object.assign({ fFilter: 'all', fOrder: 'shuffle', fReverse: '0', qMode: 'mc', qCount: '20', qFilter: 'all' }, JSON.parse(localStorage.getItem('soruTekrar.prefs') || '{}'));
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

/* ----- Flash kart ----- */
function renderFlash(cid) {
  if (session && session.type === 'flash' && session.cid === cid) return drawFlash();
  const pairs = pairsOf(cid);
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
  session = { type: 'flash', cid, list: pairs, idx: 0, flipped: false, known: [], unknown: [], reverse: prefs.fReverse === '1' };
  drawFlash();
}
function drawFlash() {
  const s = session;
  if (s.idx >= s.list.length) return drawFlashEnd();
  const { c, k } = s.list[s.idx];
  const front = s.reverse ? k.a : k.q, back = s.reverse ? k.q : k.a;
  const pct = Math.round(s.idx / s.list.length * 100);
  $app.innerHTML = `${topbar(`${titleOf(s.cid)} · Flash kart`, backOf(s.cid))}
    <div class="progress-line"><span>${s.idx + 1} / ${s.list.length}</span><span>✓ ${s.known.length} · ✗ ${s.unknown.length}</span></div>
    <div class="bar" style="margin:0 0 10px"><i style="width:${pct}%;background:var(--primary)"></i></div>
    <div class="flash-wrap"><div class="flash ${s.flipped ? 'flipped' : ''}" id="flash" data-act="flip">
      <div class="face front"><span class="tag">${s.reverse ? 'CEVAP' : 'SORU'}</span>${s.cid === 'all' ? `<span class="course-name">${esc(c.name)}</span>` : ''}<div class="txt">${esc(front)}</div><span class="hint">Çevirmek için dokun</span></div>
      <div class="face back"><span class="tag">${s.reverse ? 'SORU' : 'CEVAP'}</span><div class="txt">${esc(back)}</div></div>
    </div></div>
    <div class="flash-btns">
      <button class="btn bad" data-act="flash-mark" data-ok="0">✗ Bilmedim</button>
      <button class="btn ok" data-act="flash-mark" data-ok="1">✓ Bildim</button>
    </div>
    <div class="row" style="justify-content:center;margin-top:12px">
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
  if (!s || s.type !== 'flash' || s.idx >= s.list.length) return;
  const p = s.list[s.idx];
  mark(p.k, ok);
  save();
  (ok ? s.known : s.unknown).push(p);
  s.history = s.history || [];
  s.history.push(ok);
  const el = document.getElementById('flash');
  if (el) el.classList.add(ok ? 'swipe-right' : 'swipe-left');
  setTimeout(() => { s.idx++; s.flipped = false; drawFlash(); }, 200);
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

/* ----- Quiz ----- */
function renderQuiz(cid) {
  if (session && session.type === 'quiz' && session.cid === cid) return drawQuiz();
  const pairs = pairsOf(cid);
  $app.innerHTML = `${topbar(`${titleOf(cid)} · Quiz`, backOf(cid))}
    <div class="panel">
      <div class="field-label">Soru tipi</div>${chips('qMode', [['mc', '🔘 Çoktan seçmeli'], ['text', '⌨️ Yazılı'], ['mix', '🔀 Karışık']], prefs.qMode)}
      <div class="field-label">Soru sayısı</div>${chips('qCount', [['10', '10'], ['20', '20'], ['50', '50'], ['0', `Tümü (${pairs.length})`]], prefs.qCount)}
      <div class="field-label">Hangi sorular?</div>${chips('qFilter', FILTERS.map(([v, l]) => [v, `${l} (${filterPairs(pairs, v).length})`]), prefs.qFilter)}
      <button class="btn primary block" style="margin-top:18px" data-act="quiz-start" data-id="${cid}">Quiz'e başla</button>
    </div>
    <p class="muted small center">Çoktan seçmeli şıklar, aynı dersin diğer cevaplarından otomatik üretilir.<br>Yazılı modda küçük yazım hataları ve Türkçe karakter farkları tolere edilir.</p>`;
}
function buildOptions(pair, mixed) {
  const right = pair.k.a;
  const rn = norm(right);
  let pool = pair.c.cards;
  if (new Set(pool.map(k => norm(k.a))).size < 4 && mixed !== false) pool = pairsOf('all').map(p => p.k);
  const seen = new Set([rn]);
  const cands = [];
  for (const k of shuffle(pool)) {
    const n = norm(k.a);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    cands.push(k.a);
  }
  if (!cands.length) return null;
  // uzunluğu doğru cevaba yakın olan çeldiricileri tercih et
  const L = right.length;
  cands.sort((a, b) => Math.abs(a.length - L) * (0.7 + Math.random() * 0.6) - Math.abs(b.length - L) * (0.7 + Math.random() * 0.6));
  const picks = shuffle(cands.slice(0, 6)).slice(0, 3);
  return shuffle([right, ...picks]);
}
function startQuiz(cid, pairs, mode) {
  if (!pairs.length) return toast('Bu seçimde soru yok');
  const items = pairs.map(p => {
    let type = mode === 'mix' ? (Math.random() < 0.5 ? 'mc' : 'text') : mode;
    let options = null;
    if (type === 'mc') { options = buildOptions(p); if (!options) type = 'text'; }
    return { ...p, type, options, answered: false, correct: null, given: null };
  });
  session = { type: 'quiz', cid, items, idx: 0, mode };
  drawQuiz();
}
function drawQuiz() {
  const s = session;
  if (s.idx >= s.items.length) return drawQuizEnd();
  const it = s.items[s.idx];
  const score = s.items.filter(x => x.correct).length;
  const pct = Math.round(s.idx / s.items.length * 100);
  let body = '';
  if (it.type === 'mc') {
    body = `<div class="options">${it.options.map((o, i) => {
      let cls = '';
      if (it.answered) { if (o === it.k.a) cls = 'correct'; else if (o === it.given) cls = 'wrong'; }
      return `<button class="opt ${cls}" data-act="quiz-pick" data-i="${i}" ${it.answered ? 'disabled' : ''}><span class="letter">${'ABCD'[i]}</span><span>${esc(o)}</span></button>`;
    }).join('')}</div>`;
  } else {
    body = `<div style="margin-top:16px">
      <input type="text" id="ans" placeholder="Cevabını yaz…" autocomplete="off" autocapitalize="off" ${it.answered ? `disabled value="${esc(it.given || '')}"` : ''}>
      ${it.answered ? '' : `<div class="row" style="margin-top:10px"><button class="btn ghost" data-act="quiz-giveup">Bilmiyorum</button><button class="btn primary grow" data-act="quiz-check">Kontrol et</button></div>`}
    </div>`;
  }
  let fb = '';
  if (it.answered) {
    fb = it.correct
      ? `<div class="feedback ok">✓ Doğru!${it.type === 'text' && norm(it.given) !== norm(it.k.a) ? ` Tam cevap: <b class="ans">${esc(it.k.a)}</b>` : ''}</div>`
      : `<div class="feedback bad">✗ Yanlış. Doğru cevap: <b class="ans">${esc(it.k.a)}</b>
         ${it.type === 'text' && it.given ? `<div style="margin-top:8px"><button class="btn ghost" data-act="quiz-override" style="min-height:38px;padding:6px 12px">Aslında doğru bildim</button></div>` : ''}</div>`;
    fb += `<button class="btn primary block" style="margin-top:14px" data-act="quiz-next" id="next-btn">${s.idx + 1 < s.items.length ? 'Sonraki soru →' : 'Sonucu gör'}</button>`;
  }
  $app.innerHTML = `${topbar(`${titleOf(s.cid)} · Quiz`, backOf(s.cid))}
    <div class="progress-line"><span>Soru ${s.idx + 1} / ${s.items.length}</span><span>Doğru: ${score}</span></div>
    <div class="bar" style="margin:0 0 12px"><i style="width:${pct}%;background:var(--primary)"></i></div>
    <div class="panel">
      ${s.cid === 'all' ? `<div class="muted small" style="margin-bottom:6px">${esc(it.c.name)}</div>` : ''}
      <div class="q-text">${esc(it.k.q)}</div>
      ${body}${fb}
    </div>
    <div class="row" style="justify-content:center"><button class="btn ghost" data-act="quiz-finish">Quiz'i bitir</button></div>`;
  const ans = document.getElementById('ans');
  if (ans && !it.answered) {
    setTimeout(() => ans.focus(), 60);
    ans.addEventListener('keydown', e => { if (e.key === 'Enter') quizCheck(); });
  }
  const nb = document.getElementById('next-btn');
  if (nb) nb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function quizAnswer(given, correct) {
  const it = session.items[session.idx];
  if (it.answered) return;
  it.answered = true; it.given = given; it.correct = correct;
  mark(it.k, correct);
  save();
  drawQuiz();
}
function quizCheck() {
  const inp = document.getElementById('ans');
  if (!inp) return;
  const v = inp.value.trim();
  if (!v) return toast('Bir cevap yaz veya "Bilmiyorum"a bas');
  quizAnswer(v, checkAnswer(v, session.items[session.idx].k.a));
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
      <div class="q">${esc(it.k.q)}</div><div class="a">✓ ${esc(it.k.a)}</div>
      ${it.given ? `<div class="meta" style="color:var(--bad)">Senin cevabın: ${esc(it.given)}</div>` : '<div class="meta">Boş bırakıldı</div>'}</div>`).join('')}</div>` : ''}`;
}

/* ----- Yardım ----- */
function renderHelp() {
  $app.innerHTML = `${topbar('Nasıl kullanılır?', '#/')}
    <div class="panel"><h2>Metin formatı</h2>
      <p>Her soru satır başında <b>Soru:</b> (veya <b>Soru 1:</b>, <b>Soru 2:</b>…) ile başlamalı, cevap <b>Cevap:</b> ile verilmeli. Cevap aynı satırda ya da alt satırda olabilir.</p>
      <div class="example">Soru 1: Çeşitli sembol, harf, rakam ve işaretlerle temsil edilen ... ne ad verilir? Cevap: Veri.
Soru 2: Yöneticilerin kararları için ... verilere ne denir? Cevap: Enformasyon.

Soru: Tam rekabetçi duruma nazaran ... ne ad verilir?
Cevap: Dara kaybı.</div>
      <p class="small muted">Boş satırlar, numaralar ve cevap sonundaki nokta sorun olmaz.</p></div>
    <div class="panel"><h2>Birden fazla dersi tek seferde eklemek</h2>
      <p>Ana sayfadaki <b>Toplu içe aktar</b>'da her dersin başına <b>Ders:</b> satırı ekle:</p>
      <div class="example">Ders: Yönetim Bilişim Sistemleri
Soru 1: ... Cevap: Veri.

Ders: E-Ticaret
Soru: ... Cevap: Dolaylı e-ticaret.</div></div>
    <div class="panel"><h2>Çalışma modları</h2>
      <p><b>🃏 Flash kart:</b> Soruyu gör, karta dokunup cevabı aç, “Bildim / Bilmedim” de. Tur sonunda bilmediklerini tekrar çalışabilirsin.</p>
      <p><b>📝 Quiz:</b> Çoktan seçmeli (şıklar dersin diğer cevaplarından gelir), yazılı veya karışık. Sonunda yanlışlarını tekrar çözebilirsin.</p>
      <p><b>Öğrenildi</b>: Bir soruyu üst üste ${LEARNED_BOX} kez doğru bilince “öğrenildi” sayılır; yanlış yaparsan sayaç sıfırlanır. “Zor olanlar” filtresi daha önce yanlış yaptığın ve henüz öğrenmediğin soruları getirir.</p></div>
    <div class="panel"><h2>Yedekleme</h2><p>Veriler yalnızca bu cihazda saklanır, internet gerekmez. Uygulamayı silmeden önce ⚙️ Ayarlar'dan yedek al; yedeği diğer cihazına (telefon ↔ tablet) aktarabilirsin.</p></div>`;
}

/* ----- Ayarlar / Yedek ----- */
function renderSettings() {
  const total = pairsOf('all').length;
  const size = (localStorage.getItem(KEY) || '').length;
  $app.innerHTML = `${topbar('Ayarlar ve yedek', '#/')}
    <div class="panel"><h2>💾 Yedek al</h2>
      <p class="muted small">Tüm dersler, sorular ve ilerleme tek bir dosyaya kaydedilir. Bu dosyayı diğer cihazına (telefon ↔ tablet) aktarıp “Yedeği geri yükle” ile açabilirsin.</p>
      <button class="btn primary block" data-act="backup" ${total || db.courses.length ? '' : 'disabled'}>Yedek dosyası oluştur</button></div>
    <div class="panel"><h2>♻️ Yedeği geri yükle</h2>
      <p class="muted small">Daha önce aldığın .json yedek dosyasını seç.</p>
      <button class="btn block" data-act="restore">Yedek dosyası seç</button></div>
    <div class="panel"><h2>Bilgi</h2>
      <p class="small">${db.courses.length} ders · ${total} soru · ${(size / 1024).toFixed(1)} KB veri<br>Tüm veriler yalnızca bu cihazda saklanır. İnternet bağlantısı gerekmez.</p>
      <button class="btn danger" data-act="wipe">Tüm verileri sil</button></div>`;
}
async function restoreBackup() {
  const f = await pickFile();
  if (!f) return;
  let data;
  try { data = JSON.parse(f.text); } catch (e) { return toast('Bu dosya geçerli bir yedek değil'); }
  if (!data || !Array.isArray(data.courses)) return toast('Bu dosya geçerli bir yedek değil');
  const n = data.courses.reduce((t, c) => t + (c.cards || []).length, 0);
  modal(`<h3>Yedeği geri yükle</h3><p>Dosyada <b>${data.courses.length} ders, ${n} soru</b> var.</p>
    <div class="stack"><button class="btn primary block" data-x="merge">Mevcut verilerle birleştir</button>
    <button class="btn danger block" data-x="replace">Mevcut verileri sil, yedeği yükle</button>
    <button class="btn ghost block" data-x="no">Vazgeç</button></div>`, (el, close) => {
    el.querySelector('[data-x=no]').onclick = close;
    el.querySelector('[data-x=replace]').onclick = () => {
      db = { version: 1, courses: data.courses.map(sanitizeCourse) }; save(); close(); session = null; toast('Yedek yüklendi'); go('#/');
    };
    el.querySelector('[data-x=merge]').onclick = () => {
      let added = 0;
      for (const ic of data.courses.map(sanitizeCourse)) {
        const ex = findCourseByName(ic.name);
        if (!ex) { ic.color = COLORS[db.courses.length % COLORS.length]; db.courses.push(ic); added += ic.cards.length; continue; }
        const map = new Map(ex.cards.map(k => [norm(k.q), k]));
        for (const k of ic.cards) {
          const old = map.get(norm(k.q));
          if (!old) { ex.cards.push(k); added++; }
          else if ((k.seen || 0) > (old.seen || 0)) Object.assign(old, { box: k.box, seen: k.seen, right: k.right, wrong: k.wrong, last: k.last });
        }
      }
      save(); close(); session = null; toast(`Birleştirildi: ${added} yeni soru`); go('#/');
    };
  });
}
function sanitizeCourse(c) {
  return {
    id: uid(), name: String(c.name || 'Ders'), color: c.color || COLORS[0], created: c.created || Date.now(),
    cards: (c.cards || []).filter(k => k && k.q && k.a).map(k => ({
      id: uid(), q: String(k.q), a: String(k.a), box: +k.box || 0, seen: +k.seen || 0, right: +k.right || 0, wrong: +k.wrong || 0, last: +k.last || 0,
    })),
  };
}

/* ---------- Olaylar ---------- */
const actions = {
  nav: el => go(el.dataset.to),
  back: el => location.replace(el.dataset.to),
  open: el => go(`#/c/${el.dataset.id}`),
  chip: el => {
    const box = el.closest('[data-chips]');
    box.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === el));
    prefs[box.dataset.chips] = el.dataset.v; savePrefs();
  },
  'add-course': async () => {
    const name = await promptBox('Yeni ders', '', 'Örn: Mikro İktisat');
    if (!name) return;
    if (findCourseByName(name)) return toast('Bu isimde bir ders zaten var');
    const c = addCourse(name);
    toast('Ders eklendi');
    go(`#/c/${c.id}/import`);
  },
  'rename-course': async el => {
    const c = course(el.dataset.id);
    const name = await promptBox('Ders adı', c.name);
    if (!name) return;
    c.name = name; save(); render();
  },
  'delete-course': async el => {
    const c = course(el.dataset.id);
    if (!await confirmBox(`"${c.name}" dersi ve içindeki ${c.cards.length} soru silinecek. Bu işlem geri alınamaz.`, 'Sil', true)) return;
    db.courses = db.courses.filter(x => x !== c); save(); toast('Ders silindi'); go('#/');
  },
  'reset-course': async el => {
    const c = course(el.dataset.id);
    if (!await confirmBox('Bu dersteki tüm soruların ilerlemesi (bildim/bilmedim istatistikleri) sıfırlanacak. Sorular silinmez.', 'Sıfırla', true)) return;
    c.cards.forEach(k => Object.assign(k, { box: 0, seen: 0, right: 0, wrong: 0, last: 0 })); save(); render(); toast('İlerleme sıfırlandı');
  },
  'export-course': el => {
    const c = course(el.dataset.id);
    const txt = c.cards.map((k, i) => `Soru ${i + 1}: ${k.q}\nCevap: ${k.a}`).join('\n\n') + '\n';
    saveFile(`${safeName(c.name)}.txt`, txt, 'text/plain');
  },
  'add-one': el => {
    const c = course(el.dataset.id);
    const q = document.getElementById('one-q').value.trim(), a = document.getElementById('one-a').value.trim();
    if (!q || !a) return toast('Soru ve cevap boş olamaz');
    c.cards.push(newCard(q, a)); save();
    document.getElementById('one-q').value = ''; document.getElementById('one-a').value = '';
    document.getElementById('one-q').focus();
    toast(`Eklendi (derste ${c.cards.length} soru)`);
  },
  'load-txt': async (el) => {
    const f = await pickFile();
    if (!f) return;
    const ta = document.getElementById('bulk');
    ta.value = f.text;
    document.getElementById('file-name').textContent = f.name;
    const cid = document.getElementById('bulk-go').dataset.id || null;
    updatePreview(cid);
  },
  'bulk-import': async el => {
    const cid = el.dataset.id || null;
    const res = parseText(document.getElementById('bulk').value);
    if (!res.total) return;
    const skipDup = document.getElementById('skip-dup').checked;
    let added = 0, skipped = 0;
    if (cid) {
      const c = course(cid);
      if (document.getElementById('replace-all')?.checked) {
        if (!await confirmBox(`Bu dersteki ${c.cards.length} soru silinip yerine ${res.total} soru eklenecek.`, 'Değiştir', true)) return;
        c.cards = [];
      }
      const r = insertCards(c, res.sections.flatMap(s => s.cards), skipDup);
      added = r.added; skipped = r.skipped;
      save();
      toast(`${added} soru eklendi${skipped ? `, ${skipped} tekrar atlandı` : ''}`);
      go(`#/c/${cid}`);
    } else {
      let made = 0;
      for (const sec of res.sections) {
        if (!sec.cards.length) continue;
        const name = sec.course || 'Diğer';
        let c = findCourseByName(name);
        if (!c) { c = addCourse(name); made++; }
        const r = insertCards(c, sec.cards, skipDup);
        added += r.added; skipped += r.skipped;
      }
      save();
      toast(`${added} soru eklendi${made ? `, ${made} yeni ders` : ''}${skipped ? `, ${skipped} tekrar atlandı` : ''}`);
      go('#/');
    }
  },
  'edit-card': el => editCard(el.dataset.cid, el.dataset.id),

  'flash-start': el => {
    const cid = el.dataset.id;
    let pairs = filterPairs(pairsOf(cid), chipVal('fFilter'));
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
    const last = s.history && s.history.pop();
    const arr = last ? s.known : s.unknown;
    arr.pop();
    drawFlash();
  },
  'flash-end': () => { session.list = session.list.slice(0, session.idx); drawFlash(); },
  'flash-again-unknown': () => startFlash(session.cid, shuffle(session.unknown)),
  'flash-restart': () => { const cid = session.cid; session = null; renderFlash(cid); },

  'quiz-start': el => {
    const cid = el.dataset.id;
    let pairs = filterPairs(pairsOf(cid), chipVal('qFilter'));
    pairs = chipVal('qFilter') === 'hard' ? pairs : shuffle(pairs);
    const n = +chipVal('qCount');
    if (n) pairs = pairs.slice(0, n);
    startQuiz(cid, shuffle(pairs), chipVal('qMode'));
  },
  'quiz-pick': el => {
    const it = session.items[session.idx];
    const o = it.options[+el.dataset.i];
    quizAnswer(o, o === it.k.a);
  },
  'quiz-check': () => quizCheck(),
  'quiz-giveup': () => quizAnswer('', false),
  'quiz-override': () => {
    const it = session.items[session.idx];
    if (it.correct) return;
    it.correct = true;
    // yanlış işaretini geri al, doğru olarak say
    it.k.wrong = Math.max(0, (it.k.wrong || 0) - 1);
    it.k.seen = Math.max(0, (it.k.seen || 0) - 1);
    mark(it.k, true);
    save();
    drawQuiz();
  },
  'quiz-next': () => { session.idx++; drawQuiz(); },
  'quiz-finish': () => { session.idx = session.items.length; drawQuiz(); },
  'quiz-retry-wrong': () => {
    const wrong = session.items.filter(x => x.answered && !x.correct).map(({ c, k }) => ({ c, k }));
    startQuiz(session.cid, shuffle(wrong), session.mode);
  },
  'quiz-new': () => { const cid = session.cid; session = null; renderQuiz(cid); },

  backup: () => {
    const data = JSON.stringify({ app: 'SoruTekrar', version: 1, exported: new Date().toISOString(), courses: db.courses });
    saveFile(`soru-tekrar-yedek-${stamp()}.json`, data, 'application/json');
  },
  restore: () => restoreBackup(),
  wipe: async () => {
    if (!await confirmBox('Tüm dersler, sorular ve ilerleme kalıcı olarak silinecek. Önce yedek almanı öneririz.', 'Hepsini sil', true)) return;
    if (!await confirmBox('Son kez soruyorum: tüm veriler silinsin mi?', 'Evet, sil', true)) return;
    db = { version: 1, courses: [] }; save(); session = null; toast('Tüm veriler silindi'); go('#/');
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || !$app.contains(el) && !document.getElementById('modal-root').contains(el)) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el, e);
});
// Klavye kısayolları (tablet klavyesi için)
document.addEventListener('keydown', e => {
  if (!session || document.getElementById('modal-root').innerHTML) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (session.type === 'flash' && session.idx < session.list.length) {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); const el = document.getElementById('flash'); if (el) actions.flip(el); }
    else if (e.key === 'ArrowRight') flashMark(true);
    else if (e.key === 'ArrowLeft') flashMark(false);
  } else if (session.type === 'quiz' && session.idx < session.items.length) {
    const it = session.items[session.idx];
    if (it.answered && e.key === 'Enter') actions['quiz-next']();
    else if (!it.answered && it.type === 'mc' && /^[1-4a-dA-D]$/.test(e.key)) {
      const i = /\d/.test(e.key) ? +e.key - 1 : 'abcd'.indexOf(e.key.toLowerCase());
      if (it.options[i] !== undefined) quizAnswer(it.options[i], it.options[i] === it.k.a);
    }
  }
});
window.addEventListener('hashchange', render);
// Android geri tuşu: açık pencereyi kapat veya bir üst sayfaya dön. false → uygulamadan çık.
window.appBack = () => {
  const mr = document.getElementById('modal-root');
  if (mr.innerHTML) { mr.innerHTML = ''; return true; }
  const b = document.querySelector('#app [data-act=back]');
  if (b) { location.replace(b.dataset.to); return true; }
  return false;
};
render();

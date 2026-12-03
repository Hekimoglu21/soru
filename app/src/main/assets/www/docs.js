'use strict';
/* Özet içe aktarma: .docx, .doc, .txt/.md, .json → okunabilir bloklar.
   İnternet ve dış kütüphane gerektirmez.

   Blok yapısı (depolamada yer kaplamasın diye kısa alan adları):
     { t:'h',  l:1..3, r:runs }          başlık
     { t:'p',  r:runs }                  paragraf
     { t:'li', o:0|1, n:sayı, d:derinlik, r:runs }  liste maddesi (o=1 numaralı)
     { t:'tb', rows:[[runs,...],...] }   tablo
     { t:'hr' }                          ayırıcı çizgi
   runs: [[metin, biçim], ...]  biçim bit maskesi: 1=kalın 2=italik 4=altı çizili */

const Docs = (() => {
  /* ---------------- ZIP + DEFLATE (docx için) ---------------- */
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CLORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function huff(lengths) {
    const counts = new Uint16Array(16), offs = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
    for (const l of lengths) counts[l]++;
    counts[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
    lengths.forEach((l, s) => { if (l) symbols[offs[l]++] = s; });
    return { counts, symbols };
  }
  function inflateRaw(src) {
    let pos = 0, bitbuf = 0, bitcnt = 0;
    let out = new Uint8Array(Math.max(1024, src.length * 4)), op = 0;
    const need = n => {
      if (op + n <= out.length) return;
      const o = new Uint8Array(Math.max(out.length * 2, op + n));
      o.set(out.subarray(0, op)); out = o;
    };
    const bits = n => {
      while (bitcnt < n) {
        if (pos >= src.length) throw new Error('zip verisi eksik');
        bitbuf |= src[pos++] << bitcnt; bitcnt += 8;
      }
      const v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n; bitcnt -= n;
      return v;
    };
    const decode = h => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= bits(1);
        const count = h.counts[len];
        if (code - first < count) return h.symbols[index + code - first];
        index += count; first += count;
        first <<= 1; code <<= 1;
      }
      throw new Error('bozuk sıkıştırma');
    };
    let fixedL = null, fixedD = null;
    let last;
    do {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitbuf = 0; bitcnt = 0;
        const len = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        need(len);
        out.set(src.subarray(pos, pos + len), op);
        op += len; pos += len;
        continue;
      }
      let L, D;
      if (type === 1) {
        if (!fixedL) {
          const l = new Array(288);
          for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
          fixedL = huff(l); fixedD = huff(new Array(30).fill(5));
        }
        L = fixedL; D = fixedD;
      } else if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        const cl = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) cl[CLORD[i]] = bits(3);
        const ch = huff(cl);
        const lens = [];
        while (lens.length < hlit + hdist) {
          const sym = decode(ch);
          if (sym < 16) lens.push(sym);
          else if (sym === 16) { const p = lens[lens.length - 1]; for (let r = 3 + bits(2); r > 0; r--) lens.push(p); }
          else if (sym === 17) { for (let r = 3 + bits(3); r > 0; r--) lens.push(0); }
          else { for (let r = 11 + bits(7); r > 0; r--) lens.push(0); }
        }
        L = huff(lens.slice(0, hlit)); D = huff(lens.slice(hlit));
      } else throw new Error('bozuk sıkıştırma');
      for (;;) {
        const sym = decode(L);
        if (sym < 256) { need(1); out[op++] = sym; }
        else if (sym === 256) break;
        else {
          const li = sym - 257;
          const len = LBASE[li] + bits(LEXT[li]);
          const di = decode(D);
          const dist = DBASE[di] + bits(DEXT[di]);
          need(len);
          for (let i = 0; i < len; i++, op++) out[op] = out[op - dist];
        }
      }
    } while (!last);
    return out.subarray(0, op);
  }
  function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Geçerli bir docx (zip) dosyası değil');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      files[name] = () => {
        const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
        const data = u8.subarray(start, start + csize);
        if (method === 0) return data;
        if (method === 8) return inflateRaw(data);
        throw new Error('Desteklenmeyen sıkıştırma');
      };
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  /* ---------------- DOCX ---------------- */
  const xml = bytes => new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml');
  const kids = (el, name) => el ? Array.from(el.children).filter(c => c.nodeName === name) : [];
  const kid = (el, name) => kids(el, name)[0] || null;
  const wval = el => el ? el.getAttribute('w:val') : null;
  const isOn = el => !!el && !['0', 'false', 'none'].includes(String(wval(el)));

  function docxStyles(files) {
    const map = {};
    if (!files['word/styles.xml']) return map;
    for (const st of Array.from(xml(files['word/styles.xml']()).getElementsByTagName('w:style'))) {
      const id = st.getAttribute('w:styleId');
      const name = (wval(kid(st, 'w:name')) || '').toLowerCase();
      const ol = wval(kid(kid(st, 'w:pPr'), 'w:outlineLvl'));
      const rpr = kid(st, 'w:rPr');
      let lvl = 0;
      let m = name.match(/^(?:heading|başlık|baslik)\s*(\d)/);
      if (m) lvl = +m[1];
      else if (name === 'title' || name === 'konu başlığı' || name === 'başlık') lvl = 1;
      else if (name === 'subtitle') lvl = 2;
      else if (ol !== null && +ol < 9) lvl = +ol + 1;
      const snum = kid(kid(st, 'w:pPr'), 'w:numPr');
      map[id] = { lvl, b: isOn(kid(rpr, 'w:b')), i: isOn(kid(rpr, 'w:i')), list: /list|liste/.test(name), num: /number|numara/.test(name), numId: wval(kid(snum, 'w:numId')) };
    }
    return map;
  }
  function docxNumbering(files) {
    const fmt = {}; // numId → ilvl → 'bullet' | 'decimal'...
    if (!files['word/numbering.xml']) return fmt;
    const doc = xml(files['word/numbering.xml']());
    const abs = {};
    for (const a of Array.from(doc.getElementsByTagName('w:abstractNum'))) {
      const lv = {};
      for (const l of kids(a, 'w:lvl')) lv[l.getAttribute('w:ilvl')] = wval(kid(l, 'w:numFmt')) || 'bullet';
      abs[a.getAttribute('w:abstractNumId')] = lv;
    }
    for (const n of Array.from(doc.getElementsByTagName('w:num'))) fmt[n.getAttribute('w:numId')] = abs[wval(kid(n, 'w:abstractNumId'))] || {};
    return fmt;
  }
  function runsOf(p, base) {
    const runs = [];
    const walk = el => {
      for (const c of Array.from(el.children)) {
        const nm = c.nodeName;
        if (nm === 'w:r') {
          const rpr = kid(c, 'w:rPr');
          let f = 0;
          const b = kid(rpr, 'w:b'), i = kid(rpr, 'w:i'), u = kid(rpr, 'w:u');
          if (b ? isOn(b) : base.b) f |= 1;
          if (i ? isOn(i) : base.i) f |= 2;
          if (u && isOn(u)) f |= 4;
          let txt = '';
          for (const t of Array.from(c.children)) {
            if (t.nodeName === 'w:t') txt += t.textContent;
            else if (t.nodeName === 'w:tab') txt += '\t';
            else if (t.nodeName === 'w:br' || t.nodeName === 'w:cr') txt += '\n';
            else if (t.nodeName === 'w:noBreakHyphen') txt += '-';
          }
          if (txt) runs.push([txt, f]);
        } else if (['w:hyperlink', 'w:smartTag', 'w:ins', 'w:sdt', 'w:sdtContent', 'w:fldSimple', 'w:customXml'].includes(nm)) walk(c);
      }
    };
    walk(p);
    return mergeRuns(runs);
  }
  function mergeRuns(runs) {
    const out = [];
    for (const [t, f] of runs) {
      if (!t) continue;
      const last = out[out.length - 1];
      if (last && (last[1] === f || !t.trim())) last[0] += t;
      else out.push([t, f]);
    }
    // baştaki/sondaki boşlukları temizle
    if (out.length) { out[0][0] = out[0][0].replace(/^\s+/, ''); const l = out[out.length - 1]; l[0] = l[0].replace(/\s+$/, ''); }
    return out.filter(r => r[0]);
  }
  const runsText = runs => runs.map(r => r[0]).join('');

  function fromDocx(buf) {
    const files = unzip(buf);
    if (!files['word/document.xml']) throw new Error('Word belgesi bulunamadı');
    const styles = docxStyles(files), numbering = docxNumbering(files);
    const body = xml(files['word/document.xml']()).getElementsByTagName('w:body')[0];
    const blocks = [];
    const counters = {};
    const para = p => {
      const ppr = kid(p, 'w:pPr');
      const sid = wval(kid(ppr, 'w:pStyle'));
      const st = styles[sid] || { lvl: 0 };
      const runs = runsOf(p, st);
      const text = runsText(runs).trim();
      if (!text) return;
      let lvl = st.lvl;
      const ol = wval(kid(ppr, 'w:outlineLvl'));
      if (ol !== null && +ol < 9) lvl = +ol + 1;
      const numPr = kid(ppr, 'w:numPr');
      if (lvl) { blocks.push({ t: 'h', l: Math.min(lvl, 3), r: runs.map(r => [r[0], 0]) }); return; }
      if (numPr || st.list || st.numId) {
        const numId = wval(kid(numPr, 'w:numId')) || st.numId || (st.list ? 'style:' + sid : '0');
        const il = +(wval(kid(numPr, 'w:ilvl')) || 0);
        if (numId !== '0') {
          const f = (numbering[numId] || {})[il] || (st.num ? 'decimal' : 'bullet');
          const ordered = !['bullet', 'none'].includes(f);
          const lf = { upperLetter: 'A', lowerLetter: 'a', upperRoman: 'I', lowerRoman: 'i' }[f];
          const key = numId + ':' + il;
          // alt seviyeleri sıfırla
          Object.keys(counters).forEach(k => { const [n, l] = k.split(':'); if (n === numId && +l > il) delete counters[k]; });
          counters[key] = (counters[key] || 0) + 1;
          blocks.push(lf ? { t: 'li', o: 1, n: counters[key], d: il, f: lf, r: runs } : { t: 'li', o: ordered ? 1 : 0, n: counters[key], d: il, r: runs });
          return;
        }
      }
      // tamamı kalın, kısa ve noktasız paragraf → alt başlık
      if (text.length <= 90 && runs.every(r => r[1] & 1 || !r[0].trim()) && !/[.,;]$/.test(text)) {
        blocks.push({ t: 'h', l: 3, r: [[text, 0]] }); return;
      }
      blocks.push({ t: 'p', r: runs });
    };
    const table = tbl => {
      const rows = [];
      for (const tr of kids(tbl, 'w:tr')) {
        const row = [];
        for (const tc of kids(tr, 'w:tc')) {
          const parts = [];
          for (const p of kids(tc, 'w:p')) { const r = runsOf(p, {}); if (r.length) { if (parts.length) parts.push(['\n', 0]); parts.push(...r); } }
          row.push(parts);
        }
        if (row.some(c => c.length)) rows.push(row);
      }
      if (rows.length) blocks.push({ t: 'tb', rows });
    };
    const walk = el => {
      for (const c of Array.from(el.children)) {
        if (c.nodeName === 'w:p') para(c);
        else if (c.nodeName === 'w:tbl') table(c);
        else if (c.nodeName === 'w:sdt' || c.nodeName === 'w:sdtContent' || c.nodeName === 'w:customXml') walk(c);
      }
    };
    walk(body);
    return blocks;
  }

  /* ---------------- DOC (Word 97-2003) ---------------- */
  function cfbStreams(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    if (dv.getUint32(0, true) !== 0xE011CFD0 || dv.getUint32(4, true) !== 0xE11AB1A1) return null;
    const ss = 1 << dv.getUint16(0x1E, true), mss = 1 << dv.getUint16(0x20, true);
    const cutoff = dv.getUint32(0x38, true);
    const secOff = s => (s + 1) * ss;
    const fatSecs = [];
    for (let i = 0; i < 109; i++) { const s = dv.getUint32(0x4C + i * 4, true); if (s < 0xFFFFFFFA) fatSecs.push(s); }
    let dif = dv.getUint32(0x44, true), guard = 0;
    while (dif < 0xFFFFFFFA && guard++ < 10000) {
      const o = secOff(dif);
      for (let i = 0; i < ss / 4 - 1; i++) { const s = dv.getUint32(o + i * 4, true); if (s < 0xFFFFFFFA) fatSecs.push(s); }
      dif = dv.getUint32(o + ss - 4, true);
    }
    const fat = [];
    for (const s of fatSecs) { const o = secOff(s); for (let i = 0; i < ss / 4; i++) fat.push(dv.getUint32(o + i * 4, true)); }
    const chain = (start, table) => {
      const out = []; let s = start, g = 0;
      while (s < 0xFFFFFFFA && g++ < 1e6) { out.push(s); s = table[s]; }
      return out;
    };
    const readChain = (start, size) => {
      const secs = chain(start, fat), res = new Uint8Array(secs.length * ss);
      secs.forEach((s, i) => res.set(u8.subarray(secOff(s), secOff(s) + ss), i * ss));
      return size == null ? res : res.subarray(0, size);
    };
    const dirBytes = readChain(dv.getUint32(0x30, true));
    const ddv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
    const entries = [];
    for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
      const nl = ddv.getUint16(o + 64, true);
      if (!nl) continue;
      let name = '';
      for (let i = 0; i < nl / 2 - 1; i++) name += String.fromCharCode(ddv.getUint16(o + i * 2, true));
      entries.push({ name, type: dirBytes[o + 66], start: ddv.getUint32(o + 116, true), size: ddv.getUint32(o + 120, true) });
    }
    const root = entries.find(e => e.type === 5);
    let mini = null, minifat = null;
    const get = name => {
      const e = entries.find(x => x.name === name && x.type === 2);
      if (!e) return null;
      if (e.size >= cutoff) return readChain(e.start, e.size);
      if (!mini) {
        mini = readChain(root.start, root.size);
        const mf = readChain(dv.getUint32(0x3C, true));
        const mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
        minifat = []; for (let i = 0; i < mf.length / 4; i++) minifat.push(mdv.getUint32(i * 4, true));
      }
      const secs = chain(e.start, minifat), res = new Uint8Array(secs.length * mss);
      secs.forEach((s, i) => res.set(mini.subarray(s * mss, s * mss + mss), i * mss));
      return res.subarray(0, e.size);
    };
    return { get };
  }
  function fromDoc(buf) {
    const head = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
    if (head[0] === 0x50 && head[1] === 0x4B) return fromDocx(buf); // aslında docx
    const asText = new TextDecoder('utf-8').decode(new Uint8Array(buf, 0, Math.min(200, buf.byteLength))).trimStart();
    if (asText.startsWith('{\\rtf')) return fromText(rtfToText(decodeText(buf)));
    if (/^<(!doctype|html|\?xml)/i.test(asText)) return fromHtml(decodeText(buf));
    const cfb = cfbStreams(buf);
    if (!cfb) throw new Error('Bu .doc dosyası okunamadı');
    const wd = cfb.get('WordDocument');
    if (!wd) throw new Error('Word belgesi bulunamadı');
    const w = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
    if (w.getUint16(0, true) !== 0xA5EC) throw new Error('Desteklenmeyen Word sürümü (Word 97 öncesi)');
    const flags = w.getUint16(0x0A, true);
    if (flags & 0x0100) throw new Error('Belge şifreli; şifresini kaldırıp tekrar deneyin');
    const table = cfb.get(flags & 0x0200 ? '1Table' : '0Table');
    if (!table) throw new Error('Belge tablosu bulunamadı');
    const ccpText = w.getUint32(0x4C, true);
    const fcClx = w.getUint32(0x1A2, true), lcbClx = w.getUint32(0x1A6, true);
    const t = new DataView(table.buffer, table.byteOffset, table.byteLength);
    let p = fcClx;
    const end = fcClx + lcbClx;
    while (p < end && table[p] === 0x01) p += 3 + t.getUint16(p + 1, true);
    if (table[p] !== 0x02) throw new Error('Belge yapısı okunamadı');
    const lcb = t.getUint32(p + 1, true);
    const plc = p + 5, n = (lcb - 4) / 12;
    const cp1252 = new TextDecoder('windows-1252');
    let text = '';
    for (let i = 0; i < n && text.length < ccpText; i++) {
      const cpStart = t.getUint32(plc + i * 4, true), cpEnd = t.getUint32(plc + (i + 1) * 4, true);
      const pcd = plc + (n + 1) * 4 + i * 8;
      let fc = t.getUint32(pcd + 2, true);
      const compressed = (fc & 0x40000000) !== 0;
      const len = Math.min(cpEnd - cpStart, ccpText - text.length);
      if (compressed) { fc = (fc & ~0x40000000) / 2; text += cp1252.decode(wd.subarray(fc, fc + len)); }
      else { const b = wd.subarray(fc, fc + len * 2); text += new TextDecoder('utf-16le').decode(b); }
    }
    // Word özel karakterlerini temizle; alan kodlarını (0x13..0x14) at, sonucu (0x14..0x15) koru
    let out = '', depth = 0, skip = [];
    for (const ch of text) {
      const c = ch.charCodeAt(0);
      if (c === 0x13) { skip.push(true); continue; }
      if (c === 0x14) { if (skip.length) skip[skip.length - 1] = false; continue; }
      if (c === 0x15) { skip.pop(); continue; }
      if (skip.some(Boolean)) continue;
      if (c === 0x0D || c === 0x0B || c === 0x0C) out += '\n';
      else if (c === 0x07) out += '\u0007';
      else if (c === 0x1E) out += '-';
      else if (c === 0x09) out += '\t';
      else if (c < 0x20 || c === 0x1F) continue;
      else out += ch;
    }
    void depth;
    // Tablo satırları: hücre sonu 0x07, satır sonu 0x07 0x07
    const blocks = [];
    let pend = [];
    const flushText = () => { if (pend.length) { blocks.push(...fromText(pend.join("\n"), true)); pend = []; } };
    let tbl = null;
    for (const line of out.split('\n')) {
      if (line.includes('\u0007')) {
        flushText();
        if (!tbl) { tbl = { t: "tb", rows: [] }; blocks.push(tbl); }
        const rows = line.split('\u0007\u0007');
        // son satır sonundan sonra gelen metin tabloya ait değil
        const tail = rows.length > 1 && !rows[rows.length - 1].includes('\u0007') ? rows.pop() : '';
        for (const row of rows) {
          const cells = row.split('\u0007').map(c => c.trim());
          if (cells.some(Boolean)) tbl.rows.push(cells.map(c => c ? [[c, 0]] : []));
        }
        if (tail.trim()) { tbl = null; pend.push(tail); }
      } else { tbl = null; pend.push(line); }
    }
    flushText();
    return blocks;
  }
  function rtfToText(s) {
    return s.replace(/\\par[d]?\b/g, '\n').replace(/\\'([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\u(-?\d+)\??/g, (m, d) => String.fromCharCode((+d + 65536) % 65536))
      .replace(/\{\\\*[^{}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
  }
  function fromHtml(html) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    const blocks = [];
    const inl = el => {
      const runs = [];
      const w = (n, f) => {
        if (n.nodeType === 3) { runs.push([n.textContent.replace(/\s+/g, ' '), f]); return; }
        if (n.nodeType !== 1) return;
        const tg = n.tagName;
        if (tg === 'BR') { runs.push(['\n', f]); return; }
        let g = f;
        if (tg === 'B' || tg === 'STRONG') g |= 1;
        if (tg === 'I' || tg === 'EM') g |= 2;
        if (tg === 'U') g |= 4;
        n.childNodes.forEach(c => w(c, g));
      };
      el.childNodes.forEach(c => w(c, 0));
      return mergeRuns(runs);
    };
    const walk = el => {
      for (const n of Array.from(el.children)) {
        const tg = n.tagName;
        if (/^H[1-6]$/.test(tg)) { const r = inl(n); if (r.length) blocks.push({ t: 'h', l: Math.min(3, +tg[1]), r }); }
        else if (tg === 'P') { const r = inl(n); if (r.length) blocks.push({ t: 'p', r }); }
        else if (tg === 'UL' || tg === 'OL') { let i = 0; for (const li of Array.from(n.children)) { const r = inl(li); if (r.length) blocks.push({ t: 'li', o: tg === 'OL' ? 1 : 0, n: ++i, d: 0, r }); } }
        else if (tg === 'TABLE') { const rows = Array.from(n.querySelectorAll('tr')).map(tr => Array.from(tr.children).map(inl)); if (rows.length) blocks.push({ t: 'tb', rows }); }
        else if (tg === 'HR') blocks.push({ t: 'hr' });
        else if (n.children.length) walk(n);
        else { const r = inl(n); if (r.length) blocks.push({ t: 'p', r }); }
      }
    };
    walk(d.body);
    return blocks;
  }

  /* ---------------- Düz metin (.txt / .md) ---------------- */
  const isUpper = s => /\p{L}/u.test(s) && s === s.toLocaleUpperCase('tr') && s !== s.toLocaleLowerCase('tr');
  // **kalın**, __kalın__, *italik* işaretlerini ve "Terim: açıklama" kalıbını biçime çevir
  function inline(text, termBold = true) {
    const runs = [];
    const re = /(\*\*|__)(.+?)\1|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) runs.push([text.slice(last, m.index), 0]);
      if (m[2] !== undefined) runs.push([m[2], 1]); else runs.push([m[3], 2]);
      last = m.index + m[0].length;
    }
    if (last < text.length) runs.push([text.slice(last), 0]);
    if (termBold && runs.length && runs[0][1] === 0) {
      const tm = runs[0][0].match(/^([^:.!?]{2,45}?):\s+(?=\S)/);
      if (tm && tm[1].trim().split(/\s+/).length <= 6 && !/^https?$/i.test(tm[1])) {
        const rest = runs[0][0].slice(tm[0].length);
        runs.splice(0, 1, [tm[1] + ': ', 1], [rest, 0]);
      }
    }
    return mergeRuns(runs);
  }
  function fromText(text, docMode) {
    const lines = String(text).replace(/\r\n?/g, '\n').replace(/ /g, ' ').replace(/\t/g, '    ').split('\n');
    const blocks = [];
    let para = null;
    // Word'den gelen veya hiç boş satır içermeyen metin: her satır bir paragraftır
    const dense = docMode || (lines.length > 6 && !lines.some((l, i) => i && i < lines.length - 1 && !l.trim()));
    const flush = () => { if (para) { blocks.push({ t: 'p', r: inline(para) }); para = null; } };
    const counters = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = raw.trim();
      const prev = (lines[i - 1] || '').trim(), next = (lines[i + 1] || '').trim();
      if (!line) { flush(); continue; }
      let m;
      if (/^([-=_*]\s*){3,}$/.test(line)) { flush(); blocks.push({ t: 'hr' }); continue; }
      if ((m = line.match(/^(#{1,6})\s+(.+)$/))) { flush(); blocks.push({ t: 'h', l: Math.min(3, m[1].length), r: [[m[2].replace(/[*_#]+$/g, '').trim(), 0]] }); continue; }
      const indent = (raw.match(/^\s*/)[0].length / 2) | 0;
      if ((m = line.match(/^[-*•●▪◦○■□➢➤►✓✔–]\s+(.+)$/))) { flush(); blocks.push({ t: 'li', o: 0, n: 0, d: Math.min(indent, 3), r: inline(m[1]) }); continue; }
      // "1.2 Veri Kavramı" gibi çok seviyeli numara → başlık
      if ((m = line.match(/^(\d+(?:\.\d+)+)\.?\s+(.{2,90})$/)) && !/[.;,]$/.test(line)) { flush(); blocks.push({ t: 'h', l: m[1].split('.').length >= 3 ? 3 : 2, r: [[line, 0]] }); continue; }
      const numRe = /^\d{1,3}[.)]\s+\S/;
      if (/^\d{1,2}[.)]\s+\p{Lu}/u.test(line) && line.length <= 70 && !/[.,;:!?]$/.test(line) && !numRe.test(next) && !numRe.test(prev) && (next || docMode)) {
        flush(); blocks.push({ t: 'h', l: 2, r: [[line, 0]] }); continue;
      }
      if ((m = line.match(/^(\d{1,3}|[a-zA-Z])[.)]\s+(.+)$/)) && !(isUpper(line) && line.length <= 80)) {
        flush();
        const d = Math.min(indent, 3);
        const isNum = /\d/.test(m[1]);
        const n = isNum ? +m[1] : m[1].toLowerCase().charCodeAt(0) - 96;
        counters[d] = n;
        blocks.push(isNum ? { t: 'li', o: 1, n, d, r: inline(m[2]) } : { t: 'li', o: 1, n, d, f: m[1] === m[1].toUpperCase() ? 'A' : 'a', r: inline(m[2]) });
        continue;
      }
      const short = line.length <= 80 && !/[.,;!?]$/.test(line);
      if (short && isUpper(line) && line.replace(/[^\p{L}]/gu, '').length >= 3) { flush(); blocks.push({ t: 'h', l: 2, r: [[line.replace(/:$/, ''), 0]] }); continue; }
      if (short && line.length <= 65 && !prev && next && /^[\p{Lu}\d]/u.test(line) && !/:\s+\S/.test(line) && (next.length > line.length || /^[-*•\d]/.test(next))) {
        flush(); blocks.push({ t: 'h', l: 3, r: [[line.replace(/:$/, ''), 0]] }); continue;
      }
      if (dense) {
        const isShort = l => l && l.length <= 120 && !/[.;!?:,]$/.test(l) && /^[\p{Lu}\d"“(]/u.test(l);
        const endsSentence = l => !l || /[.!?:]$/.test(l);
        if (isShort(line)) {
          const lastB = blocks[blocks.length - 1];
          if (para === null && lastB && ((lastB.t === 'li' && lastB.auto) || (lastB.t === 'h' && lastB.list))) { blocks.push({ t: 'li', o: 0, n: 0, d: 0, auto: 1, r: inline(line) }); continue; }
          if (line.length <= 70 && endsSentence(prev) && next) {
            flush(); blocks.push({ t: 'h', l: 3, r: [[line, 0]] });
            // ardından gelen kısa satırlar madde listesi olur
            if (isShort(next) && isShort((lines[i + 2] || '').trim())) blocks[blocks.length - 1].list = 1;
            continue;
          }
        }
        flush(); para = line; continue;
      }
      // satır kaydırması ile bölünmüş paragrafları birleştir
      if (para && !/[.!?:;]$/.test(para) && /^[\p{Ll}(,]/u.test(line)) para += ' ' + line;
      else { flush(); para = line; }
    }
    flush();
    blocks.forEach(b => { delete b.auto; delete b.list; });
    return blocks;
  }

  /* ---------------- JSON ---------------- */
  const TITLE_KEYS = ['baslik', 'başlık', 'title', 'ad', 'adi', 'adı', 'name', 'konu', 'bolum', 'bölüm', 'unite', 'ünite', 'heading', 'baslik_adi'];
  const BODY_KEYS = ['icerik', 'içerik', 'content', 'metin', 'text', 'ozet', 'özet', 'aciklama', 'açıklama', 'body', 'paragraf', 'paragraflar', 'detay', 'detaylar', 'maddeler', 'items', 'bolumler', 'bölümler', 'sections', 'konular', 'alt_basliklar', 'altbasliklar', 'children', 'notlar'];
  function fromJson(text) {
    const data = JSON.parse(text);
    if (data && Array.isArray(data.blocks)) return data.blocks; // uygulamanın kendi biçimi
    const blocks = [];
    const label = k => k.replace(/[_-]+/g, ' ').replace(/^\p{Ll}/u, c => c.toLocaleUpperCase('tr'));
    const walk = (v, lvl) => {
      if (v == null) return;
      if (typeof v === 'string') { blocks.push(...fromText(v)); return; }
      if (typeof v === 'number' || typeof v === 'boolean') { blocks.push({ t: 'p', r: [[String(v), 0]] }); return; }
      if (Array.isArray(v)) {
        if (v.every(x => typeof x === 'string' && x.length < 400 && !x.includes('\n'))) { v.forEach((x, i) => blocks.push({ t: 'li', o: 0, n: i + 1, d: 0, r: inline(x) })); return; }
        v.forEach(x => walk(x, lvl));
        return;
      }
      const keys = Object.keys(v);
      const tk = keys.find(k => TITLE_KEYS.includes(k.toLocaleLowerCase('tr')) && typeof v[k] === 'string');
      if (tk) blocks.push({ t: 'h', l: Math.min(lvl, 3), r: [[v[tk], 0]] });
      for (const k of keys) {
        if (k === tk) continue;
        const val = v[k];
        if (BODY_KEYS.includes(k.toLocaleLowerCase('tr'))) { walk(val, tk ? lvl + 1 : lvl); continue; }
        if (typeof val === 'string' && val.length <= 200 && !val.includes('\n')) { blocks.push({ t: 'p', r: [[label(k) + ': ', 1], [val, 0]] }); continue; }
        blocks.push({ t: 'h', l: Math.min(tk ? lvl + 1 : lvl, 3), r: [[label(k), 0]] });
        walk(val, (tk ? lvl + 1 : lvl) + 1);
      }
    };
    walk(data, 1);
    return blocks;
  }

  /* ---------------- Ortak ---------------- */
  function decodeText(buf) {
    const u8 = new Uint8Array(buf);
    if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8.subarray(2));
    if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8.subarray(2));
    let t = new TextDecoder('utf-8').decode(u8);
    if (t.includes('�')) { try { t = new TextDecoder('windows-1254').decode(u8); } catch (e) { /* yoksay */ } }
    return t.replace(/^﻿/, '');
  }
  function parseFile(name, buf) {
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
    let blocks;
    if (ext === 'docx' || ext === 'docm' || ext === 'dotx') blocks = fromDocx(buf);
    else if (ext === 'doc' || ext === 'dot' || ext === 'rtf') blocks = fromDoc(buf);
    else if (ext === 'json') blocks = fromJson(decodeText(buf));
    else if (ext === 'html' || ext === 'htm') blocks = fromHtml(decodeText(buf));
    else {
      const u8 = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
      if (u8[0] === 0x50 && u8[1] === 0x4B) blocks = fromDocx(buf);
      else if (u8[0] === 0xD0 && u8[1] === 0xCF) blocks = fromDoc(buf);
      else blocks = fromText(decodeText(buf));
    }
    blocks = blocks.filter(b => b.t === 'hr' || b.t === 'tb' || (b.r && runsText(b.r).trim()));
    if (!blocks.length) throw new Error('Belgede okunabilir metin bulunamadı');
    return blocks;
  }
  const roman = n => { let r = ''; for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { r += s; n -= v; } return r; };
  // Numaralı liste işareti: 1.  A)  a)  I.
  function listMark(b) {
    const n = b.n || 1;
    if (b.f === 'A') return String.fromCharCode(64 + ((n - 1) % 26) + 1) + ')';
    if (b.f === 'a') return String.fromCharCode(96 + ((n - 1) % 26) + 1) + ')';
    if (b.f === 'I') return roman(n).toUpperCase() + '.';
    if (b.f === 'i') return roman(n) + '.';
    return n + '.';
  }
  const blocksText = blocks => blocks.map(b => b.t === 'tb' ? b.rows.map(r => r.map(runsText).join(' | ')).join('\n')
    : b.t === 'li' ? (b.o ? listMark(b) + ' ' : '- ') + runsText(b.r) : b.r ? runsText(b.r) : '').join('\n');

  return { listMark, parseFile, fromText, fromJson, fromDocx, fromDoc, decodeText, runsText, blocksText, inflateRaw, unzip };
})();

// Fetches official cross-border securities statistics that browsers cannot read directly (no CORS)
// and writes them to data/macro.json, served from GitHub Pages next to index.html.
//   - Japan MOF weekly "International Transactions in Securities" (100 million yen)
//   - US Treasury TIC SLT Table 1: foreign net purchases of US long-term securities by country (USD millions)
// Run: node scripts/fetch-data.js   (Node 18+; no dependencies)
const fs = require('fs');
const path = require('path');

const MOF_URL = 'https://www.mof.go.jp/policy/international_policy/reference/itn_transactions_in_securities/week.csv';
const TIC_URL = 'https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table1.txt';
const OUT = path.join(__dirname, '..', 'data', 'macro.json');

const TIC_COUNTRIES = {
  'Japan': ['jp', '日本'], 'China, Mainland': ['cn', '中国'], 'United Kingdom': ['uk', '英国'],
  'Memo: Euro Area': ['eu', 'ユーロ圏'], 'Cayman Islands': ['ky', 'ケイマン諸島'], 'Canada': ['ca', 'カナダ'],
  'Switzerland': ['ch', 'スイス'], 'Taiwan': ['tw', '台湾'], 'Korea, South': ['kr', '韓国'],
  'Hong Kong': ['hk', '香港'], 'Singapore': ['sg', 'シンガポール'], 'India': ['in', 'インド'],
  'Norway': ['no', 'ノルウェー'], 'Saudi Arabia': ['sa', 'サウジアラビア'], 'Australia': ['au', '豪州'],
  'Brazil': ['br', 'ブラジル'], 'Turkey': ['tr', 'トルコ'], 'Grand Total': ['all', '海外合計']
};

async function get(url, enc) {
  const r = await fetch(url, { headers: { 'User-Agent': 'global-flow-monitor data job' } });
  if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  return new TextDecoder(enc || 'utf-8').decode(buf);
}

function csvRows(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows;
}
const num = s => { const v = parseFloat(String(s).replace(/[,\s]/g, '').replace('−', '-')); return isFinite(v) ? v : null };
const z = n => String(n).padStart(2, '0');

function parseMOF(text) {
  const weeks = [];
  for (const r of csvRows(text)) {
    const p = (r[0] || '').normalize('NFKC').replace(/\s/g, '');
    const m = p.match(/^(\d{4})\.(\d{1,2})\.(\d{1,2})[〜~](?:(\d{4})\.)?(\d{1,2})\.(\d{1,2})$/);
    if (!m) continue;
    const sy = +m[1], ey = m[4] ? +m[4] : sy;
    const v = r.slice(1, 23).map(num);
    if (v.length < 22 || v.some(x => x == null)) continue;
    weeks.push({
      s: `${sy}-${z(m[2])}-${z(m[3])}`, e: `${ey}-${z(m[5])}-${z(m[6])}`,
      // outward (Japanese residents buying foreign securities): [acquisition, disposition, net]
      o: { eq: [v[0], v[1], v[2]], lt: [v[3], v[4], v[5]], st: [v[7], v[8], v[9]] },
      // inward (non-residents buying Japanese securities)
      i: { eq: [v[11], v[12], v[13]], lt: [v[14], v[15], v[16]], st: [v[18], v[19], v[20]] }
    });
  }
  if (weeks.length < 50) throw new Error('MOF: too few weeks parsed (' + weeks.length + ')');
  return weeks.slice(-156);
}

function parseTIC(text) {
  const lines = text.split(/\r?\n/).map(l => l.split('\t'));
  const hdr = lines.find(c => c[0] === 'country' && c.includes('for_lt_treas_net'));
  if (!hdr) throw new Error('TIC: header not found');
  const col = n => hdr.indexOf(n);
  const ix = { t: col('for_lt_treas_net'), a: col('for_lt_agcy_net'), c: col('for_lt_corp_net'), e: col('for_lt_eqty_net'),
    tp: col('for_lt_treas_pos'), ap: col('for_lt_agcy_pos'), cp: col('for_lt_corp_pos'), ep: col('for_lt_eqty_pos') };
  if (Object.values(ix).some(i => i < 0)) throw new Error('TIC: column missing');
  const out = {};
  for (const c of lines) {
    const def = TIC_COUNTRIES[c[0]];
    if (!def || !/^\d{4}-\d{2}$/.test(c[2] || '')) continue;
    const o = out[def[0]] || (out[def[0]] = { name: def[1], months: [] });
    const g = k => num(c[ix[k]]) || 0;
    o.months.push({ m: c[2], t: g('t'), a: g('a'), c: g('c'), e: g('e'), pos: { t: g('tp'), a: g('ap'), c: g('cp'), e: g('ep') } });
  }
  for (const k in out) { out[k].months.sort((x, y) => x.m < y.m ? -1 : 1); out[k].months = out[k].months.slice(-36) }
  if (!out.jp || !out.all) throw new Error('TIC: expected countries missing');
  return out;
}

/* ---------- minimal ZIP reader (xlsx and the Fed Z.1 bundle are ZIP files) ---------- */
const zlib = require('zlib');
async function getBuf(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (global-flow-monitor data job)' } });
  if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}
function zipEntries(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    out[name] = () => { const ln = buf.readUInt16LE(lo + 26), lx = buf.readUInt16LE(lo + 28), d = buf.subarray(lo + 30 + ln + lx, lo + 30 + ln + lx + csize); return method === 0 ? d : zlib.inflateRawSync(d) };
    p += 46 + nl + xl + cl;
  }
  return out;
}
function xlsxRows(buf) {
  const z = zipEntries(buf), xml = n => z[n] ? z[n]().toString('utf8') : '';
  const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const ss = [...xml('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => dec([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(x => x[1]).join('')));
  const rows = {};
  for (const [, r, body] of xml('xl/worksheets/sheet1.xml').matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = rows[+r] = {};
    for (const [, col, attr, inner] of body.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = (inner || '').match(/<v>([^<]*)<\/v>/); if (!v) continue;
      row[col] = /t="s"/.test(attr) ? ss[+v[1]] : v[1];
    }
  }
  return rows;
}

/* ---------- JPX weekly stocks by investor type (Tokyo & Nagoya markets, value) ---------- */
const JPX_BASE = 'https://www.jpx.co.jp';
const JPX_PAGES = ['/markets/statistics-equities/investor-type/index.html', '/markets/statistics-equities/investor-type/00-00-archives-00.html'];
// net ("差引") column of each investor type; header text is checked so a layout change fails loudly
const JPX_COLS = { self: ['F', 'J'], ind: ['N', 'R'], fgn: ['V', 'Z'], sec: ['AD'], inv: ['AH'], corp: ['AL'], oco: ['AP'], ins: ['AT'], bank: ['AX'], trust: ['BB'], ofin: ['BF'] };
const JPX_HDR = { T: '海外投資家', AF: '投資信託', AJ: '事業法人', AZ: '信託銀行', AR: '生保', AV: '都銀' };
function parseJPX(buf) {
  const rows = xlsxRows(buf);
  const hdr = Object.assign({}, rows[4], rows[5], rows[6]);
  for (const [c, t] of Object.entries(JPX_HDR)) if (!String(rows[4][c] || '').includes(t) && !String(rows[6][c] || '').includes(t) && !String(rows[5][c] || '').includes(t)) throw new Error('JPX: header ' + c + ' is not ' + t);
  void hdr;
  const r = Object.keys(rows).map(Number).find(k => String(rows[k].B || '').includes('二市場'));
  if (!r) throw new Error('JPX: total row not found');
  const val = rows[r + 1]; if (!String(val.C || '').includes('金額')) throw new Error('JPX: value row not found');
  const v = {}; for (const [k, cols] of Object.entries(JPX_COLS)) v[k] = Math.round(cols.reduce((s, c) => s + (+val[c] || 0), 0) / 1e4) / 10; // 千円 → 億円
  return v;
}
async function fetchJPX(prevWeeks) {
  const have = new Map((prevWeeks || []).map(w => [w.s + '_' + w.e, w]));
  const links = new Set();
  for (const p of JPX_PAGES) {
    const html = await get(JPX_BASE + p);
    for (const m of html.matchAll(/href="([^"]+stock_1_w_(\d{8})_(\d{8})\.xlsx)"/g)) links.add(m[1]);
  }
  if (!links.size) throw new Error('JPX: no weekly files listed');
  for (const href of links) {
    const m = href.match(/stock_1_w_(\d{4})(\d{2})(\d{2})_(\d{4})(\d{2})(\d{2})/), s = `${m[1]}-${m[2]}-${m[3]}`, e = `${m[4]}-${m[5]}-${m[6]}`;
    if (have.has(s + '_' + e)) continue;
    have.set(s + '_' + e, { s, e, v: parseJPX(await getBuf(JPX_BASE + href)) });
  }
  return [...have.values()].sort((a, b) => a.s < b.s ? -1 : 1).slice(-156);
}

/* ---------- Fed Z.1 corporate equities transactions (quarterly, SAAR) ---------- */
const Z1_URL = 'https://www.federalreserve.gov/releases/z1/current/z1_csv_files.zip';
const Z1_GROUPS = {
  hh: ['FA153064105'], row: ['FA263064105'], mf: ['FA653064100'], etf: ['FA563064100'],
  pen: ['FA573064105', 'FA343064105', 'FA223064145'], ins: ['FA513064105', 'FA543064105'],
  hf: ['FA623064105', 'FA443064100', 'FA663064105', 'FA503064105', 'FA553064103', 'FA453064103', 'FA463064105'],
  bank: ['FA763064103', 'FA753064103', 'FA713064103'], gov: ['FA313064105', 'FA213064103'], nfh: ['FA103064103'],
  nfi: ['FA103164105'], fini: ['FA793164105'], rowi: ['FA263164105']
};
async function fetchZ1() {
  const z = zipEntries(await getBuf(Z1_URL));
  const name = Object.keys(z).find(n => /^csv\/F[\d_]+_t\.csv$/.test(n) && (() => { const h = z[n]().toString('utf8', 0, 4000).split(/\r?\n/)[0]; return h.includes('FA263064105.Q') && h.includes('FA103164105.Q') && h.includes('FA153064105.Q') })());
  if (!name) throw new Error('Z1: corporate equities table not found');
  const lines = z[name]().toString('utf8').trim().split(/\r?\n/).map(l => l.split(','));
  const hdr = lines[0];
  const quarters = [];
  for (const row of lines.slice(1)) {
    const q = row[0].replace(':', ''); if (!/^\d{4}Q\d$/.test(q) || +q.slice(0, 4) < 2018) continue;
    const v = {};
    for (const [g, codes] of Object.entries(Z1_GROUPS)) v[g] = Math.round(codes.reduce((s, c) => { const i = hdr.indexOf(c + '.Q'); const x = i >= 0 ? parseFloat(row[i]) : NaN; return s + (isFinite(x) ? x : 0) }, 0) / 4); // SAAR → quarterly amount
    quarters.push({ q, v });
  }
  if (quarters.length < 8) throw new Error('Z1: too few quarters');
  return { table: name, quarters };
}

(async () => {
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  const res = { updated: new Date().toISOString(), mof: prev.mof || null, tic: prev.tic || null, jpx: prev.jpx || null, z1: prev.z1 || null, errors: [] };
  const err = e => res.errors.push(String(e.message || e));
  try { const w = parseMOF(await get(MOF_URL, 'shift_jis')); res.mof = { unit: '億円', source: MOF_URL, weeks: w } } catch (e) { err(e) }
  try { const t = parseTIC(await get(TIC_URL)); res.tic = { unit: '百万ドル', source: TIC_URL, countries: t } } catch (e) { err(e) }
  try { res.jpx = { unit: '億円', source: JPX_BASE + JPX_PAGES[0], weeks: await fetchJPX(prev.jpx && prev.jpx.weeks) } } catch (e) { err(e) }
  try { const z = await fetchZ1(); res.z1 = { unit: '百万ドル（四半期）', source: Z1_URL, table: z.table, quarters: z.quarters } } catch (e) { err(e) }
  if (!res.mof && !res.tic && !res.jpx && !res.z1) { console.error(res.errors.join('\n')); process.exit(1) }
  // keep the old timestamp when nothing changed, so the daily job does not commit a no-op update
  const body = o => JSON.stringify([o.mof, o.tic, o.jpx, o.z1, o.errors]);
  if (prev.updated && body(prev) === body(res)) res.updated = prev.updated;
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(res));
  console.log('MOF weeks:', res.mof && res.mof.weeks.length, 'last', res.mof && res.mof.weeks.at(-1).e,
    '| TIC countries:', res.tic && Object.keys(res.tic.countries).length, 'last', res.tic && res.tic.countries.jp.months.at(-1).m,
    '| JPX weeks:', res.jpx && res.jpx.weeks.length, 'last', res.jpx && res.jpx.weeks.at(-1).e,
    '| Z1 quarters:', res.z1 && res.z1.quarters.length, 'last', res.z1 && res.z1.quarters.at(-1).q,
    res.errors.length ? '| errors: ' + res.errors.join('; ') : '');
})();

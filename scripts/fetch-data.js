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

(async () => {
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  const res = { updated: new Date().toISOString(), mof: prev.mof || null, tic: prev.tic || null, errors: [] };
  try { const w = parseMOF(await get(MOF_URL, 'shift_jis')); res.mof = { unit: '億円', source: MOF_URL, weeks: w } } catch (e) { res.errors.push(String(e.message || e)) }
  try { const t = parseTIC(await get(TIC_URL)); res.tic = { unit: '百万ドル', source: TIC_URL, countries: t } } catch (e) { res.errors.push(String(e.message || e)) }
  if (!res.mof && !res.tic) { console.error(res.errors.join('\n')); process.exit(1) }
  // keep the old timestamp when nothing changed, so the daily job does not commit a no-op update
  if (prev.updated && JSON.stringify([prev.mof, prev.tic, prev.errors]) === JSON.stringify([res.mof, res.tic, res.errors])) res.updated = prev.updated;
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(res));
  console.log('MOF weeks:', res.mof && res.mof.weeks.length, 'last', res.mof && res.mof.weeks.at(-1).e,
    '| TIC countries:', res.tic && Object.keys(res.tic.countries).length, 'last', res.tic && res.tic.countries.jp.months.at(-1).m,
    res.errors.length ? '| errors: ' + res.errors.join('; ') : '');
})();

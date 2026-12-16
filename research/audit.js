#!/usr/bin/env node
/* 한국 오픈스트리트맵 건물 도형 품질 표본 조사
   사용: node research/audit.js [표본 수(도시별)] [씨앗값]
   결과: research/results/<날짜>/ 아래 cells.csv, issues.csv, summary.md
   자료: © OpenStreetMap 기여자, ODbL 1.0 */
const fs = require('fs');
const path = require('path');
const C = require('../checks.js');

const CITIES = require('./cities.json');
const N = +(process.argv[2] || 30);
const SEED = +(process.argv[3] || 20261216);
const CELL_LAT = 0.005, CELL_LON = 0.006; // 약 550m 사방
const ENDPOINTS = process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const BUDGET_MS = +(process.env.BUDGET_MIN || 100) * 60000; // 이 시간이 지나면 새 칸을 시작하지 않고 마무리
const T0 = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

async function overpass(b) {
  const q = `[out:json][timeout:60];way["building"](${b.join(',')});out geom;`;
  for (let t = 0; t < 3; t++) {
    const url = ENDPOINTS[t % ENDPOINTS.length];
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'map-inspector-research/1.0' }, signal: AbortSignal.timeout(90000) });
      const text = await r.text();
      if (r.ok && text.trimStart().startsWith('{')) return JSON.parse(text);
      console.error(new URL(url).host, 'HTTP', r.status, r.ok ? 'JSON이 아닌 응답' : '', '다른 서버로 다시 시도');
    } catch (e) { console.error(new URL(url).host, '연결 실패', e.message); }
    await sleep(5000 * (t + 1));
  }
  return null; // 이 칸은 건너뜀(실패 칸으로 기록)
}

function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - m) / d, (c + m) / d];
}

(async () => {
  const day = new Date().toISOString().slice(0, 10);
  const out = path.join(__dirname, 'results', day);
  fs.mkdirSync(out, { recursive: true });
  const cellRows = ['city,cell,south,west,north,east,buildings,flagged_buildings,' + Object.keys(C.TYPES).join(',')];
  const issueRows = ['city,cell,type,osm_id,lon,lat'];
  const summary = [];
  function writeAll(final) {
  fs.writeFileSync(path.join(out, 'cells.csv'), cellRows.join('\n') + '\n');
    fs.writeFileSync(path.join(out, 'issues.csv'), issueRows.join('\n') + '\n');
    const md = [`# 건물 도형 품질 표본 조사 (${day})`, '', `도시별 표본 칸 ${N}개(약 550m 사방), 씨앗값 ${SEED}. 자료 © OpenStreetMap 기여자, ODbL 1.0.`, '',
      '| 도시 | 표본 칸 (응답 실패) | 건물 수 | 오류 후보가 있는 건물 | 비율 (95% 신뢰구간) | ' + Object.values(C.TYPES).join(' | ') + ' |',
      '|---|---|---|---|---|' + Object.keys(C.TYPES).map(() => '---').join('|') + '|',
      ...summary.filter(Boolean).map(s => `| ${s.city.name} | ${s.cells} (${s.failed}) | ${s.B} | ${s.F} | ${s.B ? (s.F / s.B * 100).toFixed(2) : '-'}% (${(s.lo * 100).toFixed(2)}–${(s.hi * 100).toFixed(2)}%) | ` + Object.keys(C.TYPES).map(k => s.tot[k] || 0).join(' | ') + ' |'),
      '', '건물이 하나도 없는 칸은 빼고 다시 뽑았어요. 관계(relation)로 그린 건물은 이번 조사에서 빠져 있어요.'];
    fs.writeFileSync(path.join(out, 'summary.md'), md.join('\n') + '\n');
    if (!final) fs.appendFileSync(path.join(out, 'summary.md'), '\n(중간 저장: 아직 조사 중이거나 시간 안에 끝나지 않았어요.)\n');
    return md;
  }
  for (const [ci, city] of CITIES.entries()) {
    const R = rng(SEED + city.key.length * 7919);
    let tries = 0, kept = 0, failed = 0, B = 0, F = 0; const tot = {};
    while (kept < N && tries < N * 4 && Date.now() - T0 < BUDGET_MS) {
      tries++;
      const s = city.bbox[0] + R() * (city.bbox[2] - city.bbox[0] - CELL_LAT);
      const w = city.bbox[1] + R() * (city.bbox[3] - city.bbox[1] - CELL_LON);
      const b = [s, w, s + CELL_LAT, w + CELL_LON].map(v => +v.toFixed(5));
      const js = await overpass(b);
      if (!js) { failed++; await sleep(10000); summary[ci] = { city, cells: kept, tries, failed, B, F, tot, lo: 0, hi: 0 }; continue; }
      const items = C.fromOverpass(js);
      await sleep(+process.env.DELAY_MS||3000);
      if (!items.length) continue;
      kept++;
      const res = C.analyse(items);
      const per = {}; const flagged = new Set();
      for (const i of res.issues) { per[i.t] = (per[i.t] || 0) + 1; flagged.add(i.id); issueRows.push([city.key, kept, i.t, i.id, i.lonlat[0].toFixed(7), i.lonlat[1].toFixed(7)].join(',')); }
      for (const k in per) tot[k] = (tot[k] || 0) + per[k];
      B += res.total; F += flagged.size;
      cellRows.push([city.key, kept, ...b, res.total, flagged.size, ...Object.keys(C.TYPES).map(k => per[k] || 0)].join(','));
      const [plo, phi] = wilson(F, B); summary[ci] = { city, cells: kept, tries, failed, B, F, tot, lo: plo, hi: phi }; writeAll(false);
      console.log(city.name, kept + '/' + N, '건물', res.total, '오류 후보', res.issues.length);
    }
    const [lo, hi] = wilson(F, B);
    summary[ci] = { city, cells: kept, tries, failed, B, F, tot, lo, hi };
  }
  const md = writeAll(CITIES.every((c, i) => summary[i] && summary[i].cells >= N));
  console.log(md.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });

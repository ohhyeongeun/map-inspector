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
const ENDPOINT = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

async function overpass(b) {
  const q = `[out:json][timeout:90];way["building"](${b.join(',')});out geom;`;
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(ENDPOINT, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'map-inspector-research/1.0' } });
      if (r.ok) return await r.json();
      console.error('HTTP', r.status, '다시 시도');
    } catch (e) { console.error('연결 실패', e.message); }
    await sleep(15000 * (t + 1));
  }
  throw new Error('Overpass 응답 없음');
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
  for (const city of CITIES) {
    const R = rng(SEED + city.key.length * 7919);
    let tries = 0, kept = 0, B = 0, F = 0; const tot = {};
    while (kept < N && tries < N * 4) {
      tries++;
      const s = city.bbox[0] + R() * (city.bbox[2] - city.bbox[0] - CELL_LAT);
      const w = city.bbox[1] + R() * (city.bbox[3] - city.bbox[1] - CELL_LON);
      const b = [s, w, s + CELL_LAT, w + CELL_LON].map(v => +v.toFixed(5));
      const js = await overpass(b);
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
      console.log(city.name, kept + '/' + N, '건물', res.total, '오류 후보', res.issues.length);
    }
    const [lo, hi] = wilson(F, B);
    summary.push({ city, cells: kept, tries, B, F, tot, lo, hi });
  }
  fs.writeFileSync(path.join(out, 'cells.csv'), cellRows.join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'issues.csv'), issueRows.join('\n') + '\n');
  const md = [`# 건물 도형 품질 표본 조사 (${day})`, '', `도시별 표본 칸 ${N}개(약 550m 사방), 씨앗값 ${SEED}. 자료 © OpenStreetMap 기여자, ODbL 1.0.`, '',
    '| 도시 | 표본 칸 | 건물 수 | 오류 후보가 있는 건물 | 비율 (95% 신뢰구간) | ' + Object.values(C.TYPES).join(' | ') + ' |',
    '|---|---|---|---|---|' + Object.keys(C.TYPES).map(() => '---').join('|') + '|',
    ...summary.map(s => `| ${s.city.name} | ${s.cells} | ${s.B} | ${s.F} | ${s.B ? (s.F / s.B * 100).toFixed(2) : '-'}% (${(s.lo * 100).toFixed(2)}–${(s.hi * 100).toFixed(2)}%) | ` + Object.keys(C.TYPES).map(k => s.tot[k] || 0).join(' | ') + ' |'),
    '', '건물이 하나도 없는 칸은 빼고 다시 뽑았어요. 관계(relation)로 그린 건물은 이번 조사에서 빠져 있어요.'];
  fs.writeFileSync(path.join(out, 'summary.md'), md.join('\n') + '\n');
  console.log(md.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });

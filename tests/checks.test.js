const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../checks.js');

// 대전 근처 10m x 10m 정사각형 (경위도)
const sq = (lon, lat, m) => {
  const dx = m / 88000, dy = m / 110950;
  return [[lon, lat], [lon + dx, lat], [lon + dx, lat + dy], [lon, lat + dy], [lon, lat]];
};
const item = (id, ring) => ({ id, props: { building: 'yes' }, rings: [ring] });

test('똑같은 건물을 두 번 그리면 겹침으로 잡는다', () => {
  const r = sq(127.38, 36.35, 10);
  const m = C.analyse([item('way/1', r), item('way/2', r.map((c) => c.slice()))]);
  assert.ok(m.issues.some((i) => i.t === 'overlap'));
});

test('맞닿기만 한 두 건물은 겹침이 아니다', () => {
  const a = sq(127.38, 36.35, 10);
  const b = a.map(([x, y]) => [x + 10 / 88000, y]);
  const m = C.analyse([item('way/1', a), item('way/2', b)]);
  assert.ok(!m.issues.some((i) => i.t === 'overlap'));
});

test('넓이: 위도 36.35도에서 10m 정사각형은 약 100㎡ (0.3% 안)', () => {
  const lat = 36.35, phi = (lat * Math.PI) / 180;
  const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  const r = [[127.38, lat], [127.38 + 10 / mLon, lat], [127.38 + 10 / mLon, lat + 10 / mLat], [127.38, lat + 10 / mLat], [127.38, lat]];
  const m = C.analyse([item('way/1', r)]);
  assert.ok(Math.abs(m.polys[0].area - 100) < 0.3, String(m.polys[0].area));
});

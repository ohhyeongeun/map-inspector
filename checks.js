/* 지도 검수관 공용 검사 모듈 (브라우저와 Node 양쪽에서 씀)
   입력: 도형 목록 [{id, props, rings:[[[lon,lat],...], ...]}]
   출력: {polys, issues, total} */
(function (root) {
  const ID = /^(way|relation|node)\/(\d+)$/;
  const TYPES = { selfx: '꼬임', overlap: '겹침', dup: '중복 꼭짓점', open: '닫히지 않음', tiny: '너무 작음', name: '이름 공백' };

  function orient(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
  function cross(a, b, c, d) {
    const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b), e = 1e-9;
    return ((o1 > e && o2 < -e) || (o1 < -e && o2 > e)) && ((o3 > e && o4 < -e) || (o3 < -e && o4 > e));
  }
  function area(r) { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; }
  function inside(p, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function edgeDist(p, r) { let m = 1e9; for (let i = 0; i < r.length - 1; i++) m = Math.min(m, segDist(p, r[i], r[i + 1])); return m; }
  function deeplyInside(p, r) { return inside(p, r) && edgeDist(p, r) > 0.3; }
  // 넓이 중심. 오목한 도형이면 중심이 밖에 있을 수 있어 그때는 쓰지 않는다.
  function centroid(r) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < r.length - 1; i++) { const k = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += k; cx += (r[i][0] + r[i + 1][0]) * k; cy += (r[i][1] + r[i + 1][1]) * k; }
    if (Math.abs(a) < 1e-12) return null;
    const c = [cx / (3 * a), cy / (3 * a)];
    return deeplyInside(c, r) ? c : null;
  }
  function bbox(r) { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; for (const [x, y] of r) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a, b, c, d]; }

  /* GeoJSON → 도형 목록 */
  function fromGeoJSON(gj) {
    const feats = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [];
    if (!Array.isArray(feats)) throw new Error('features');
    const out = [];
    feats.forEach(f => {
      const g = f && f.geometry; if (!g) return;
      const pr = f.properties || {};
      let id = String(pr['@id'] ?? f.id ?? pr.id ?? '');
      if (!ID.test(id) && /^\d+$/.test(String(pr.osm_id || ''))) id = (pr.osm_type || 'way') + '/' + pr.osm_id;
      const pgs = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null;
      if (!pgs) return;
      pgs.forEach(pg => { if (Array.isArray(pg) && pg.length) out.push({ id, props: pr.tags && typeof pr.tags === 'object' ? Object.assign({}, pr, pr.tags) : pr, rings: pg }); });
    });
    return out;
  }

  /* Overpass JSON(out geom) → 도형 목록. 닫힌 way만 씀(관계는 제외, 한계로 기록) */
  function fromOverpass(js) {
    const out = [];
    for (const el of js.elements || []) {
      if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 3) continue;
      const tags = el.tags || {};
      if (tags.building == null) continue;
      out.push({ id: 'way/' + el.id, props: tags, rings: [el.geometry.map(g => [g.lon, g.lat])] });
    }
    return out;
  }

  function analyse(items) {
    let lat0 = null, lon0 = null;
    for (const it of items) for (const r of it.rings) for (const c of r || []) { if (lat0 == null && c && c.length >= 2) { lat0 = +c[1]; lon0 = +c[0]; } }
    if (lat0 == null) return { polys: [], issues: [], total: 0 };
    // 위도 1도·경도 1도의 길이 (WGS84 타원체 급수). 예전 상수 110540은 대전·청주 위도에서 약 0.4% 짧았다.
    const phi = lat0 * Math.PI / 180;
    const ky = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
    const kx = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
    const P = c => [(+c[0] - lon0) * kx, (+c[1] - lat0) * ky];
    const polys = items.map((it, fi) => ({ fi, id: it.id, props: it.props || {}, rings: it.rings.map(r => (r || []).map(P)), building: (it.props || {}).building != null }));
    const issues = [];
    const add = (t, p, at, why) => issues.push({ t, id: p.id, fi: p.fi, at, why, name: p.props.name, lonlat: [at[0] / kx + lon0, at[1] / ky + lat0] });
    for (const p of polys) {
      const o = p.rings[0]; if (!o || o.length < 3) continue;
      const f = o[0], l = o[o.length - 1];
      if (f[0] !== l[0] || f[1] !== l[1]) { add('open', p, f, '첫 점과 끝 점이 달라 도형이 닫히지 않았어요.'); o.push(f); }
      p.bb = bbox(o);
      p.c = centroid(o);
      for (const r of p.rings) {
        if (r.length < 4) continue;
        for (let i = 0; i < r.length - 1; i++) if (Math.hypot(r[i][0] - r[i + 1][0], r[i][1] - r[i + 1][1]) < 0.05) { add('dup', p, r[i], '같은 자리에 꼭짓점이 두 개 겹쳐 있어요.'); break; }
        const n = r.length - 1; let hit = null;
        if (n <= 600) {
          outer: for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            if (cross(r[i], r[i + 1], r[j], r[j + 1])) { hit = r[i]; break outer; }
          }
        }
        if (hit) { p.selfx = true; add('selfx', p, hit, '선이 스스로 교차해요. 꼭짓점 순서가 엉켰을 수 있어요.'); }
      }
      const a = Math.abs(area(o));
      p.area = a;
      if (p.building && !p.selfx && a < 2) add('tiny', p, o[0], `넓이가 약 ${a.toFixed(1)}㎡라 건물로 보기엔 너무 작아요.`);
      const nm = p.props.name;
      if (typeof nm === 'string' && (nm !== nm.trim() || /\s{2,}/.test(nm))) add('name', p, o[0], '이름 앞뒤나 중간에 공백이 더 들어가 있어요.');
    }
    const anyB = polys.some(p => p.building);
    const cand = polys.filter(p => p.bb && (!anyB || p.building)).sort((a, b) => a.bb[0] - b.bb[0]);
    let checks = 0, truncated = false;
    for (let i = 0; i < cand.length; i++) {
      if (checks >= 400000) { truncated = true; break; }
      const A = cand[i];
      for (let j = i + 1; j < cand.length; j++) {
        const B = cand[j];
        if (B.bb[0] > A.bb[2]) break;
        if (B.bb[1] > A.bb[3] || B.bb[3] < A.bb[1] || A.fi === B.fi) continue;
        checks++;
        const ra = A.rings[0], rb = B.rings[0]; let at = null;
        for (let x = 0; x < ra.length - 1 && !at; x++) for (let y = 0; y < rb.length - 1; y++) if (cross(ra[x], ra[x + 1], rb[y], rb[y + 1])) { at = ra[x]; break; }
        if (!at) for (const v of ra) if (deeplyInside(v, rb)) { at = v; break; }
        if (!at) for (const v of rb) if (deeplyInside(v, ra)) { at = v; break; }
        // 꼭짓점이 모두 상대 변 위에 있으면(똑같은 도형을 두 번 그린 경우) 위 두 검사로는 못 잡는다. 안쪽 점으로 한 번 더 본다.
        if (!at && A.c && deeplyInside(A.c, rb)) at = A.c;
        if (!at && B.c && deeplyInside(B.c, ra)) at = B.c;
        if (at) { const oid = B.id && ID.test(B.id) ? B.id : '다른 도형'; add('overlap', A, at, `${oid}와 겹쳐요. 맞닿는 벽을 한 선으로 정리해요.`); }
      }
    }
    return { polys, issues, total: polys.length, truncated };
  }

  const api = { analyse, fromGeoJSON, fromOverpass, TYPES, ID };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MapChecks = api;
})(typeof window !== 'undefined' ? window : globalThis);

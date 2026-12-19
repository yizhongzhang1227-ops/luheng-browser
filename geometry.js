/* Adapted from Chaochi 5.2.0 web/analytics.js (MIT; see Chaochi-MIT.txt).
   Retain ground calibration and confirmed line crossing; reduced band for vehicle centre. */
(function (scope) {
  "use strict";
  const clamp = (n, a, b) => Math.max(a, Math.min(n, b)),
    norm = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const inside = ([x, y], poly) => {
    if (poly == null) return true;
    let ok = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = poly[i],
        [c, d] = poly[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) ok = !ok;
    }
    return ok;
  };
  const area = (pts) =>
    Math.abs(
      pts.reduce((s, [x, y], i) => {
        let [a, b] = pts[(i + 1) % pts.length];
        return s + x * b - y * a;
      }, 0),
    ) / 2;
  const cross = (p, a, b) => (a[0] - p[0]) * (b[1] - p[1]) - (a[1] - p[1]) * (b[0] - p[0]);
  function validPolygon(p) {
    if (p.length < 3 || area(p) < 0.0008) return false;
    for (let i = 0; i < p.length; i++) {
      let a = p[i],
        b = p[(i + 1) % p.length];
      if (norm(a, b) < 0.007) return false;
      for (let j = i + 2; j < p.length; j++) {
        if (i === 0 && j === p.length - 1) continue;
        let c = p[j],
          d = p[(j + 1) % p.length];
        if (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) return false;
      }
    }
    return true;
  }
  // Homography from an ordered ground rectangle to metres.
  function solveQuad(pts, w, h) {
    if (pts.length !== 4 || !validPolygon(pts) || !(w > 0 && h > 0)) return null;
    let signs = pts.map((a, i) => Math.sign(cross(a, pts[(i + 1) % 4], pts[(i + 2) % 4])));
    if (signs.some((s) => s !== signs[0] || !s)) return null;
    let m = [];
    pts.forEach(([x, y], i) => {
      let [u, v] = [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ][i];
      m.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u], [0, 0, 0, x, y, 1, -x * v, -y * v, v]);
    });
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let i = c + 1; i < 8; i++) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
      [m[c], m[p]] = [m[p], m[c]];
      let div = m[c][c];
      if (Math.abs(div) < 1e-8) return null;
      for (let j = 0; j < 9; j++) m[c][j] /= div;
      for (let i = 0; i < 8; i++)
        if (i !== c) {
          let f = m[i][c];
          for (let j = 0; j < 9; j++) m[i][j] -= f * m[c][j];
        }
    }
    return { pts, w, h, mat: m.map((row) => row[8]) };
  }
  function mapGround([x, y], cal) {
    let [a, b, c, d, e, f, g, h] = cal.mat,
      den = x * g + y * h + 1;
    if (Math.abs(den) < 1e-7) return null;
    let u = (a * x + b * y + c) / den,
      v = (d * x + e * y + f) / den;
    return u < -0.0001 || u > cal.w + 0.0001 || v < -0.0001 || v > cal.h + 0.0001 ? null : [u, v];
  }
  // Direction is positive on the right-hand side in image coordinates when the line goes up.
  function stepLine(t, line, at, confirm, aspect) {
    let p = t.o,
      [a, b] = line.points,
      dx = (b[0] - a[0]) * aspect,
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy);
    if (len < 0.01) return 0;
    let x = (p.x - a[0]) * aspect,
      y = p.y - a[1],
      dist = (dx * y - dy * x) / len,
      proj = (dx * x + dy * y) / len / len;
    let pad = Math.abs(dy / len) * p.w * aspect * 0.075 + Math.abs(dx / len) * p.h * (p.head ? 0.45 : 0.065);
    pad = Math.max(0.003, pad);
    let q =
      t.sides[line.id] || (t.sides[line.id] = { base: 0, run: 0, side: 0, last: -Infinity, valid: false });
    if (proj < -0.01 || proj > 1.01) {
      q.base = 0;
      q.run = 0;
      q.valid = false;
      return 0;
    }
    // Standing on the counting band for a long time invalidates the old side.
    // A single in-band sample can cover more than two seconds on sparse
    // input. Preserve one transition but never bridge a missing track.
    const gap=t.history?.length>=2 ? Math.min(1.2,at-t.history.at(-2).t) : 0;
    if (q.base && at - q.lastClear > Math.max(2,2*gap+.001)) {
      q.base = 0;
      q.run = 0;
      q.valid = false;
    }
    if (Math.abs(dist) <= pad) {
      q.run = 0;
      return 0;
    }
    q.lastClear = at;
    let side = dist > 0 ? 1 : -1;
    if (!q.base) {
      q.base = side;
      q.start = at;
      q.valid = false;
      q.run = 1;
      q.side = side;
      return 0;
    }
    if (side !== q.side) {
      q.side = side;
      q.run = 1;
      q.start = at;
    } else q.run++;
    if (side === q.base) {
      if (q.run >= 2) q.valid = true;
      return 0;
    }
    if (q.run < confirm || t.hits < 3) return 0;
    let rested = at - q.last > 0.42;
    let eligible = q.valid && rested;
    q.last = at;
    q.base = side;
    q.valid = true;
    return eligible ? side * (line.flip ? -1 : 1) : 0;
  }
  const api={inside,area,norm,cross,validPolygon,solveQuad,mapGround,stepLine};
  if(typeof module!=="undefined") module.exports=api;
  scope.RoadGeom=api;
})(globalThis);

/* =====================================================================
   ABYSSAL ECHO v4 · WEBGL2 HOLO-OCEAN ENGINE
   Real-time 3D holographic whale / sonar dome / tactical floor / bloom.
   Zero dependencies. Graceful camera feel for orbit, zoom and focus.
   ===================================================================== */
(function () {
  'use strict';
  const D = window.EchoData;
  const { clamp, lerp, smooth, hash, frac, WORLD, VIEW_BASE, CAM_PRESETS, AGENTS, AGENT_IDS, SUB_IDS, CALLS, CALL_BY_ID, FAM, FORMATION_WORLD, taskWorld } = D;
  const FOV = 40;
  const FLOOR_Y = WORLD.floorY;
  const DOME_C = WORLD.domeCenter;
  const DOME_R = WORLD.domeRadius;
  const SHIFT = 0.20;
  const TAU = Math.PI * 2;

  /* ============================ mat4 ============================ */
  function m4Ident() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  function m4Mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function m4Translate(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]); }
  function m4Scale(s) { return new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]); }
  function m4RotX(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); }
  function m4RotY(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); }
  function m4RotZ(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  function m4Perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function m4LookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
  }

  /* ============================ geometry helpers ============================ */
  const PROFILE = [
    [0.000, 0.050, 0.045, 0.035],
    [0.060, 0.078, 0.068, 0.025],
    [0.150, 0.165, 0.140, 0.010],
    [0.280, 0.305, 0.250, -0.005],
    [0.430, 0.405, 0.325, -0.015],
    [0.560, 0.452, 0.352, -0.012],
    [0.680, 0.440, 0.346, 0.000],
    [0.790, 0.388, 0.320, 0.012],
    [0.870, 0.322, 0.275, 0.024],
    [0.930, 0.252, 0.218, 0.032],
    [0.975, 0.158, 0.146, 0.038],
    [1.000, 0.034, 0.040, 0.042],
  ];
  function profileAt(u) {
    u = clamp(u, 0, 1);
    let i = 0; while (i < PROFILE.length - 2 && u > PROFILE[i + 1][0]) i++;
    const A = PROFILE[i], B = PROFILE[i + 1], h = B[0] - A[0], t = clamp((u - A[0]) / h, 0, 1);
    const t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    const out = {};
    for (let k = 1; k <= 3; k++) {
      const m0 = i > 0 ? (B[k] - PROFILE[i - 1][k]) / (B[0] - PROFILE[i - 1][0]) : (B[k] - A[k]) / h;
      const m1 = i + 2 < PROFILE.length ? (PROFILE[i + 2][k] - A[k]) / (PROFILE[i + 2][0] - A[0]) : (B[k] - A[k]) / h;
      out[k === 1 ? 'ry' : k === 2 ? 'rz' : 'yc'] = h00 * A[k] + h10 * h * m0 + h01 * B[k] + h11 * h * m1;
    }
    return out;
  }
  const bodyX = u => SHIFT + lerp(-1.34, 1.42, u);
  const swimAt = u => Math.pow(1 - u, 1.55) * 1.18;
  const flowAtX = x => clamp((x - (SHIFT - 1.34)) / 2.76, 0, 1);
  function bodyPoint(u, th) {
    const pr = profileAt(u), c = Math.cos(th), s = Math.sin(th);
    const yy = c >= 0 ? Math.pow(c, 0.94) : -Math.pow(-c, 0.94) * 0.95;
    return [bodyX(u), pr.yc + pr.ry * yy, pr.rz * s];
  }
  /* JS mirror of the body part of echoDeform(): used so overlay anchors stay glued to the skin. */
  function deformBodyLocal(p, u, t, ph) {
    const sw = Math.pow(1 - u, 1.55) * 1.18;
    const w1 = Math.sin(t * 1.35 + ph - p[0] * 2.35);
    const w2 = Math.sin(t * 1.35 + ph - p[0] * 2.35 - 0.65);
    return [p[0], p[1] + (w1 * 0.085 + w2 * 0.024) * sw, p[2] + Math.sin(t * 0.62 + ph + p[0] * 0.75) * 0.018 * sw];
  }
  /* v6: every anchor lives on the whale's skin (shared spec in data.js). */
  const ANCHOR_SPEC = D.ANCHOR_SPEC;
  function flukePoint(side, s, e, sign) {
    // crescent fluke: widest mid-span, swept back, pointed tips
    const chord = 0.16 + 0.24 * Math.sin(Math.PI * Math.pow(s, 0.82)) + 0.055 * s;
    const centerX = -1.16 - 0.32 * Math.pow(s, 1.28);
    const x = centerX + chord * (0.42 - e * 0.92);
    const env = Math.pow(Math.max(0, Math.sin(Math.PI * clamp(e, 0, 1))), 0.62);
    const thick = (0.030 + 0.012 * Math.sin(Math.PI * s)) * env * (1 - 0.35 * s);
    const camber = 0.015 * Math.sin(Math.PI * e) * (1 - s * 0.5);
    const z = side * (0.05 + 0.84 * Math.pow(s, 0.88)) * (0.82 + 0.18 * Math.sin(Math.PI * e));
    return [x, 0.02 + camber + sign * thick, z];
  }
  function finBasis(side) {
    const root = [0.72, -0.14, 0.30 * side];
    let dir = [-0.72, -0.23, side * 0.92]; let l = Math.hypot(dir[0], dir[1], dir[2]); dir = dir.map(v => v / l);
    let chord = [-1, 0.12, -0.06 * side]; const dotc = chord[0] * dir[0] + chord[1] * dir[1] + chord[2] * dir[2];
    chord = chord.map((v, i) => v - dir[i] * dotc); l = Math.hypot(chord[0], chord[1], chord[2]); chord = chord.map(v => v / l);
    const nrm = [chord[1] * dir[2] - chord[2] * dir[1], chord[2] * dir[0] - chord[0] * dir[2], chord[0] * dir[1] - chord[1] * dir[0]];
    return { root, dir, chord, nrm, len: 1.02 };
  }
  function finPoint(basis, side, s, e, sign) {
    const c = e - 0.5;
    const chordLen = 0.34 * (1 - 0.72 * Math.pow(s, 1.15)) * (0.8 + 0.2 * Math.sin(Math.PI * Math.min(1, s + 0.1)));
    const thick = (0.006 + 0.032 * (1 - 0.55 * s) * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(e, 0, 1))), 0.6));
    const curve = 0.018 * Math.sin(Math.PI * Math.min(1, s));
    const p = [
      basis.root[0] + basis.dir[0] * basis.len * s + basis.chord[0] * chordLen * c + basis.nrm[0] * sign * thick + 0.02 * s,
      basis.root[1] + basis.dir[1] * basis.len * s + basis.chord[1] * chordLen * c + basis.nrm[1] * sign * thick - 0.035 * s * s,
      basis.root[2] + basis.dir[2] * basis.len * s + basis.chord[2] * chordLen * c + basis.nrm[2] * sign * thick + side * curve * 0.35,
    ];
    return p;
  }
  function dorsalPoint(s, e, sign) {
    const xLead = 0.10 - 0.24 * Math.pow(s, 1.25);
    const xTrail = -0.26 - 0.02 * Math.pow(s, 0.70);
    const x = lerp(xLead, xTrail, e);
    const u = flowAtX(x), pr = profileAt(u), top = pr.yc + pr.ry - 0.035;
    const h = 0.20 * Math.pow(s, 0.9) * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(0.10 + e * 0.82, 0, 1))), 0.7);
    const z = sign * (0.002 + 0.026 * (1 - 0.55 * s) * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(e, 0, 1))), 0.55));
    return [x, top + h - 0.015, z];
  }

  function buildMeshData() {
    const pos = [], aux = [], root = [], ref = [], idx = [];
    let vc = 0;
    function addVertex(p, a, r, rf) { pos.push(p[0], p[1], p[2]); aux.push(a[0], a[1], a[2], a[3]); root.push(r[0], r[1], r[2]); ref.push(rf[0], rf[1], rf[2]); return vc++; }
    function orientAdd(a, b, c) {
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const area = Math.hypot(nx, ny, nz);
      if (area < 1e-12) return;
      const rx = ref[a * 3] + ref[b * 3] + ref[c * 3], ry = ref[a * 3 + 1] + ref[b * 3 + 1] + ref[c * 3 + 1], rz = ref[a * 3 + 2] + ref[b * 3 + 2] + ref[c * 3 + 2];
      if (nx * rx + ny * ry + nz * rz >= 0) idx.push(a, b, c); else idx.push(a, c, b);
    }
    function addQuad(a, b, c, d) { orientAdd(a, b, c); orientAdd(a, c, d); }
    function addGrid(nu, nv, fn) {
      const ids = new Uint32Array((nu + 1) * (nv + 1));
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const q = fn(i, j); ids[i * (nv + 1) + j] = addVertex(q.p, q.aux, q.root, q.ref);
      }
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const a = ids[i * (nv + 1) + j], b = ids[(i + 1) * (nv + 1) + j], c = ids[(i + 1) * (nv + 1) + j + 1], d = ids[i * (nv + 1) + j + 1];
        addQuad(a, b, c, d);
      }
    }
    const p0 = [0, 0, 0];
    /* body */
    addGrid(96, 48, (i, j) => {
      const u = i / 96, th = j / 48 * TAU;
      return { p: bodyPoint(u, th), aux: [u, swimAt(u), 0, 0], root: p0, ref: [0, Math.cos(th), Math.sin(th)] };
    });
    /* fluke lobes */
    for (const side of [-1, 1]) for (const sign of [1, -1]) {
      addGrid(18, 12, (i, j) => {
        const s = i / 18, e = j / 12; const p = flukePoint(side, s, e, sign);
        return { p, aux: [Math.max(0.015, flowAtX(p[0])), 0.72 + 0.26 * s, 3.0, s], root: p0, ref: [0, sign, 0] };
      });
    }
    /* pectoral fins */
    for (const side of [-1, 1]) {
      const basis = finBasis(side);
      for (const sign of [1, -1]) {
        addGrid(16, 9, (i, j) => {
          const s = i / 16, e = j / 9, p = finPoint(basis, side, s, e, sign);
          return { p, aux: [0.72, 0, side, s], root: basis.root, ref: [basis.nrm[0] * sign, basis.nrm[1] * sign, basis.nrm[2] * sign] };
        });
      }
    }
    /* dorsal fin */
    for (const sign of [1, -1]) {
      addGrid(12, 8, (i, j) => {
        const s = i / 12, e = j / 8, p = dorsalPoint(s, e, sign), u = flowAtX(p[0]);
        return { p, aux: [u, swimAt(u), 0, 0], root: p0, ref: [0, 0, sign] };
      });
    }
    const index = new Uint32Array(idx);
    const nrm = new Float32Array(vc * 3);
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k], b = idx[k + 1], c = idx[k + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const v of [a, b, c]) { nrm[v * 3] += nx; nrm[v * 3 + 1] += ny; nrm[v * 3 + 2] += nz; }
    }
    for (let v = 0; v < vc; v++) {
      const l = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1;
      nrm[v * 3] /= l; nrm[v * 3 + 1] /= l; nrm[v * 3 + 2] /= l;
    }
    const verts = new Float32Array(vc * 13);
    for (let v = 0; v < vc; v++) {
      const o = v * 13;
      verts[o] = pos[v * 3]; verts[o + 1] = pos[v * 3 + 1]; verts[o + 2] = pos[v * 3 + 2];
      verts[o + 3] = nrm[v * 3]; verts[o + 4] = nrm[v * 3 + 1]; verts[o + 5] = nrm[v * 3 + 2];
      verts[o + 6] = aux[v * 4]; verts[o + 7] = aux[v * 4 + 1]; verts[o + 8] = aux[v * 4 + 2]; verts[o + 9] = aux[v * 4 + 3];
      verts[o + 10] = root[v * 3]; verts[o + 11] = root[v * 3 + 1]; verts[o + 12] = root[v * 3 + 2];
    }
    return { verts, index };
  }

  function buildStarData() {
    const out = [];
    const push = (p, aux, root, seed) => out.push(p[0], p[1], p[2], aux[0], aux[1], aux[2], aux[3], root[0], root[1], root[2], seed[0], seed[1]);
    const seedPair = () => [Math.random(), Math.random()];
    for (let k = 0; k < 3400; k++) {
      const u = 0.025 + Math.pow(Math.random(), 0.95) * 0.945, th = Math.random() * TAU;
      // keep more particles on flanks / back so silhouette is bejewelled
      push(bodyPoint(u, th), [u, swimAt(u), 0, 0], [0, 0, 0], seedPair());
    }
    for (const side of [-1, 1]) for (const sign of [1, -1]) {
      for (let k = 0; k < 210; k++) {
        const s = Math.random(), e = Math.random(), p = flukePoint(side, s, e, sign);
        push(p, [Math.max(0.015, flowAtX(p[0])), 0.72 + 0.26 * s, 3.0, s], [0, 0, 0], seedPair());
      }
    }
    for (const side of [-1, 1]) {
      const basis = finBasis(side);
      for (const sign of [1, -1]) for (let k = 0; k < 140; k++) {
        const s = Math.random(), e = Math.random();
        push(finPoint(basis, side, s, e, sign), [0.72, 0, side, s], basis.root, seedPair());
      }
    }
    for (const sign of [1, -1]) for (let k = 0; k < 60; k++) {
      const s = Math.random(), e = Math.random(), p = dorsalPoint(s, e, sign), u = flowAtX(p[0]);
      push(p, [u, swimAt(u), 0, 0], [0, 0, 0], seedPair());
    }
    // luminous eyes (visible side + far side), slightly larger & whiter glints
    for (const [u0, th0] of [[0.862, 1.15], [0.862, -1.15]]) for (let k = 0; k < 9; k++) {
      const u = u0 + (Math.random() - 0.5) * 0.022, th = th0 + (Math.random() - 0.5) * 0.10;
      push(bodyPoint(u, th), [u, swimAt(u), 0, 0], [0, 0, 0], [0.86 + Math.random() * 0.1, 0.78 + Math.random() * 0.18]);
    }
    return new Float32Array(out);
  }

  function buildWhaleLineData() {
    const out = []; // pos3 aux4 color3 alpha1
    const push = (p, aux, col, a) => out.push(p[0], p[1], p[2], aux[0], aux[1], 0, 0, col[0], col[1], col[2], a);
    const p0 = [0, 0, 0];
    function poly(pts, col, alpha) {
      for (let i = 0; i < pts.length - 1; i++) { push(pts[i].p, pts[i].aux, col, alpha); push(pts[i + 1].p, pts[i + 1].aux, col, alpha); }
    }
    // ribs
    for (let k = 0; k <= 12; k++) {
      const u = 0.14 + 0.75 * k / 12, pr = profileAt(u), pts = [];
      for (let j = 0; j <= 30; j++) {
        const th = Math.PI - 1.70 + 3.40 * j / 30;
        pts.push({ p: [bodyX(u), pr.yc + 0.86 * pr.ry * Math.cos(th), 0.86 * pr.rz * Math.sin(th)], aux: [u, swimAt(u), 0, 0] });
      }
      poly(pts, [0.55, 0.80, 1.0], 0.26);
    }
    // spine
    const spine = [];
    for (let j = 0; j <= 64; j++) {
      const u = 0.015 + 0.965 * j / 64, pr = profileAt(u);
      spine.push({ p: [bodyX(u), pr.yc * 0.55 + 0.02, 0], aux: [u, swimAt(u), 0, 0] });
    }
    poly(spine, [0.95, 0.99, 1.0], 0.62);
    // longitudinal energy meridians
    for (const th of [0.52, 0.92, -0.92, -0.52]) {
      const pts = [];
      for (let j = 0; j <= 42; j++) {
        const u = 0.12 + 0.82 * j / 42;
        pts.push({ p: bodyPoint(u, th), aux: [u, swimAt(u), 0, 0] });
      }
      poly(pts, [0.36, 0.70, 1.0], 0.15);
    }
    // throat pleats (ventral grooves)
    for (let k = 0; k < 7; k++) {
      const offset = -0.72 + k * 0.24, pts = [];
      for (let j = 0; j <= 30; j++) {
        const q = j / 30, u = 0.26 + 0.62 * q, th = Math.PI + offset * (0.32 + 0.68 * Math.sin(Math.PI * q));
        const pr = profileAt(u);
        pts.push({ p: [bodyX(u), pr.yc + 0.965 * pr.ry * Math.cos(th), 0.965 * pr.rz * Math.sin(th)], aux: [u, swimAt(u), 0, 0] });
      }
      poly(pts, [0.42, 0.72, 0.94], 0.14);
    }
    // mouth line on both flanks
    for (const baseTh of [1.74, TAU - 1.74]) {
      const pts = [];
      for (let j = 0; j <= 26; j++) {
        const u = 0.56 + 0.405 * j / 26, th = baseTh + 0.10 * Math.sin((u - 0.56) * 7.0) - 0.10 * (u - 0.56);
        pts.push({ p: bodyPoint(u, th), aux: [u, swimAt(u), 0, 0] });
      }
      poly(pts, [0.80, 0.94, 1.0], 0.30);
    }
    return new Float32Array(out);
  }

  function buildDomeLineData() {
    const out = []; // pos3 aux4 color3 alpha1
    const push = (p, col, a) => out.push(p[0], p[1], p[2], 0, 0, 0, 0, col[0], col[1], col[2], a);
    const C = DOME_C, R = DOME_R;
    function seg(a, b, col, al) { push(a, col, al); push(b, col, al); }
    function poly(pts, col, al) { for (let i = 0; i < pts.length - 1; i++) seg(pts[i], pts[i + 1], col, al); }
    // meridians
    for (let k = 0; k < 12; k++) {
      const lon = k / 12 * TAU, pts = [];
      for (let j = 0; j <= 30; j++) {
        const elev = -0.07 + 1.50 * j / 30;
        pts.push([C[0] + R * Math.cos(elev) * Math.sin(lon), C[1] + R * Math.sin(elev), C[2] + R * Math.cos(elev) * Math.cos(lon)]);
      }
      poly(pts, [0.20, 0.50, 0.86], k % 3 === 0 ? 0.17 : 0.08);
    }
    // latitudes
    for (const elev of [-0.04, 0.24, 0.52, 0.80, 1.08, 1.32]) {
      const pts = [], rr = R * Math.cos(elev), yy = C[1] + R * Math.sin(elev);
      const major = Math.abs(elev - 0.52) < 0.02 || Math.abs(elev - 1.08) < 0.02;
      for (let j = 0; j <= 96; j++) { const a = j / 96 * TAU; pts.push([C[0] + rr * Math.sin(a), yy, C[2] + rr * Math.cos(a)]); }
      poly(pts, [0.22, 0.54, 0.90], major ? 0.18 : 0.085);
    }
    // horizon ticks
    const rr = R * Math.cos(-0.07), yy = C[1] + R * Math.sin(-0.07);
    for (let k = 0; k < 72; k++) {
      const a = k / 72 * TAU, major = k % 6 === 0, len = major ? 0.20 : 0.06;
      seg([C[0] + rr * Math.sin(a), yy, C[2] + rr * Math.cos(a)],
        [C[0] + (rr + len) * Math.sin(a), yy, C[2] + (rr + len) * Math.cos(a)], [0.55, 0.86, 1.0], major ? 0.48 : 0.22);
    }
    return new Float32Array(out);
  }

  function buildDustData() {
    const out = [], N = 980;
    for (let i = 0; i < N; i++) {
      let x, y, z;
      if (i < 360) { x = (Math.random() * 2 - 1) * 4.6; y = (Math.random() * 2 - 1) * 2.0 - 0.2; z = (Math.random() * 2 - 1) * 2.8; }
      else { const r = 0.6 + Math.random() * 4.0, a = Math.random() * TAU; x = Math.cos(a) * r; z = Math.sin(a) * r * 0.8; y = -1.15 + Math.random() * 3.4; }
      out.push(x, y, z, Math.random(), Math.random());
    }
    return new Float32Array(out);
  }
  function buildWakeData() {
    const out = [], N = 820;
    for (let i = 0; i < N; i++) out.push(Math.random(), Math.random());
    return new Float32Array(out);
  }
  function buildSchoolData() {
    const out = [], N = 920;
    for (let i = 0; i < N; i++) out.push(Math.random(), Math.random());
    return new Float32Array(out);
  }
  function buildSparkData() {
    // 8 anchor slots × 26 drifting sparks; each spark: [slot, phase, angle, radiusSeed, speedSeed]
    const out = [];
    for (let a = 0; a < 8; a++) for (let k = 0; k < 26; k++) out.push(a, Math.random(), Math.random() * 6.2831853, Math.random(), Math.random());
    return new Float32Array(out);
  }
  function buildBeamData() {
    // Soft volumetric projection cone from the dome apex down to the sonar floor.
    const SEG = 44, RINGS = 12, verts = [], idx = [];
    const apex = [0.0, 2.95, -0.35], baseY = FLOOR_Y + 0.03, baseR = 2.20, tilt = -0.28;
    for (let r = 0; r <= RINGS; r++) {
      const v = r / RINGS, yy = lerp(apex[1], baseY, v), rad = Math.max(0.03, lerp(0.035, baseR, Math.pow(v, 0.94)));
      const cx = apex[0] + tilt * Math.pow(v, 1.6), cz = apex[2] + 0.25 * Math.pow(v, 1.5);
      for (let s = 0; s <= SEG; s++) {
        const a = s / SEG * TAU;
        verts.push(cx + Math.sin(a) * rad, yy, cz + Math.cos(a) * rad, s / SEG, v);
      }
    }
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < SEG; s++) {
      const a = r * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    return { verts: new Float32Array(verts), idx: new Uint16Array(idx), count: idx.length };
  }
  function buildRingData() {
    const N = 180, pos = [], uu = [], ss = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * TAU, u = i / N;
      for (const side of [-1, 1]) {
        const r = 1 + side * 0.0065;
        pos.push(Math.cos(a) * r, Math.sin(a) * r, 0); uu.push(u); ss.push(side);
      }
    }
    for (let i = 0; i < N; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, c, b, d, c); }
    return { pos: new Float32Array(pos), u: new Float32Array(uu), side: new Float32Array(ss), idx: new Uint16Array(idx), count: idx.length };
  }
  function buildFloorData() {
    const e = 5.6;
    return new Float32Array([-e, -e, e, -e, -e, e, -e, e, e, -e, e, e]);
  }
  function buildQuadData() { return new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]); }

  /* ============================ shaders ============================ */
  const DEFORM = `
vec3 echoDeform(vec3 p, vec4 aux, vec3 root, float t, float ph){
  float sw = aux.y;
  float w1 = sin(t*1.35 + ph - p.x*2.35);
  float w2 = sin(t*1.35 + ph - p.x*2.35 - 0.65);
  p.y += (w1*0.085 + w2*0.024) * sw;
  p.z += sin(t*0.62 + ph + p.x*0.75) * 0.018 * sw;
  if (abs(aux.z) > 2.0) {
    float span = smoothstep(0.0, 1.0, aux.w);
    float ang = 0.25 * sin(t*1.35 + ph - 1.05*2.35 - 0.55) * (0.42 + 0.58*span);
    vec3 pivot = vec3(-1.10, 0.03, 0.0);
    vec3 q = p - pivot;
    float c = cos(ang), s = sin(ang);
    q = vec3(q.x*c - q.y*s, q.x*s + q.y*c, q.z);
    float tw = 0.12 * sin(t*1.35 + ph - 0.35) * span;
    float ct = cos(tw), st = sin(tw);
    q = vec3(q.x, q.y*ct - q.z*st, q.y*st + q.z*ct);
    p = pivot + q;
  } else if (abs(aux.z) > 0.01) {
    float ang = aux.z * (0.10 + 0.26*sin(t*1.02 + ph + 0.7) + 0.07*sin(t*1.02 + ph + aux.w*1.15 + 1.3));
    float w = smoothstep(0.0, 1.0, aux.w);
    float ca = cos(ang*w), sa = sin(ang*w);
    vec3 q = p - root;
    q = vec3(q.x, q.y*ca - q.z*sa, q.y*sa + q.z*ca);
    p = root + q;
  }
  return p;
}`;
  const HASH = `float hash21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }`;

  const VS_BG = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;
  const FS_BG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 fragColor;
uniform vec2 uRes; uniform float uTime, uEnergy, uMode;
${HASH}
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<3;i++){ s += a*noise(p); p = p*2.03 + vec2(13.7,7.1); a *= 0.5; } return s; }
void main(){
  vec2 uv=vUv; vec2 p=(uv-0.5)*vec2(uRes.x/max(uRes.y,1.0),1.0);
  float t=uTime;
  vec3 top=vec3(0.014,0.052,0.105), mid=vec3(0.008,0.036,0.076), bot=vec3(0.002,0.007,0.017);
  vec3 col=mix(bot,mid,smoothstep(0.0,0.58,uv.y)); col=mix(col,top,smoothstep(0.58,1.0,uv.y));
  float glow=exp(-pow((uv.y-0.44)*2.25,2.0)-pow(p.x*0.64,2.0));
  col += vec3(0.024,0.095,0.175)*glow*(0.78+0.22*uEnergy);
  // flowing aurora curtains
  float n1=fbm(vec2(p.x*1.45 + 0.36 + t*0.015, uv.y*2.5 - t*0.012));
  float curtain1=smoothstep(0.40,0.78,n1)*smoothstep(0.32,0.96,uv.y)*(0.68+0.32*sin(p.x*5.0+uv.y*7.0+t*0.07));
  float n2=fbm(vec2(p.x*1.9 - 7.3 - t*0.012, uv.y*3.0 + 4.1 + t*0.008));
  float curtain2=smoothstep(0.47,0.82,n2)*smoothstep(0.18,0.72,uv.y)*(1.0-smoothstep(0.80,0.98,uv.y));
  col += mix(vec3(0.045,0.20,0.32), vec3(0.075,0.34,0.47), n1) * curtain1 * (0.36+0.10*uEnergy);
  col += vec3(0.17,0.095,0.37) * curtain2 * 0.27;
  // drifting god rays
  float sh=0.0;
  for(int i=0;i<6;i++){
    float fi=float(i);
    float sx=(fi-2.5)*0.215 + 0.14*sin(t*0.028+fi*1.7) + 0.05*sin(t*0.06+fi*3.1);
    float xx=abs(p.x - sx - (uv.y-0.55)*0.19);
    float w=0.028+fi*0.010+0.009*sin(t*0.04+fi);
    sh += smoothstep(w,0.0,xx)*smoothstep(0.12,0.92,uv.y);
  }
  col += vec3(0.055,0.195,0.30)*sh*(0.20+0.06*uEnergy);
  // caustic veil
  float c1=0.5+0.5*sin(p.x*7.0+sin(p.x*2.8+t*0.06)*2.2+t*0.06);
  float c2=0.5+0.5*sin(uv.y*13.0+sin(p.x*4.0-t*0.04)*1.8-t*0.045);
  col += vec3(0.020,0.066,0.108)*pow(c1*c2,3.0)*smoothstep(0.45,1.0,uv.y)*0.7;
  // distant seamount silhouettes
  float r1=0.295 + 0.085*fbm(vec2(p.x*1.35+2.0, 1.3)) + 0.032*sin(p.x*3.2+0.8);
  float r2=0.165 + 0.075*noise(vec2(p.x*2.3+9.0, 4.2));
  float m1=smoothstep(r1+0.03, r1-0.025, uv.y);
  float m2=smoothstep(r2+0.022, r2-0.022, uv.y);
  col *= 1.0 - (m1*0.30 + m2*0.24);
  col += vec3(0.02,0.07,0.11)*exp(-pow((uv.y-r1)*32.0,2.0))*0.30;
  // abyssal violet breath
  col += vec3(0.038,0.010,0.085)*smoothstep(0.5,1.0,1.0-uv.y+p.x*0.15)*0.65;
  col += vec3(0.22,0.08,0.30)*exp(-pow(length(p-vec2(0.42,-0.22))*2.0,2.0))*0.22;
  // plankton, glints and slow soft bokeh
  col += vec3(0.03,0.075,0.10)*step(0.9991, hash21(floor(gl_FragCoord.xy/2.0)));
  vec2 bq = p*4.2 + vec2(t*0.011,-t*0.009);
  vec2 bi = floor(bq); float bh = hash21(bi); vec2 bf = fract(bq)-0.5;
  float bl = exp(-length(bf)*8.0)*step(0.84,bh);
  col += mix(vec3(0.04,0.14,0.22), vec3(0.16,0.11,0.28), fract(bh*7.1)) * bl * (0.55+0.45*sin(t*0.28+bh*30.0));
  col *= 0.9 + 0.07*uEnergy;
  fragColor=vec4(max(col,0.0),1.0);
}`;

  const VS_FLOOR = `#version 300 es
precision highp float;
layout(location=0) in vec2 aXZ;
uniform mat4 uVP; out vec2 vQ;
void main(){ vQ=aXZ; gl_Position=uVP*vec4(aXZ.x, ${FLOOR_Y.toFixed(3)}, aXZ.y, 1.0); }`;
  const FS_FLOOR = `#version 300 es
precision highp float;
in vec2 vQ; out vec4 fragColor;
uniform float uTime, uEnergy, uMode; uniform vec3 uAccent;
uniform vec2 uPodPos[6]; uniform vec3 uPodCol[6];
${HASH}
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.52; mat2 m=mat2(1.62,1.24,-1.24,1.62); for(int i=0;i<4;i++){ s+=a*noise(p); p=m*p+vec2(7.3,3.1); a*=0.5; } return s; }
float caustic(vec2 p, float t){
  vec2 w=vec2(noise(p*0.85+vec2(t*0.07,1.3)), noise(p*0.85+vec2(4.1,-t*0.06)));
  vec2 q=p+w*1.55;
  float a=noise(q*1.55+vec2(t*0.10,-t*0.06));
  float b=noise(q*2.70-vec2(t*0.08,t*0.05)+3.7);
  return pow(clamp(1.0-abs(a-b)*2.9,0.0,1.0),5.0);
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.0,1.0); return length(pa-ba*h); }
void main(){
  vec2 q=vQ; float r=length(q); float ang=atan(q.x,q.y);
  vec3 col=vec3(0.0);
  if(uMode < 0.5){
    /* ---------- 01 · SONAR · living pressure pool ---------- */
    float R=2.86;
    vec2 sw=vec2(fbm(q*1.20+vec2(0.0,uTime*0.035)), fbm(q*1.20-vec2(uTime*0.030,0.0)+4.7))-0.5;
    vec2 qs=q+sw*0.95;
    float inside=smoothstep(R+0.10, R-0.30, r);
    float cloud=fbm(qs*1.7+vec2(uTime*0.042,-uTime*0.028));
    float pool=exp(-r*r*0.34);
    col += mix(vec3(0.020,0.075,0.165), vec3(0.058,0.165,0.305), cloud) * (0.30+0.34*inside) * inside;
    float c1=caustic(qs*1.25+1.7, uTime);
    float c2=caustic(qs*2.55-3.7+vec2(4.2,1.1), uTime*1.12);
    col += vec3(0.18,0.60,0.94)*c1*0.44*inside;
    col += vec3(0.42,0.80,1.00)*c2*0.20*inside;
    float spiral=0.5+0.5*sin(ang*3.0+log(r+0.20)*4.8-uTime*0.40+sw.x*3.4);
    spiral=pow(spiral,6.0)*smoothstep(R-0.05,0.35,r)*smoothstep(0.05,0.55,r);
    col += vec3(0.16,0.54,0.92)*spiral*0.22*inside;
    float waves=0.0, halo=0.0;
    for(int i=0;i<3;i++){
      float ph=fract(uTime*0.115+float(i)/3.0); float rr=0.16+ph*(R-0.08); float life=1.0-ph;
      waves += exp(-pow((r-rr)*22.0,2.0))*life*life;
      halo += exp(-pow((r-rr)*8.0,2.0))*life*life;
    }
    col += vec3(0.32,0.76,1.0)*waves*0.52;
    col += vec3(0.10,0.38,0.80)*halo*0.24;
    float sweepAng=mod(uTime*0.55,6.2831853);
    float da=mod(ang-sweepAng+6.2831853,6.2831853);
    float sweep=(exp(-da*1.9)*0.26+exp(-da*18.0)*0.62)*(0.55+0.45*(0.5+0.5*sin(r*8.0-uTime*2.2+sw.x*4.0)));
    col += vec3(0.22,0.68,1.0)*sweep*smoothstep(R,R-0.45,r)*smoothstep(0.18,0.5,r)*0.56;
    float rf=fwidth(r)+0.001;
    float rim=1.0-smoothstep(0.012,0.012+rf*1.4,abs(r-R));
    float rim2=1.0-smoothstep(0.0055,0.0055+rf*1.4,abs(r-(R-0.085)));
    float tk=ang*72.0/6.2831853; float td=abs(fract(tk)-0.5)*6.2831853*r/72.0;
    float ticks=(1.0-smoothstep(0.004,0.010,td))*smoothstep(R+0.082,R+0.020,r)*smoothstep(R-0.045,R-0.006,r);
    float tk2=ang*12.0/6.2831853; float td2=abs(fract(tk2)-0.5)*6.2831853*r/12.0;
    float ticks2=(1.0-smoothstep(0.0055,0.013,td2))*smoothstep(R+0.118,R+0.052,r);
    float rimGlow=exp(-pow((r-R)*10.0,2.0));
    col += vec3(0.28,0.68,1.0)*(rim*0.90+rim2*0.34)*0.92;
    col += vec3(0.32,0.74,1.0)*(ticks*0.52+ticks2*0.72)*0.70;
    col += mix(vec3(0.10,0.40,0.85),vec3(0.36,0.46,1.0),0.5+0.5*sin(ang*2.0+uTime*0.2))*rimGlow*0.34;
    vec2 gq=q*11.0+sw*3.0;
    float glint=pow(noise(gq+vec2(uTime*0.30,-uTime*0.18)),18.0);
    col += vec3(0.60,0.88,1.0)*glint*2.1*inside;
    col += mix(uAccent,vec3(0.2,0.75,1.0),0.55)*pool*0.24;
    col *= smoothstep(R+0.34,R+0.02,r)*inside;
    col *= 0.88+0.24*uEnergy;
  } else if(uMode < 1.5){
    /* ---------- 02 · CHART · bathymetric seabed ---------- */
    float R=3.28;
    float coastN=fbm(q*0.86+vec2(3.1,7.7));
    float edgeR=R+(coastN-0.5)*0.62;
    float inside=smoothstep(edgeR+0.10, edgeR-0.42, r);
    vec2 warp=vec2(fbm(q*0.62+vec2(uTime*0.026,1.7)), fbm(q*0.62+vec2(8.3,-uTime*0.022)))-0.5;
    vec2 qh=q+warp*0.62;
    float h=fbm(qh*1.08+2.4)*0.80+fbm(qh*2.20-4.1)*0.20;
    h += 0.045*sin(q.x*1.25+q.y*1.05+uTime*0.10)+0.022*sin(r*2.6-uTime*0.16);
    float e=0.075;
    float hx=fbm((qh+vec2(e,0.0))*1.08+2.4)*0.80+fbm((qh+vec2(e,0.0))*2.20-4.1)*0.20;
    float hz=fbm((qh+vec2(0.0,e))*1.08+2.4)*0.80+fbm((qh+vec2(0.0,e))*2.20-4.1)*0.20;
    vec3 N=normalize(vec3((h-hx)*9.0,0.58,(h-hz)*9.0));
    float shade=clamp(0.52+dot(N.xz,vec2(-0.55,-0.72))*0.85,0.0,1.25);
    vec3 lower=vec3(0.010,0.050,0.108), upper=vec3(0.050,0.175,0.290);
    col += mix(lower,upper,clamp(h*1.12-0.18,0.0,1.0))*shade*inside;
    float cMain=h*7.4+0.45;
    float dMain=abs(fract(cMain+0.5)-0.5);
    float lMain=1.0-smoothstep(0.0,fwidth(cMain)*1.7+0.004,dMain);
    float cMaj=cMain*0.25;
    float dMaj=abs(fract(cMaj+0.5)-0.5);
    float lMaj=1.0-smoothstep(0.0,fwidth(cMaj)*1.9+0.002,dMaj);
    float cFine=h*21.0;
    float dFine=abs(fract(cFine+0.5)-0.5);
    float lFine=1.0-smoothstep(0.0,fwidth(cFine)*1.3+0.01,dFine);
    float sweepAng=mod(uTime*0.42,6.2831853);
    float da=mod(ang-sweepAng+6.2831853,6.2831853);
    float sweep=exp(-da*1.7)*0.16+exp(-da*15.0)*0.50;
    col += vec3(0.18,0.58,0.92)*(lFine*0.10+lMain*0.44+lMaj*0.72)*(0.75+0.55*sweep)*inside;
    col += vec3(0.24,0.70,1.0)*sweep*inside*0.38*(0.45+0.55*shade);
    float cur=pow(noise(vec2(qh.x*1.45+uTime*0.14, qh.y*2.3-uTime*0.055)+warp*1.6),3.0);
    col += vec3(0.10,0.42,0.68)*cur*0.62*inside;
    col += vec3(0.30,0.72,1.0)*caustic(qh*2.2+1.0,uTime)*smoothstep(0.42,0.85,h)*0.36*inside;
    float pool=exp(-r*r*0.30);
    col += mix(uAccent,vec3(0.20,0.66,1.0),0.55)*pool*0.26*inside;
    float rw=fwidth(r-edgeR)+0.001;
    float coastLine=1.0-smoothstep(0.0,rw*1.9+0.014,abs(r-edgeR));
    float coastGlow=exp(-pow((r-edgeR)*8.0,2.0));
    col += vec3(0.24,0.62,0.96)*coastLine*0.62;
    col += vec3(0.12,0.42,0.84)*coastGlow*0.30*inside;
    for(int i=0;i<2;i++){
      float ph=fract(uTime*0.075+float(i)*0.5); float rr=edgeR+0.16+ph*0.62;
      col += vec3(0.16,0.46,0.86)*exp(-pow((r-rr)*24.0,2.0))*(1.0-ph)*0.34;
    }
    vec2 gq=q*11.5+warp*3.0;
    float glint=pow(noise(gq+vec2(uTime*0.26,-uTime*0.16)),17.0);
    col += vec3(0.58,0.86,1.0)*glint*2.0*smoothstep(0.35,0.8,h)*inside;
    col *= smoothstep(edgeR+0.85,edgeR+0.10,r);
    col *= 0.86+0.22*uEnergy;
  } else {
    /* ---------- 03 · POD · tidal rosette with pod pads ---------- */
    float R=3.42;
    float petal=0.5+0.5*sin(ang*12.0+1.1+sin(r*1.3)*0.7);
    float edgeR=R+0.12*petal*petal+(fbm(q*1.05+4.0)-0.5)*0.20;
    float inside=smoothstep(edgeR+0.12, edgeR-0.42, r);
    vec2 sw=vec2(fbm(q*1.20+vec2(0.0,uTime*0.038)), fbm(q*1.20-vec2(uTime*0.032,0.0)+5.1))-0.5;
    vec2 qs=q+sw*0.72;
    float rs=length(qs);
    float cloud=fbm(qs*1.5+vec2(-uTime*0.036,uTime*0.028));
    float deep=smoothstep(edgeR,0.18,r);
    col += mix(vec3(0.018,0.070,0.155),vec3(0.056,0.150,0.290),cloud)*(0.32+0.34*deep)*inside;
    col += vec3(0.17,0.56,0.92)*caustic(qs*1.20+1.0,uTime)*0.46*inside;
    col += vec3(0.40,0.74,1.0)*caustic(qs*2.55-2.0,uTime*1.10)*0.22*inside;
    float arm=pow(0.5+0.5*sin(ang*6.0+rs*3.0-uTime*0.34+sw.x*4.2),8.0);
    arm*=smoothstep(edgeR-0.1,0.35,r)*smoothstep(0.12,0.62,r);
    float arm2=pow(0.5+0.5*sin(ang*12.0-rs*3.5+uTime*0.22+sw.y*3.2),10.0);
    arm2*=smoothstep(0.35,0.95,r)*smoothstep(edgeR-0.2,1.2,r);
    col += vec3(0.15,0.50,0.92)*arm*0.50*inside;
    col += vec3(0.34,0.52,1.0)*arm2*0.24*inside;
    col += vec3(0.16,0.60,0.96)*exp(-r*r*1.8)*0.60*inside;
    for(int i=0;i<6;i++){
      vec2 pp=uPodPos[i]; vec3 pc=uPodCol[i];
      float pd=distance(q,pp);
      float fw=fwidth(pd)+0.0005;
      float a2=atan(q.x-pp.x,q.y-pp.y);
      float padR=(i==0)?0.64:0.44;
      float pad=exp(-pow(pd/padR,2.0)*1.7);
      col += pc*pad*0.11*inside;
      float ring=1.0-smoothstep(0.014,0.014+fw*1.6,abs(pd-padR));
      float ringB=1.0-smoothstep(0.010,0.010+fw*1.6,abs(pd-padR*0.68));
      float ringC=1.0-smoothstep(0.008,0.008+fw*1.6,abs(pd-padR*0.34));
      float arcs=pow(0.5+0.5*sin(a2*6.0+uTime*(i==0?0.38:0.52)+float(i)*1.9),3.0);
      col += (pc*ring*0.50+pc*arcs*ringB*0.70+pc*ringC*0.28)*inside;
      col += mix(pc,vec3(0.82,0.95,1.0),0.35)*exp(-pow(pd*7.5,2.0))*0.55*inside;
      float sd=sdSeg(q,vec2(0.0),pp);
      float tt=clamp(dot(q,pp)/max(dot(pp,pp),1e-4),0.0,1.0);
      float flow=0.5+0.5*sin(tt*17.0-uTime*2.2+float(i)*1.3);
      float ch=1.0-smoothstep(0.0,0.055,sd);
      float trunk=smoothstep(0.38,0.0,sd);
      col += pc*ch*0.11*(0.6+0.6*flow)*inside;
      col += mix(pc,vec3(0.85,0.96,1.0),0.35)*trunk*flow*0.14*inside;
    }
    vec2 gq=q*10.5+sw*3.0;
    float glint=pow(noise(gq+vec2(uTime*0.28,-uTime*0.20)),18.0);
    col += vec3(0.62,0.88,1.0)*glint*2.5*inside;
    float rw=fwidth(r-edgeR)+0.001;
    float rim=1.0-smoothstep(0.0,rw*2.0+0.014,abs(r-edgeR));
    float rimGlow=exp(-pow((r-edgeR)*9.0,2.0));
    vec3 rimCol=mix(vec3(0.22,0.58,0.95),vec3(0.48,0.46,1.0),0.5+0.5*sin(ang*6.0+uTime*0.16));
    col += rimCol*rim*0.68;
    col += vec3(0.16,0.48,0.90)*rimGlow*0.26*inside;
    for(int i=0;i<2;i++){
      float ph=fract(uTime*0.080+float(i)*0.5); float rr=edgeR+0.16+ph*0.66;
      col += vec3(0.18,0.50,0.95)*exp(-pow((r-rr)*23.0,2.0))*(1.0-ph)*0.32;
    }
    col *= smoothstep(edgeR+0.9,edgeR+0.14,r);
    col *= 0.86+0.22*uEnergy;
  }
  fragColor=vec4(max(col,0.0)*uEnergy,1.0);
}`;
  const VS_MESH = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aAux;
layout(location=3) in vec3 aRoot;
uniform mat4 uVP, uModel; uniform float uTime, uPhase;
out vec3 vWorld; out vec3 vNormal; out vec4 vAux; out vec3 vLocal;
${DEFORM}
void main(){
  vec3 p = echoDeform(aPos, aAux, aRoot, uTime, uPhase);
  vec4 wp = uModel * vec4(p, 1.0);
  vWorld = wp.xyz;
  vLocal = p;
  vNormal = normalize(mat3(uModel) * aNormal);
  vAux = aAux;
  gl_Position = uVP * wp;
}`;
  const FS_MESH = `#version 300 es
precision highp float;
in vec3 vWorld; in vec3 vNormal; in vec4 vAux; in vec3 vLocal;
uniform vec3 uCamPos, uTint; uniform float uTime, uPhase, uDim, uAlpha;
uniform vec3 uAnchP[8]; uniform vec3 uAnchC[8]; uniform float uAnchI[8];
out vec4 fragColor;
void main(){
  vec3 V = normalize(uCamPos - vWorld);
  vec3 N = normalize(vNormal);
  float ndv = clamp(abs(dot(N,V)), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.15);
  float fres2 = pow(1.0 - ndv, 4.3);
  float flow = vAux.x;
  float scanU = fract(uTime*0.078 + 0.12);
  float band = exp(-pow((flow-scanU)*15.0,2.0));
  float scanWide = exp(-pow((flow-scanU)*5.0,2.0));
  float topLight = clamp(N.y*0.45 + 0.55, 0.0, 1.0);
  vec3 base = mix(vec3(0.010,0.030,0.068), vec3(0.028,0.105,0.175), topLight*0.8+0.15);
  base += vec3(0.020,0.050,0.090)*smoothstep(0.45,1.0,flow);
  float veins = pow(0.5+0.5*sin(flow*46.0 - uTime*1.8 + sin(vWorld.y*4.5+uTime*0.4)*1.3), 16.0);
  float core = pow(ndv, 2.5);
  float thinEnv = smoothstep(0.2, 1.0, clamp(abs(vAux.z), 0.0, 1.0));
  float rimScale = mix(1.0, 0.22, thinEnv);
  float irid = 0.5 + 0.5*sin(flow*10.0 + fres*4.5 + uTime*0.22 + N.y*2.2);
  vec3 iris = mix(vec3(0.16,0.76,1.0), vec3(0.54,0.38,1.0), irid);
  vec3 col = base*0.72;
  col += uTint*(fres*0.92 + fres2*0.70)*rimScale;
  col += vec3(0.70,0.90,1.0)*fres2*0.44*rimScale;
  col += iris*fres*0.54*rimScale*(0.45+0.55*irid);
  col += mix(uTint, vec3(0.90,0.98,1.0), 0.55)*(band*0.86 + scanWide*0.14);
  col += mix(uTint, iris, 0.45)*veins*0.10;
  col += vec3(0.10,0.56,0.60)*core*0.25;
  col += mix(uTint, vec3(0.16,0.52,0.78), 0.42)*(0.045 + 0.07*ndv)*thinEnv;
  // v6 · symbiotic anchor response: a small same-color shimmer blooms where a thread / relay / echo lands on the skin
  for(int i=0;i<8;i++){
    float ai = uAnchI[i];
    if(ai > 0.001){
      vec3 d = vLocal - uAnchP[i];
      float r2 = dot(d,d);
      if(r2 < 0.40){
        float halo = exp(-r2*52.0);
        float h2 = halo*halo; float h4 = h2*h2; float core = h4*h4;
        float ripple = 0.62 + 0.38*sin(sqrt(r2)*120.0 - uTime*6.5 + float(i)*1.7)*thinEnv;
        col += uAnchC[i]*(core*0.72 + halo*0.30*ripple)*ai;
      }
    }
  }
  float alpha = mix(mix(0.46,0.92,fres), mix(0.25,0.55,fres), thinEnv);
  if(!gl_FrontFacing){ col *= 0.5; alpha *= 0.42; }
  col *= uDim * uAlpha;
  fragColor = vec4(col*alpha, alpha);
}`;

  const VS_STAR = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aAux;
layout(location=2) in vec3 aRoot;
layout(location=3) in vec2 aSeed;
uniform mat4 uVP, uModel; uniform float uTime, uPhase, uDim, uPointScale;
uniform vec3 uTint;
uniform vec3 uAnchP[8]; uniform vec3 uAnchC[8]; uniform float uAnchI[8];
out vec3 vColor; out float vAlpha;
${DEFORM}
void main(){
  vec3 p = echoDeform(aPos, aAux, aRoot, uTime, uPhase);
  vec4 wp = uModel * vec4(p, 1.0);
  vec4 clip = uVP * wp;
  gl_Position = clip;
  float seed = aSeed.x, seed2 = aSeed.y;
  float tw = pow(0.5 + 0.5*sin(uTime*(0.8+seed2*2.6) + seed2*35.0), 2.0);
  gl_PointSize = (1.25 + seed*seed*2.6 + pow(seed2,8.0)*2.4) * uPointScale / max(clip.w, 0.6);
  vColor = mix(uTint, vec3(0.86,0.96,1.0), 0.25 + 0.35*seed2) + vec3(0.52,0.42,1.0)*0.42*step(0.86,seed);
  vAlpha = (0.28 + 0.62*tw) * uDim;
  // v6 · the same star dust lights up in the anchor's color around the landing point (real particles, not a decal)
  for(int i=0;i<8;i++){
    float ai = uAnchI[i];
    if(ai > 0.001){
      vec3 d = p - uAnchP[i];
      float d2 = dot(d,d);
      if(d2 < 0.34){
        float w = exp(-d2*78.0) * ai;
        if(w > 0.001){
          float k = clamp(w, 0.0, 1.6);
          vColor = mix(vColor, uAnchC[i]*1.35 + vec3(0.20,0.22,0.24), clamp(k*0.88,0.0,1.0));
          vAlpha *= 1.0 + k*1.35;
          gl_PointSize *= 1.0 + k*0.55;
        }
      }
    }
  }
}`;
  const FS_STAR = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha; out vec4 fragColor;
void main(){
  vec2 p = gl_PointCoord - 0.5; float r = length(p);
  if(r > 0.5) discard;
  float f = 1.0 - clamp(r*2.0, 0.0, 1.0);
  vec3 c = vColor*(pow(f,3.0)*1.8 + pow(f,1.3)*0.35)*vAlpha;
  fragColor = vec4(c,1.0);
}`;
  const VS_SPARK = `#version 300 es
precision highp float;
layout(location=0) in float aSlot;
layout(location=1) in vec4 aSeed;
uniform mat4 uVP; uniform float uTime, uPointScale, uDim;
uniform vec3 uAnchP[8]; uniform vec3 uAnchC[8]; uniform float uAnchI[8];
out vec3 vColor; out float vAlpha;
void main(){
  int i = int(aSlot + 0.5);
  float life = fract(aSeed.x + uTime*(0.10 + aSeed.w*0.16));
  float ang = aSeed.y + life*3.4 + uTime*0.35;
  float rr = (0.016 + 0.115*life)*(0.55 + 0.75*aSeed.z);
  vec3 base = uAnchP[i];
  vec3 off = vec3(cos(ang)*rr, 0.014 + life*(0.12 + 0.09*aSeed.w) + 0.02*sin(ang*2.3), sin(ang)*rr*0.8);
  vec4 clip = uVP * vec4(base + off, 1.0);
  gl_Position = clip;
  float env = sin(3.14159*life);
  gl_PointSize = (0.9 + 2.3*aSeed.z) * uPointScale / max(clip.w, 0.6);
  vColor = mix(uAnchC[i], vec3(0.90,0.97,1.0), 0.32 + 0.22*life);
  vAlpha = env * clamp(uAnchI[i], 0.0, 2.2) * 0.85 * uDim;
}`;
  const FS_SPARK = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha; out vec4 fragColor;
void main(){
  vec2 p = gl_PointCoord - 0.5; float r = length(p);
  if(r > 0.5) discard;
  float f = 1.0 - clamp(r*2.0, 0.0, 1.0);
  vec3 c = vColor*(pow(f,2.6)*1.9 + pow(f,1.2)*0.45)*vAlpha;
  fragColor = vec4(c,1.0);
}`;

  const VS_DUST = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aSeed;
uniform mat4 uVP; uniform float uTime, uPointScale, uDim;
out vec3 vColor; out float vAlpha;
void main(){
  vec3 p = aPos;
  float ang = uTime*0.018 + aSeed.x*0.35;
  float ca=cos(ang), sa=sin(ang);
  p.xz = mat2(ca,-sa,sa,ca)*p.xz;
  p.y += sin(uTime*0.17+aSeed.y*20.0)*0.22;
  vec4 clip = uVP*vec4(p,1.0);
  gl_Position = clip;
  gl_PointSize = (1.2 + aSeed.y*2.4 + pow(aSeed.x,7.0)*4.0)*uPointScale/max(clip.w,0.6);
  vColor = mix(vec3(0.32,0.68,0.95), vec3(0.60,0.50,1.0), step(0.8,aSeed.x))*0.8;
  vAlpha = (0.22 + 0.78*pow(0.5+0.5*sin(uTime*(0.35+aSeed.y*1.2)+aSeed.x*30.0),2.0))*uDim;
}`;
  const FS_DUST = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha; out vec4 fragColor;
void main(){
  vec2 p=gl_PointCoord-0.5; float r=length(p); if(r>0.5) discard;
  float f=1.0-clamp(r*2.0,0.0,1.0);
  vec3 c=vColor*(pow(f,2.6)*1.3+pow(f,1.2)*0.28)*vAlpha;
  fragColor=vec4(c,1.0);
}`;

  const VS_WAKE = `#version 300 es
precision highp float;
layout(location=0) in vec2 aSeed;
uniform mat4 uVP, uModel; uniform float uTime, uPhase, uPointScale, uDim; uniform vec3 uTint;
out vec3 vColor; out float vAlpha;
void main(){
  float life = fract(aSeed.x + uTime*0.042 + uPhase*0.07);
  float back = -1.15 - life*3.5;
  float tail = sin(uTime*1.35 + uPhase + 1.2*2.35) * (0.085 + 0.04*life);
  float spread = 0.07 + life*0.78;
  float side = fract(aSeed.x*7.37 + aSeed.y*3.11) - 0.5;
  float rndY = fract(aSeed.y*5.17 + aSeed.x*2.73) - 0.5;
  float curl = sin(life*8.5 + aSeed.y*6.2831853 + uTime*0.35) * (0.12 + life*0.85);
  vec3 p = vec3(back + rndY*0.28, 0.04 + tail*(0.55+0.45*life) + rndY*spread*0.5 + life*0.26, curl + side*spread*0.82);
  vec4 wp = uModel*vec4(p,1.0); vec4 clip = uVP*wp; gl_Position = clip;
  gl_PointSize = (1.3 + life*4.2 + aSeed.y*1.7)*uPointScale/max(clip.w,0.6);
  float fadeIn = smoothstep(0.0,0.06,life), fadeOut = pow(1.0-life,1.9);
  vAlpha = fadeIn*fadeOut*uDim*(1.5 + 0.5*life);
  vColor = mix(uTint, vec3(0.64,0.58,1.0), smoothstep(0.32,1.0,life)*0.55);
}`;
  const FS_WAKE = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha; out vec4 fragColor;
void main(){
  vec2 p=gl_PointCoord-0.5; float r=length(p); if(r>0.5) discard;
  float f=1.0-clamp(r*2.0,0.0,1.0);
  vec3 c=vColor*(pow(f,3.0)*1.7+pow(f,1.3)*0.35)*vAlpha;
  fragColor=vec4(c,1.0);
}`;

  /* ---- v5: bioluminescent school swirling around the whale ---- */
  const VS_SCHOOL = `#version 300 es
precision highp float;
layout(location=0) in vec2 aSeed;
uniform mat4 uVP; uniform vec3 uCenter;
uniform float uTime, uPointScale, uDim, uEnergy, uComp;
out vec3 vColor; out float vAlpha;
void main(){
  float s1=aSeed.x, s2=aSeed.y;
  float stream = floor(fract(s1*3.73)*5.0);
  float dir = mod(stream, 2.0) < 0.5 ? 1.0 : -1.0;
  float rnd = fract(s1*13.71 + s2*7.17);
  float rad = 1.34 + stream*0.175 + (rnd-0.5)*0.26;
  float pace = mix(0.55, 1.0, clamp(uEnergy, 0.0, 1.15));
  float ang = s1*6.2831853 + uTime*(0.46 + stream*0.05)*dir*pace + stream*1.38;
  float ribbon = (fract(s2*5.13 + s1*2.71) - 0.5) * (0.34 + 0.14*stream);
  vec3 p;
  p.x = cos(ang)*rad*1.06 - sin(ang)*ribbon*0.72 + sin(stream*2.0+1.0)*0.13;
  p.z = sin(ang)*rad*0.86 + cos(ang)*ribbon*0.62 + cos(ang*0.5)*0.05;
  p.y = -0.26 + stream*0.155 + sin(ang + stream*1.3)*0.27 + ribbon*0.56*dir;
  // compaction: the school gets carried upward with the whale
  p.y += uComp * (0.55 + rnd*1.25) * (0.45 + 0.35*sin(ang*2.0 + uTime*2.0));
  p.xz *= 1.0 + uComp*0.10;
  vec4 clip = uVP * vec4(uCenter + p, 1.0);
  gl_Position = clip;
  float size = 1.0 + rnd*rnd*2.4 + pow(fract(s1*7.7+s2*3.1), 7.0)*2.8;
  gl_PointSize = size * uPointScale / max(clip.w, 0.6);
  float tw = 0.55 + 0.45*pow(0.5+0.5*sin(uTime*(1.2+rnd*2.2)+s2*41.0), 2.0);
  // five living streams, tinted by the five teammates orbiting the root whale
  vec3 tc = vec3(0.26,0.86,1.0);
  if(stream > 3.5) tc = vec3(1.0,0.56,0.72);
  else if(stream > 2.5) tc = vec3(0.42,0.95,0.78);
  else if(stream > 1.5) tc = vec3(1.0,0.72,0.40);
  else if(stream > 0.5) tc = vec3(0.62,0.52,1.0);
  vColor = mix(tc, vec3(0.92,0.96,1.0), 0.22 + 0.32*fract(s2*3.31));
  vAlpha = (0.34 + 0.58*tw) * uDim * (0.72 + 0.28*uEnergy);
}`;
  const FS_SCHOOL = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha; out vec4 fragColor;
void main(){
  vec2 p=gl_PointCoord-0.5; float r=length(p); if(r>0.5) discard;
  float f=1.0-clamp(r*2.0,0.0,1.0);
  vec3 c=vColor*(pow(f,3.4)*1.55+pow(f,1.5)*0.28)*vAlpha;
  fragColor=vec4(c,1.0);
}`;

  /* ---- v5: soft volumetric light cone falling from the dome apex ---- */
  const VS_BEAM = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUv;
uniform mat4 uVP; out vec2 vUv;
void main(){ vUv=aUv; gl_Position=uVP*vec4(aPos,1.0); }`;
  const FS_BEAM = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 fragColor;
uniform float uTime, uEnergy, uOpacity;
${HASH}
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
void main(){
  float ang=vUv.x*6.2831853;
  float rays=0.52+0.48*sin(ang*15.0 + uTime*0.16 + sin(ang*5.0+uTime*0.06)*2.2);
  float veins=0.68+0.32*sin(ang*7.0 - uTime*0.11 + 1.7);
  float v=vUv.y;
  float fall=0.55 + 0.45*sin(v*3.14159);
  float baseFade=1.0-smoothstep(0.86,1.0,v);
  float apexFade=smoothstep(0.0,0.08,v);
  float dust=0.62+0.38*noise(vec2(ang*9.0, v*7.0 - uTime*0.22));
  vec3 col=mix(vec3(0.10,0.40,0.72), vec3(0.34,0.72,1.0), v);
  float a=rays*veins*dust*fall*baseFade*apexFade*uOpacity*(0.78+0.30*uEnergy);
  fragColor=vec4(col*a,1.0);
}`;

  const VS_LINE = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aAux;
layout(location=2) in vec3 aColor;
layout(location=3) in float aAlpha;
uniform mat4 uVP, uModel; uniform float uTime, uPhase, uAnimate;
out vec3 vColor; out float vAlpha; out float vFlow;
${DEFORM}
void main(){
  vec3 p = aPos;
  if(uAnimate > 0.5) p = echoDeform(p, aAux, vec3(0.0), uTime, uPhase);
  gl_Position = uVP * uModel * vec4(p,1.0);
  vColor = aColor; vAlpha = aAlpha; vFlow = aAux.x;
}`;
  const FS_LINE = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha; in float vFlow;
uniform vec3 uColorMul; uniform float uTime, uOpacity, uPulse;
out vec4 fragColor;
void main(){
  float wave = 0.68 + 0.36*sin(vFlow*11.0 - uTime*2.0) + 0.22*pow(0.5+0.5*sin(vFlow*25.0 - uTime*3.1), 4.0);
  float a = vAlpha * uOpacity * mix(1.0, wave, uPulse);
  fragColor = vec4(vColor * uColorMul * a, 1.0);
}`;

  const VS_RIBBON = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in float aU;
layout(location=2) in float aSide;
uniform mat4 uVP, uModel;
out float vU;
void main(){ vU = aU; gl_Position = uVP * uModel * vec4(aPos,1.0); }`;
  const FS_RIBBON = `#version 300 es
precision highp float;
in float vU; out vec4 fragColor;
uniform vec3 uColorA, uColorB; uniform float uTime, uOpacity;
void main(){
  float p1=pow(0.5+0.5*sin((vU*2.0 - uTime*0.07)*6.2831853),5.0);
  float p2=pow(0.5+0.5*sin((vU*3.0 + uTime*0.035)*6.2831853+1.7),9.0);
  vec3 col=mix(uColorA,uColorB,0.5+0.5*sin(vU*6.2831853*2.0+uTime*0.12));
  float b=0.22 + 0.78*p1 + 0.35*p2;
  fragColor=vec4(col*b*uOpacity,1.0);
}`;

  const FS_BRIGHT = `#version 300 es
precision highp float;
uniform sampler2D uTex; in vec2 vUv; out vec4 fragColor;
void main(){
  vec3 c = texture(uTex, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(0.46, 1.12, l);
  fragColor = vec4(c*k, 1.0);
}`;
  const FS_BLUR = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uDir; in vec2 vUv; out vec4 fragColor;
void main(){
  vec3 c = texture(uTex, vUv).rgb*0.227027;
  c += (texture(uTex, vUv+uDir*1.384615).rgb + texture(uTex, vUv-uDir*1.384615).rgb)*0.316216;
  c += (texture(uTex, vUv+uDir*3.230769).rgb + texture(uTex, vUv-uDir*3.230769).rgb)*0.070270;
  fragColor = vec4(c,1.0);
}`;
  const VS_FSQUAD = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;
  const FS_COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D uScene, uBloom; uniform vec2 uRes; uniform float uTime, uBloomAmt;
in vec2 vUv; out vec4 fragColor;
${HASH}
void main(){
  vec2 c = vUv-0.5;
  vec2 off = c*vec2(uRes.x/max(uRes.y,1.0),1.0)*0.0022;
  vec3 s;
  s.r = texture(uScene, vUv+off).r;
  s.g = texture(uScene, vUv).g;
  s.b = texture(uScene, vUv-off).b;
  vec3 b = texture(uBloom, vUv).rgb;
  vec3 col = s + b*uBloomAmt;
  col = 1.0 - exp(-col*1.16);
  float l = dot(col, vec3(0.2126,0.7152,0.0722));
  col = mix(vec3(l), col, 1.08);
  float vig = smoothstep(0.86,0.22,length(c*vec2(1.0,0.95)));
  col *= mix(0.62,1.0,vig);
  col += (hash21(gl_FragCoord.xy + fract(uTime)*137.0)-0.5)*0.016;
  col *= 1.0 - 0.012*(0.5+0.5*sin(gl_FragCoord.y*3.14159));
  col += vec3(0.003,0.007,0.013);
  fragColor = vec4(clamp(col,0.0,1.0),1.0);
}`;

  /* ============================ engine ============================ */
  class EchoGL {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = null; this.ok = false; this.error = null;
      this.W = 1; this.H = 1; this.pixW = 1; this.pixH = 1;
      this.mode = 'sonar'; this.focus = null; this.auto = true; this.quality = 1;
      this.t = 0; this.energy = 0.5; this.dragging = false; this.dragPan = false;
      this.camBasis = null; this.vp = m4Ident(); this.camPos = [0, 0, 5];
      this.cams = {}; this.ivyaw = 0; this.ivpitch = 0; this.lastInput = 0;
      this.perfAcc = 0; this.perfN = 0; this.perfCool = 3;
      this.sonarPose = null; this.podPoses = {}; this._lastPose = null;
      try {
        this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
        if (!this.gl) throw new Error('WebGL2 unavailable');
        for (const m of ['sonar', 'chart', 'formation']) this.cams[m] = this.makeCam(m);
        this.init();
        this.ok = true;
      } catch (e) {
        this.error = e; this.ok = false;
        console.error('[EchoGL] init failed:', e && e.message ? e.message : e);
      }
    }
    makeCam(mode) {
      const b = VIEW_BASE[mode];
      return { yaw: b.yaw, pitch: b.pitch, dist: b.dist, tx: b.target[0], ty: b.target[1], tz: b.target[2],
        gyaw: b.yaw, gpitch: b.pitch, gdist: b.dist, gtx: b.target[0], gty: b.target[1], gtz: b.target[2],
        preset: 'std', idle: 99 };
    }
    prog(vsSrc, fsSrc, label) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); throw new Error(label + ' shader: ' + log); }
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(label + ' link: ' + gl.getProgramInfoLog(p));
      const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const nm = info.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, nm); }
      return { p, u, label };
    }
    buf(data, target, usage) {
      const gl = this.gl; const b = gl.createBuffer(); const tgt = target || gl.ARRAY_BUFFER;
      gl.bindBuffer(tgt, b); gl.bufferData(tgt, data, usage || gl.STATIC_DRAW); return b;
    }
    init() {
      const gl = this.gl;
      const P = this.programs = {
        bg: this.prog(VS_BG, FS_BG, 'bg'),
        floor: this.prog(VS_FLOOR, FS_FLOOR, 'floor'),
        mesh: this.prog(VS_MESH, FS_MESH, 'mesh'),
        star: this.prog(VS_STAR, FS_STAR, 'star'),
        spark: this.prog(VS_SPARK, FS_SPARK, 'spark'),
        dust: this.prog(VS_DUST, FS_DUST, 'dust'),
        wake: this.prog(VS_WAKE, FS_WAKE, 'wake'),
        school: this.prog(VS_SCHOOL, FS_SCHOOL, 'school'),
        beam: this.prog(VS_BEAM, FS_BEAM, 'beam'),
        line: this.prog(VS_LINE, FS_LINE, 'line'),
        ribbon: this.prog(VS_RIBBON, FS_RIBBON, 'ribbon'),
        bright: this.prog(VS_FSQUAD, FS_BRIGHT, 'bright'),
        blur: this.prog(VS_FSQUAD, FS_BLUR, 'blur'),
        composite: this.prog(VS_FSQUAD, FS_COMPOSITE, 'composite'),
      };
      this.quad = this.buf(buildQuadData());
      this.floorVBO = this.buf(buildFloorData());
      const md = buildMeshData();
      this.whale = { vbo: this.buf(md.verts), ibo: this.buf(md.index, gl.ELEMENT_ARRAY_BUFFER), count: md.index.length };
      const starData = buildStarData();
      this.stars = { vbo: this.buf(starData), count: Math.floor(starData.length / 12) };
      this.whaleLines = { vbo: this.buf(buildWhaleLineData()) };
      const dl = buildDomeLineData(); this.domeLines = { vbo: this.buf(dl), count: dl.length / 11 };
      const wl = buildWhaleLineData(); this.whaleLines.count = wl.length / 11;
      this.dust = { vbo: this.buf(buildDustData()), count: 980 };
      this.wake = { vbo: this.buf(buildWakeData()), count: 820 };
      const schoolData = buildSchoolData();
      this.school = { vbo: this.buf(schoolData), count: schoolData.length / 2 };
      const sparkData = buildSparkData();
      this.sparks = { vbo: this.buf(sparkData), count: sparkData.length / 5 };
      const PODS = ['kun', 'surveyor', 'architect', 'builder', 'auditor', 'scribe'];
      this.floorPods = {
        pos: new Float32Array(PODS.flatMap(id => [WORLD.formation[id].pos[0], WORLD.formation[id].pos[2]])),
        col: new Float32Array(PODS.flatMap(id => AGENTS[id].rgb.map(v => v / 255 * 0.86 + 0.05))),
      };
      const bd = buildBeamData();
      this.beam = { vbo: this.buf(bd.verts), ibo: this.buf(bd.idx, gl.ELEMENT_ARRAY_BUFFER), count: bd.count };
      const rd = buildRingData();
      this.ring = { vbo: this.buf(rd.pos), vboU: this.buf(rd.u), vboS: this.buf(rd.side), ibo: this.buf(rd.idx, gl.ELEMENT_ARRAY_BUFFER), count: rd.count };
      this.hdr = !!gl.getExtension('EXT_color_buffer_float');
      this.targets = null;
      this.resize(true);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.frontFace(gl.CCW); gl.cullFace(gl.BACK);
    }
    createTarget(w, h, filter) {
      const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter || gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplete 0x' + st.toString(16));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { tex, fbo, w, h };
    }
    createTargets() {
      const gl = this.gl;
      if (this.targets) { for (const k of ['scene', 'b1', 'b2']) { gl.deleteTexture(this.targets[k].tex); gl.deleteFramebuffer(this.targets[k].fbo); } }
      const w = this.pixW, h = this.pixH, bw = Math.max(1, Math.round(w / 2)), bh = Math.max(1, Math.round(h / 2));
      this.targets = { scene: this.createTarget(w, h), b1: this.createTarget(bw, bh), b2: this.createTarget(bw, bh) };
    }
    resize(force) {
      const r = this.canvas.getBoundingClientRect();
      const W = Math.max(2, Math.round(r.width || this.canvas.clientWidth || 960));
      const H = Math.max(2, Math.round(r.height || this.canvas.clientHeight || 540));
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6) * this.quality;
      const pw = Math.max(2, Math.round(W * dpr)), ph = Math.max(2, Math.round(H * dpr));
      if (!force && W === this.W && H === this.H && pw === this.pixW && ph === this.pixH) return false;
      this.W = W; this.H = H; this.Wc = W; this.Hc = H;
      if (this.canvas.width !== pw) this.canvas.width = pw;
      if (this.canvas.height !== ph) this.canvas.height = ph;
      this.pixW = pw; this.pixH = ph;
      if (this.gl) this.createTargets();
      return true;
    }
    /* ---------------- camera ---------------- */
    setMode(mode) {
      if (!VIEW_BASE[mode] || this.mode === mode) return;
      this.mode = mode; this.focus = null; this.dragging = false;
      const c = this.cams[mode], b = VIEW_BASE[mode];
      c.yaw = c.gyaw = b.yaw; c.pitch = c.gpitch = b.pitch; c.dist = c.gdist = b.dist;
      c.tx = c.gtx = b.target[0]; c.ty = c.gty = b.target[1]; c.tz = c.gtz = b.target[2];
      c.preset = 'std'; c.idle = 99; this.ivyaw = this.ivpitch = 0;
    }
    resetCamera() {
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      c.gyaw = b.yaw; c.gpitch = b.pitch; c.gdist = b.dist; c.gtx = b.target[0]; c.gty = b.target[1]; c.gtz = b.target[2];
      c.preset = 'std'; c.idle = 0; this.focus = null; this.ivyaw = this.ivpitch = 0;
    }
    applyPreset(id, focusId) {
      const p = (CAM_PRESETS[this.mode] || []).find(x => x.id === id); if (!p) return false;
      const c = this.cams[this.mode];
      c.gyaw = p.yaw; c.gpitch = p.pitch; c.gdist = p.dist; c.gtx = p.target[0]; c.gty = p.target[1]; c.gtz = p.target[2];
      c.preset = id; c.idle = 0; this.ivyaw = this.ivpitch = 0;
      this.focus = focusId || null;
      return true;
    }
    focusAgent(id) {
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      if (!id) { this.clearFocus(); return; }
      this.focus = id; c.idle = 0; c.preset = 'focus';
      if (this.mode === 'sonar') {
        if (id === 'kun') {
          const t = D.whaleMotion(this.t).center;
          c.gtx = t[0]; c.gty = t[1]; c.gtz = t[2]; c.gdist = 3.55; c.gyaw = b.yaw; c.gpitch = 0.13;
        } else {
          const a = D.agentWorldAt(id, this.t), ctr = D.whaleMotion(this.t).center;
          c.gtx = ctr[0] + (a[0] - ctr[0]) * 0.8; c.gty = ctr[1] + (a[1] - ctr[1]) * 0.74; c.gtz = ctr[2] + (a[2] - ctr[2]) * 0.8;
          c.gdist = 4.45; c.gyaw = b.yaw; c.gpitch = 0.15;
        }
      } else if (this.mode === 'formation') {
        const f = WORLD.formation[id]; c.gtx = f.pos[0]; c.gty = f.pos[1] + 0.12; c.gtz = f.pos[2];
        c.gdist = id === 'kun' ? 3.8 : 3.08; c.gyaw = b.yaw; c.gpitch = 0.12;
      }
    }
    focusTask(id) {
      if (this.mode !== 'chart' || !WORLD.task[id]) return;
      const c = this.cams.chart, b = VIEW_BASE.chart, t = taskWorld(id);
      this.focus = id; c.idle = 0; c.preset = 'focus';
      // A restrained focus: drift toward the selected task while keeping the whole 8-node map in frame.
      const small = this.W < 960;
      c.gtx = small ? 0 : t[0] * 0.28; c.gty = small ? 0.05 : 0.05; c.gtz = small ? b.target[2] : 0.05 + (t[2] - 0.05) * 0.28;
      c.gdist = small ? b.dist : 5.65; c.gyaw = b.yaw; c.gpitch = b.pitch;
    }
    clearFocus() {
      this.focus = null;
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      c.gyaw = b.yaw; c.gpitch = b.pitch; c.gdist = b.dist; c.gtx = b.target[0]; c.gty = b.target[1]; c.gtz = b.target[2];
      c.preset = 'std'; c.idle = 0; this.ivyaw = this.ivpitch = 0;
    }
    clampTarget(c) {
      const b = VIEW_BASE[this.mode];
      c.gtx = clamp(c.gtx, b.tMin[0], b.tMax[0]); c.gty = clamp(c.gty, b.tMin[1], b.tMax[1]); c.gtz = clamp(c.gtz, b.tMin[2], b.tMax[2]);
    }
    beginDrag(pan) { this.dragging = true; this.dragPan = !!pan; this.ivyaw = this.ivpitch = 0; this.cams[this.mode].idle = 0; }
    orbitBy(dx, dy) {
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      const dyaw = -dx * 0.0056, dpitch = -dy * 0.0042;
      c.gyaw += dyaw; c.gpitch = clamp(c.gpitch + dpitch, b.pitchMin, b.pitchMax);
      c.yaw = c.gyaw; c.pitch = c.gpitch;
      c.preset = '';
      this.ivyaw = lerp(this.ivyaw, dyaw * 15, 0.4); this.ivpitch = lerp(this.ivpitch, dpitch * 15, 0.4);
      c.idle = 0;
    }
    panBy(dx, dy) {
      const c = this.cams[this.mode];
      this.updateBasis(c, 0, this.t, true);
      const scale = 2 * c.dist * Math.tan(FOV * Math.PI / 360) / this.H;
      const R = this.camBasis.right, U = this.camBasis.up;
      c.gtx += (-R[0] * dx + U[0] * dy) * scale; c.gty += (-R[1] * dx + U[1] * dy) * scale; c.gtz += (-R[2] * dx + U[2] * dy) * scale;
      this.clampTarget(c); c.idle = 0; c.preset = '';
    }
    endDrag() {
      this.dragging = false;
      const now = performance.now();
      if (this.dragPan || now - (this.lastDragT || 0) > 90) { this.ivyaw = 0; this.ivpitch = 0; }
      const c = this.cams[this.mode]; c.idle = 0;
    }
    zoomAt(px, py, factor) {
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      const old = c.gdist, nd = clamp(old * factor, b.distMin, b.distMax);
      if (Math.abs(nd - old) < 1e-5) return;
      this.updateBasis(c, 0, this.t, true);
      const f = nd / old, asp = this.W / this.H, tf = Math.tan(FOV * Math.PI / 360);
      const nx = (px / this.W * 2 - 1) * asp * tf * old;
      const ny = (1 - py / this.H * 2) * tf * old;
      const R = this.camBasis.right, U = this.camBasis.up;
      c.gtx += (R[0] * nx + U[0] * ny) * (1 - f);
      c.gty += (R[1] * nx + U[1] * ny) * (1 - f);
      c.gtz += (R[2] * nx + U[2] * ny) * (1 - f);
      this.clampTarget(c); c.gdist = nd; c.idle = 0; c.preset = '';
    }
    keyOrbit(dyaw, dpitch) {
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      c.gyaw += dyaw; c.gpitch = clamp(c.gpitch + dpitch, b.pitchMin, b.pitchMax); c.idle = 0; c.preset = '';
    }
    keyZoom(factor) {
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      c.gdist = clamp(c.gdist * factor, b.distMin, b.distMax); c.idle = 0; c.preset = '';
    }
    setAuto(v) { this.auto = !!v; }
    updateBasis(c, errK, t, noShake) {
      const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      const ox = sy * cp, oy = sp, oz = cy * cp;
      let target = [c.tx, c.ty, c.tz];
      let eye = [c.tx + ox * c.dist, c.ty + oy * c.dist, c.tz + oz * c.dist];
      let forward = [-ox, -oy, -oz];
      let rl = Math.hypot(-forward[2], forward[0]) || 1;
      const right = [-forward[2] / rl, 0, forward[0] / rl];
      const up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
      if (errK > 0.001 && !noShake) {
        const sx = Math.sin(t * 91.0) * 0.026 * errK, sy2 = Math.cos(t * 73.0) * 0.018 * errK;
        eye = [eye[0] + right[0] * sx + up[0] * sy2, eye[1] + right[1] * sx + up[1] * sy2, eye[2] + right[2] * sx + up[2] * sy2];
        target = [target[0] + right[0] * sx + up[0] * sy2, target[1] + right[1] * sx + up[1] * sy2, target[2] + right[2] * sx + up[2] * sy2];
      }
      this.camBasis = { eye, target, forward, right, up, dist: c.dist };
      this.camPos = eye;
      const view = m4LookAt(eye, target, [0, 1, 0]);
      const proj = m4Perspective(FOV * Math.PI / 180, this.W / Math.max(1, this.H), 0.05, 90);
      this.vp = m4Mul(proj, view);
    }
    project(world) {
      const v = this.vp, x = world[0], y = world[1], z = world[2];
      const cx = v[0] * x + v[4] * y + v[8] * z + v[12];
      const cy = v[1] * x + v[5] * y + v[9] * z + v[13];
      const cz = v[2] * x + v[6] * y + v[10] * z + v[14];
      const cw = v[3] * x + v[7] * y + v[11] * z + v[15];
      if (cw <= 0.001) return { x: -9999, y: -9999, w: cw, visible: false };
      const nx = cx / cw, ny = cy / cw, nz = cz / cw;
      return { x: (nx * 0.5 + 0.5) * this.W, y: (1 - (ny * 0.5 + 0.5)) * this.H, w: cw, visible: nz > -1 && nz < 1 };
    }
    cameraInfo() {
      const c = this.cams[this.mode];
      const yaw = ((c.yaw * 180 / Math.PI) % 360 + 360) % 360, pitch = c.pitch * 180 / Math.PI;
      return { yaw, pitch, dist: c.dist, preset: c.preset, focus: this.focus, tx: c.tx, ty: c.ty, tz: c.tz };
    }

    /* ---------------- GL helpers ---------------- */
    bindAttr(loc, vbo, size, stride, offset) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    }
    use(p) { this.gl.useProgram(p.p); return p.u; }
    tex(unit, target) {
      const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, target.tex);
    }
    bindTarget(t) {
      const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
      gl.viewport(0, 0, t ? t.w : this.pixW, t ? t.h : this.pixH);
    }
    fullPass(prog) {
      const gl = this.gl; this.use(prog); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
      this.bindAttr(0, this.quad, 2, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    /* ---------------- frame ---------------- */
    frame(dt, t, sim, phase) {
      if (!this.ok) return;
      this.resize(false);
      this.t = t;
      const energy = phase ? (D.energyOf(phase) || .5) : .5;
      this.energy = energy;
      const c = this.cams[this.mode], b = VIEW_BASE[this.mode];
      c.idle = Math.min(100, c.idle + dt);
      if (!this.dragging && c.idle > 2.8 && this.auto && sim && sim.playing && !sim.film) { c.gyaw += 0.021 * dt; if (c.preset && c.preset !== 'focus') c.preset = ''; }
      if (!this.dragging) {
        const damp = Math.exp(-dt * 4.2);
        if (Math.abs(this.ivyaw) > 1e-4 || Math.abs(this.ivpitch) > 1e-4) {
          c.gyaw += this.ivyaw * dt; c.gpitch = clamp(c.gpitch + this.ivpitch * dt, b.pitchMin, b.pitchMax);
          this.ivyaw *= damp; this.ivpitch *= damp;
        }
      }
      const k = 1 - Math.exp(-dt * 8.5);
      c.yaw += (c.gyaw - c.yaw) * k; c.pitch += (c.gpitch - c.pitch) * k; c.dist += (c.gdist - c.dist) * k;
      c.tx += (c.gtx - c.tx) * k; c.ty += (c.gty - c.ty) * k; c.tz += (c.gtz - c.tz) * k;
      // error shake amount
      let errK = 0;
      for (const cc of CALLS) if (!cc.ok && t >= cc.t1 && t - cc.t1 < 0.58) errK = Math.max(errK, 1 - (t - cc.t1) / 0.58);
      this.updateBasis(c, errK, t, false);
      this.renderScene(t, sim || {}, phase, energy);
      this.post(t);
    }
    renderScene(t, sim, phase, energy) {
      const gl = this.gl, T = this.targets, mode = this.mode;
      if (this.quality < 0.66 && !this.perfCool) { /* keep rendering; auto quality handled below */ }
      // adaptive quality (not in headless deterministic stepping? still helpful)
      this.bindTarget(T.scene);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
      gl.clearColor(0.004, 0.010, 0.020, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      // background
      {
        const u = this.use(this.programs.bg);
        gl.uniform2f(u.uRes, this.pixW, this.pixH); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uEnergy, energy); gl.uniform1f(u.uMode, mode === 'chart' ? 1 : mode === 'formation' ? 2 : 0);
        this.bindAttr(0, this.quad, 2, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      // volumetric projection cone (behind the floor and the whale)
      if (mode === 'sonar') this.drawBeam(t, energy);
      // floor
      {
        const u = this.use(this.programs.floor);
        gl.uniformMatrix4fv(u.uVP, false, this.vp);
        gl.uniform1f(u.uTime, t); gl.uniform1f(u.uMode, mode === 'chart' ? 1 : mode === 'formation' ? 2 : 0);
        gl.uniform1f(u.uEnergy, 0.44 + 0.30 * energy);
        gl.uniform3f(u.uAccent, 0.24, 0.66, 0.96);
        if (u.uPodPos) gl.uniform2fv(u.uPodPos, this.floorPods.pos);
        if (u.uPodCol) gl.uniform3fv(u.uPodCol, this.floorPods.col);
        this.bindAttr(0, this.floorVBO, 2, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      if (mode === 'sonar') this.drawDome(t, energy);
      if (mode === 'sonar' || mode === 'formation') this.drawOrbits(t, mode, energy);
      this.drawDust(t, mode, energy);
      if (mode === 'sonar') this.drawSonarWhale(t, sim, energy);
      else if (mode === 'formation') this.drawFormation(t, sim, energy);
      if (mode === 'sonar' || mode === 'formation') {
        const m = mode === 'sonar' ? D.whaleMotion(t).center : [WORLD.formation.kun.pos[0], WORLD.formation.kun.pos[1] + 0.05, WORLD.formation.kun.pos[2]];
        this.drawSchool(t, m, energy, mode === 'sonar' ? 1.0 : 0.62);
      }
    }
    drawBeam(t, energy) {
      const gl = this.gl, P = this.programs.beam, u = this.use(P);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniformMatrix4fv(u.uVP, false, this.vp);
      gl.uniform1f(u.uTime, t); gl.uniform1f(u.uEnergy, energy); gl.uniform1f(u.uOpacity, 0.105);
      const b = this.beam, stride = 5 * 4;
      this.bindAttr(0, b.vbo, 3, stride, 0); this.bindAttr(1, b.vbo, 2, stride, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ibo); gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
    }
    drawSchool(t, center, energy, dim) {
      const gl = this.gl, P = this.programs.school, u = this.use(P);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      const comp = D.compactionEnv(t) || 0;
      gl.uniformMatrix4fv(u.uVP, false, this.vp);
      gl.uniform3f(u.uCenter, center[0], center[1], center[2]);
      gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPointScale, this.pixH * 0.0094);
      gl.uniform1f(u.uDim, (dim == null ? 1 : dim) * 1.0); gl.uniform1f(u.uEnergy, energy); gl.uniform1f(u.uComp, comp);
      this.bindAttr(0, this.school.vbo, 2, 0, 0);
      gl.drawArrays(gl.POINTS, 0, this.school.count);
    }
    drawDome(t, energy) {
      const gl = this.gl, P = this.programs.line, u = this.use(P);
      gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uModel, false, m4Ident());
      gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPhase, 0); gl.uniform1f(u.uAnimate, 0); gl.uniform1f(u.uOpacity, 0.52 + 0.16 * clamp(energy, 0, 1.4)); gl.uniform1f(u.uPulse, 0.18);
      gl.uniform3f(u.uColorMul, 1, 1, 1);
      this.bindAttr(0, this.domeLines.vbo, 3, 44, 0);
      this.bindAttr(1, this.domeLines.vbo, 4, 44, 12);
      this.bindAttr(2, this.domeLines.vbo, 3, 44, 28);
      this.bindAttr(3, this.domeLines.vbo, 1, 44, 40);
      gl.drawArrays(gl.LINES, 0, this.domeLines.count);
    }
    drawRing(t, opt) {
      const gl = this.gl, P = this.programs.ribbon, u = this.use(P);
      let M = m4Translate(opt.pos[0], opt.pos[1], opt.pos[2]);
      M = m4Mul(M, m4RotY(opt.rotY || 0)); M = m4Mul(M, m4RotX(opt.tiltX || 0)); M = m4Mul(M, m4RotZ(opt.tiltZ || 0)); M = m4Mul(M, m4Scale(opt.radius));
      gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uModel, false, M);
      gl.uniform3f(u.uColorA, opt.a[0], opt.a[1], opt.a[2]); gl.uniform3f(u.uColorB, opt.b[0], opt.b[1], opt.b[2]);
      gl.uniform1f(u.uTime, t); gl.uniform1f(u.uOpacity, opt.opacity);
      const r = this.ring;
      this.bindAttr(0, r.vbo, 3, 0, 0); this.bindAttr(1, r.vboU, 1, 0, 0); this.bindAttr(2, r.vboS, 1, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.ibo); gl.drawElements(gl.TRIANGLES, r.count, gl.UNSIGNED_SHORT, 0);
    }
    drawOrbits(t, mode, energy) {
      const gl = this.gl; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      if (mode === 'sonar') {
        this.drawRing(t, { pos: [0, -0.12, 0], radius: 2.30, rotY: t * 0.10 + 0.4, tiltX: 1.05 + 0.12 * Math.sin(t * 0.11), tiltZ: 0.55, a: [0.30, 0.82, 1.0], b: [0.64, 0.50, 1.0], opacity: 0.42 + 0.08 * clamp(energy, 0, 1.4) });
        this.drawRing(t, { pos: [0, -0.06, 0], radius: 2.44, rotY: -t * 0.075 + 1.4, tiltX: -0.72, tiltZ: -0.42, a: [0.62, 0.50, 1.0], b: [0.24, 0.78, 1.0], opacity: 0.27 });
        this.drawRing(t, { pos: [0, FLOOR_Y + 0.035, 0], radius: 2.86, rotY: t * 0.02, tiltX: Math.PI / 2, tiltZ: 0, a: [0.22, 0.62, 0.95], b: [0.50, 0.42, 0.92], opacity: 0.19 });
        this.drawRing(t, { pos: [0, 0.52, 0], radius: 2.18, rotY: -t * 0.035 + 0.6, tiltX: 1.42, tiltZ: 0.08, a: [0.24, 0.66, 0.98], b: [0.62, 0.42, 0.95], opacity: 0.14 });
      } else {
        this.drawRing(t, { pos: [0, FLOOR_Y + 0.03, 0], radius: 3.44, rotY: t * 0.02, tiltX: Math.PI / 2, tiltZ: 0, a: [0.20, 0.58, 0.92], b: [0.48, 0.40, 0.90], opacity: 0.22 });
      }
    }
    drawDust(t, mode, energy) {
      const gl = this.gl, u = this.use(this.programs.dust);
      gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniform1f(u.uTime, t);
      gl.uniform1f(u.uPointScale, this.pixH * 0.0105); gl.uniform1f(u.uDim, mode === 'chart' ? 0.85 : 1.0);
      this.bindAttr(0, this.dust.vbo, 3, 20, 0); this.bindAttr(1, this.dust.vbo, 2, 20, 12);
      gl.drawArrays(gl.POINTS, 0, this.dust.count);
    }
    whaleModel(center, yaw, pitch, roll, scale) {
      let M = m4Translate(center[0], center[1], center[2]);
      M = m4Mul(M, m4RotY(yaw)); M = m4Mul(M, m4RotX(pitch)); M = m4Mul(M, m4RotZ(roll)); M = m4Mul(M, m4Scale(scale));
      return M;
    }
    whalePose(t, o) {
      const c = o.center, phase = o.phase || 0;
      const bob = 0.042 * Math.sin(t * 0.46 + phase * 0.3 + 0.4);
      const wig = o.wiggle == null ? 0.055 : o.wiggle;
      const yaw = o.yaw + wig * Math.sin(t * 0.175 + phase + 0.6);
      const pitch = (o.pitch || 0) + 0.028 * Math.sin(t * 0.155 + phase + 1.1);
      const roll = (o.roll || 0) + 0.042 * Math.sin(t * 0.125 + phase + 0.5);
      const lift = o.lift || 0;
      const sc = o.scale * (o.scaleMul == null ? 1 : o.scaleMul);
      const ctr = [c[0] + 0.022 * Math.sin(t * 0.10 + phase), c[1] + bob + lift, c[2] + 0.036 * Math.sin(t * 0.085 + phase + 1.0)];
      const M = this.whaleModel(ctr, yaw, pitch, roll, sc);
      return { M: M, center: ctr, phase: phase, scale: sc, t: t };
    }
    whaleAnchorWorld(pose, spec) {
      if (!pose || !spec) return null;
      const p = bodyPoint(spec.u, spec.th);
      const d = deformBodyLocal(p, spec.u, pose.t, pose.phase);
      const M = pose.M;
      return [M[0] * d[0] + M[4] * d[1] + M[8] * d[2] + M[12], M[1] * d[0] + M[5] * d[1] + M[9] * d[2] + M[13], M[2] * d[0] + M[6] * d[1] + M[10] * d[2] + M[14]];
    }
    /* v6 public surface API: overlay uses the exact same matrices + deformation as the rendered whale. */
    surfaceWorld(mode, whaleId, which) {
      const pose = mode === 'sonar' ? this.sonarPose : (this.podPoses && this.podPoses[whaleId]);
      if (!pose) return null;
      let spec = null;
      if (typeof which === 'string') spec = ANCHOR_SPEC[which] || null;
      else if (which && typeof which.u === 'number') spec = which;
      return this.whaleAnchorWorld(pose, spec);
    }
    anchorUniforms(pose, anchors) {
      const P = new Float32Array(24), C = new Float32Array(24), I = new Float32Array(8);
      let n = 0;
      for (const a of (anchors || [])) {
        if (n >= 8) break;
        const spec = ANCHOR_SPEC[a.id] || a.spec; if (!spec) continue;
        const p = bodyPoint(spec.u, spec.th);
        const d = deformBodyLocal(p, spec.u, pose.t, pose.phase);
        P[n * 3] = d[0]; P[n * 3 + 1] = d[1]; P[n * 3 + 2] = d[2];
        const col = a.color || [0.35, 0.82, 1.0];
        C[n * 3] = col[0]; C[n * 3 + 1] = col[1]; C[n * 3 + 2] = col[2];
        I[n] = a.i == null ? 0.2 : a.i;
        n++;
      }
      return { P: P, C: C, I: I, n: n };
    }
    sonarAnchorSignals(t) {
      const st = D.getState(), out = [];
      const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
      const rgb01 = rgb => [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
      const MINT = [0.32, 0.96, 0.78], RED = [1.0, 0.42, 0.56], AMBER = [1.0, 0.75, 0.40], CYAN = [0.35, 0.82, 1.0];
      const gate = st.approval && (st.approval.status === 'pending' || (st.approval.decidedT && t - st.approval.decidedT < 1.9)) ? st.approval : null;
      D.SUB_IDS.forEach((id, idx) => {
        let col = rgb01(AGENTS[id].rgb), I = t < AGENTS[id].spawn ? 0.05 : 0.30 + 0.08 * Math.sin(t * 1.15 + idx * 1.7);
        for (const c of CALLS) {
          if (c.agent !== id) continue;
          const d0 = t - c.t0, d1 = t - c.t1, fc = rgb01(FAM[c.fam].rgb);
          if (d0 >= -0.04 && d1 < 0) {
            if (d0 < 0.38) { const k = clamp(d0 / 0.34, 0, 1); I = Math.max(I, 0.28 + 1.65 * k); col = mix3(col, fc, k); }
            else if (d0 < 0.68) { const arr = Math.exp(-Math.pow((d0 - 0.38) / 0.07, 2)); I = Math.max(I, 0.95 + 0.9 * arr + 0.25 * Math.sin(d0 * 24)); col = fc; }
            else { I = Math.max(I, 0.62 + 0.18 * Math.sin(t * 5.2 + idx)); col = fc; }
          }
          if (d1 >= 0 && d1 < 1.05) {
            const k = 1 - d1 / 1.05, er = c.ok ? MINT : RED;
            I = Math.max(I, 0.30 + 1.35 * k); col = mix3(col, er, Math.min(1, k * 1.8));
          }
        }
        if (gate && gate.agent === id) {
          if (gate.status === 'pending') { col = AMBER; I = Math.max(I, 1.0 + 0.32 * Math.sin(t * 3.4)); }
          else { const k = clamp(1 - (t - gate.decidedT) / 1.9, 0, 1); col = gate.status === 'allow' ? MINT : RED; I = Math.max(I, 0.35 + 1.25 * k); }
        }
        out.push({ id: id, color: col, i: clamp(I, 0, 2.4) });
      });
      let hcol = [0.30, 0.74, 1.0], hI = 0.07 + 0.025 * Math.sin(t * 0.9);
      for (const c of CALLS) {
        const d1 = t - c.t1;
        if (d1 >= -0.02 && d1 < 1.4) {
          const k = clamp(1 - d1 / 1.4, 0, 1), arr = Math.exp(-Math.pow((d1 - 0.62) / 0.12, 2));
          const er = c.ok ? MINT : RED;
          hI = Math.max(hI, 0.25 + 1.9 * k + 1.1 * arr); hcol = mix3(hcol, er, clamp(0.5 + 1.2 * k, 0, 1));
        }
      }
      for (let i = 0; i < 4; i++) {
        const d = t - (113.2 + i * 0.24);
        if (d >= -0.02 && d < 0.7) { const k = 1 - clamp(d / 0.7, 0, 1); hI = Math.max(hI, 0.3 + 1.35 * k); hcol = mix3(hcol, MINT, 0.55 + 0.45 * k); }
      }
      const wv = (t - 114.05) / 1.7;
      if (wv > 0 && wv < 1) { hI = Math.max(hI, 0.5 + 1.2 * (1 - wv)); hcol = mix3(hcol, MINT, 0.8); }
      out.push({ id: 'heart', color: hcol, i: clamp(hI, 0, 2.6) });
      let rcol = CYAN, rI = 0.13 + 0.05 * Math.sin(t * 0.85 + 0.8);
      for (const c of CALLS) {
        const d0 = t - c.t0, d1 = t - c.t1, fc = rgb01(FAM[c.fam].rgb);
        if (d0 >= 0 && d1 < 0) {
          const arr = Math.exp(-Math.pow((d0 - 0.64) / 0.09, 2)), em = Math.exp(-Math.pow((d0 - 0.95) / 0.30, 2));
          rI = Math.max(rI, 0.45 + 1.9 * arr + 0.65 * em + 0.16 * Math.sin(t * 6.4));
          rcol = mix3(rcol, fc, clamp(0.35 + d0 * 3.0, 0, 1));
        }
      }
      out.push({ id: 'relay', color: rcol, i: clamp(rI, 0, 2.6) });
      return out;
    }
    drawWhale(t, o) {
      const gl = this.gl, phase = o.phase || 0;
      const pose = this.whalePose(t, o); this._lastPose = pose;
      const M = pose.M;
      const tint = o.tint || [0.40, 0.84, 1.0];
      const dim = (o.dim == null ? 1 : o.dim) * (0.92 + 0.10 * clamp(this.energy, 0, 1.4));
      const alpha = o.alpha == null ? 1 : o.alpha;
      const W = this.whale;
      const anc = this.anchorUniforms(pose, o.anchors);
      // --- shell: back faces then front faces, premultiplied
      {
        const u = this.use(this.programs.mesh);
        gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uModel, false, M);
        gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPhase, phase); gl.uniform3f(u.uCamPos, this.camPos[0], this.camPos[1], this.camPos[2]);
        gl.uniform3f(u.uTint, tint[0], tint[1], tint[2]); gl.uniform1f(u.uDim, dim); gl.uniform1f(u.uAlpha, alpha);
        if (u.uAnchP) { gl.uniform3fv(u.uAnchP, anc.P); gl.uniform3fv(u.uAnchC, anc.C); gl.uniform1fv(u.uAnchI, anc.I); }
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE);
        const stride = 13 * 4;
        this.bindAttr(0, W.vbo, 3, stride, 0); this.bindAttr(1, W.vbo, 3, stride, 12);
        this.bindAttr(2, W.vbo, 4, stride, 24); this.bindAttr(3, W.vbo, 3, stride, 40);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, W.ibo);
        gl.cullFace(gl.FRONT); gl.drawElements(gl.TRIANGLES, W.count, gl.UNSIGNED_INT, 0);
        gl.cullFace(gl.BACK); gl.drawElements(gl.TRIANGLES, W.count, gl.UNSIGNED_INT, 0);
        gl.disable(gl.CULL_FACE);
      }
      // --- internal skeleton / meridians (additive)
      gl.blendFunc(gl.ONE, gl.ONE);
      {
        const u = this.use(this.programs.line);
        gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uModel, false, M);
        gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPhase, phase); gl.uniform1f(u.uAnimate, 1);
        gl.uniform3f(u.uColorMul, tint[0], tint[1], tint[2]); gl.uniform1f(u.uOpacity, dim * alpha * 0.72); gl.uniform1f(u.uPulse, 1.0);
        const L = this.whaleLines, stride = 44;
        this.bindAttr(0, L.vbo, 3, stride, 0); this.bindAttr(1, L.vbo, 4, stride, 12);
        this.bindAttr(2, L.vbo, 3, stride, 28); this.bindAttr(3, L.vbo, 1, stride, 40);
        gl.drawArrays(gl.LINES, 0, L.count);
      }
      // --- surface stars (near an anchor they ignite in the anchor's color)
      {
        const u = this.use(this.programs.star);
        gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uModel, false, M);
        gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPhase, phase); gl.uniform1f(u.uDim, dim * alpha * 0.82);
        gl.uniform1f(u.uPointScale, this.pixH * 0.0082); gl.uniform3f(u.uTint, tint[0], tint[1], tint[2]);
        if (u.uAnchP) { gl.uniform3fv(u.uAnchP, anc.P); gl.uniform3fv(u.uAnchC, anc.C); gl.uniform1fv(u.uAnchI, anc.I); }
        const S = this.stars, stride = 48;
        this.bindAttr(0, S.vbo, 3, stride, 0); this.bindAttr(1, S.vbo, 4, stride, 12);
        this.bindAttr(2, S.vbo, 3, stride, 28); this.bindAttr(3, S.vbo, 2, stride, 40);
        gl.drawArrays(gl.POINTS, 0, S.count);
      }
      // --- anchor sparks: real point particles lifting off the skin where signals land
      {
        const u = this.use(this.programs.spark);
        gl.uniformMatrix4fv(u.uVP, false, this.vp);
        gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPointScale, this.pixH * 0.0088); gl.uniform1f(u.uDim, dim * alpha * 0.9);
        gl.uniform3fv(u.uAnchP, anc.P); gl.uniform3fv(u.uAnchC, anc.C); gl.uniform1fv(u.uAnchI, anc.I);
        const S = this.sparks, stride = 20;
        this.bindAttr(0, S.vbo, 1, stride, 0); this.bindAttr(1, S.vbo, 4, stride, 4);
        gl.drawArrays(gl.POINTS, 0, S.count);
      }
      // --- wake
      {
        const u = this.use(this.programs.wake);
        gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uModel, false, M);
        gl.uniform1f(u.uTime, t); gl.uniform1f(u.uPhase, phase); gl.uniform1f(u.uDim, dim * alpha * 0.40);
        gl.uniform1f(u.uPointScale, this.pixH * 0.0088); gl.uniform3f(u.uTint, tint[0], tint[1], tint[2]);
        this.bindAttr(0, this.wake.vbo, 2, 0, 0);
        gl.drawArrays(gl.POINTS, 0, this.wake.count);
      }
    }
    drawSonarWhale(t, sim, energy) {
      const comp = D.compactionEnv(t) || 0;
      let dim = 1.0;
      if (this.focus) dim = this.focus === 'kun' ? 1.10 : 0.62;
      if (sim && sim.hoverAgent === 'kun') dim *= 1.08;
      const m = D.whaleMotion(t);
      this.drawWhale(t, {
        center: m.center, yaw: m.yaw, pitch: m.pitch, roll: m.roll + 0.07 * comp, scale: 1.0, phase: 0.0,
        tint: [0.22, 0.80, 1.0], dim: dim, alpha: 1, lift: 0.38 * comp, scaleMul: 1 + 0.035 * comp, wiggle: 0.03,
        anchors: this.sonarAnchorSignals(t),
      });
      this.sonarPose = this._lastPose;
    }
    drawFormation(t, sim, energy) {
      const order = ['auditor', 'scribe', 'surveyor', 'architect', 'builder', 'kun'];
      const st = D.getState();
      let latest = null; for (const c of CALLS) if (t >= c.t0 - 0.05 && t < c.t1 + 0.6 && (!latest || c.t0 > latest.t0)) latest = c;
      for (const id of order) {
        const a = AGENTS[id], fw = WORLD.formation[id];
        if (t < a.spawn) continue;
        const born = clamp((t - a.spawn) / 0.9, 0, 1);
        let dim = 1.0;
        if (this.focus) dim = this.focus === id ? 1.18 : 0.42;
        if (sim && sim.hoverAgent === id) dim = Math.max(dim, 1.15);
        const tint = id === 'kun' ? [0.22, 0.80, 1.0] : a.rgb.map(v => clamp(v / 255 * 0.90 + 0.05, 0, 1));
        const anchors = [];
        const rgb01 = rgb => [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
        if (id === 'kun') {
          D.SUB_IDS.forEach((sid, k) => {
            let I = t < AGENTS[sid].spawn ? 0.04 : 0.30 + 0.07 * Math.sin(t * 1.2 + k * 1.6);
            if (this.focus === sid || this.focus === 'kun') I += 0.14;
            if (latest && latest.agent === sid && t >= latest.t0 - 0.05 && t < latest.t1 + 0.3) I = Math.max(I, 1.15 + 0.32 * Math.sin(t * 5.6 + k));
            anchors.push({ id: sid, color: rgb01(AGENTS[sid].rgb), i: I });
          });
        } else {
          let I = 0.34 + 0.08 * Math.sin(t * 1.3 + fw.phase);
          const age = t - a.spawn; if (age >= 0 && age < 1.3) I = Math.max(I, 0.5 + 1.3 * (1 - age / 1.3));
          if (latest && latest.agent === id && t >= latest.t0 - 0.05 && t < latest.t1 + 0.4) I = Math.max(I, 1.1 + 0.28 * Math.sin(t * 5.5));
          if (this.focus === id) I += 0.32;
          anchors.push({ id: id, color: rgb01(AGENTS[id].rgb), i: I });
        }
        this.drawWhale(t, {
          center: fw.pos, yaw: fw.heading, pitch: 0.0, roll: 0.02 + (id === 'kun' ? 0.06 * (D.compactionEnv(t) || 0) : 0), scale: fw.scale * (0.82 + 0.18 * born), phase: fw.phase,
          tint: tint, dim: dim, alpha: born, lift: (id === 'kun' ? 0.30 : 0.10) * (D.compactionEnv(t) || 0), scaleMul: id === 'kun' ? 1 + 0.03 * (D.compactionEnv(t) || 0) : 1,
          anchors: anchors,
        });
        this.podPoses[id] = this._lastPose;
      }
    }
    post(t) {
      const gl = this.gl, T = this.targets;
      // bright
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
      this.bindTarget(T.b1);
      let u = this.use(this.programs.bright);
      this.tex(0, T.scene); gl.uniform1i(u.uTex, 0);
      this.bindAttr(0, this.quad, 2, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
      // blur passes
      u = this.use(this.programs.blur);
      const passes = [
        [T.b1, T.b2, 1.0 / T.b1.w, 0], [T.b2, T.b1, 0, 1.0 / T.b1.h],
        [T.b1, T.b2, 2.2 / T.b1.w, 0], [T.b2, T.b1, 0, 2.2 / T.b1.h],
      ];
      for (const ps of passes) {
        this.bindTarget(ps[1]); u = this.use(this.programs.blur);
        this.tex(0, ps[0]); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uDir, ps[2], ps[3]);
        this.bindAttr(0, this.quad, 2, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      // composite to canvas
      this.bindTarget(null);
      u = this.use(this.programs.composite);
      this.tex(0, T.scene); this.tex(1, T.b1);
      gl.uniform1i(u.uScene, 0); gl.uniform1i(u.uBloom, 1);
      gl.uniform2f(u.uRes, this.W, this.H); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uBloomAmt, 0.66);
      this.bindAttr(0, this.quad, 2, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    /* v6: hit-test against the same pose matrix that drew the whale, so skin anchors and body clicks agree. */
    hitWhalePose(pose, x, y) {
      if (!pose) return false;
      const pt = (u, th) => { const w = this.whaleAnchorWorld(pose, { u: u, th: th }); return w ? this.project(w) : null; };
      const P0 = pt(0.985, 0.0), P1 = pt(0.055, 0.0), PT = pt(0.58, 0.0), PB = pt(0.58, Math.PI);
      if (!P0 || !P1 || !PT || !PB || !P0.visible || !P1.visible || !PT.visible || !PB.visible) return false;
      const dx = P0.x - P1.x, dy = P0.y - P1.y, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const halfH = Math.hypot(PT.x - PB.x, PT.y - PB.y) / 2;
      const cx = (P0.x + P1.x) / 2, cy = (P0.y + P1.y) / 2;
      const along = (x - cx) * ux + (y - cy) * uy, across = -(x - cx) * uy + (y - cy) * ux;
      const a = Math.max(len * 0.58 + 20, halfH * 1.10 + 14), b = Math.max(len * 0.25 + 14, halfH * 1.22 + 16);
      return (along * along) / (a * a) + (across * across) / (b * b) <= 1;
    }
    hitWhale(x, y) {
      if (this.mode === 'sonar') {
        if (this.hitWhalePose(this.sonarPose, x, y)) return 'kun';
        const ctr = D.whaleMotion(this.t).center, p = this.project(ctr);
        const pr = this.project([ctr[0] + 1.35, ctr[1], ctr[2]]), pl = this.project([ctr[0] - 1.45, ctr[1], ctr[2]]);
        const rx = Math.max(72, Math.abs(pr.x - pl.x) * 0.52), ry = Math.max(46, rx * 0.46);
        const dx = (x - p.x) / rx, dy = (y - (p.y + 12)) / ry;
        return dx * dx + dy * dy <= 1 ? 'kun' : null;
      }
      if (this.mode === 'formation') {
        let best = null, bd = 1e9;
        for (const id of AGENT_IDS) {
          if (this.t < AGENTS[id].spawn) continue;
          const fw = WORLD.formation[id], p = this.project(fw.pos);
          if (this.podPoses[id] && this.hitWhalePose(this.podPoses[id], x, y)) {
            const d = Math.hypot(x - p.x, y - p.y);
            if (d < bd) { bd = d; best = id; }
          }
        }
        if (best) return best;
        for (const id of AGENT_IDS) {
          if (this.t < AGENTS[id].spawn) continue;
          const fw = WORLD.formation[id], p = this.project(fw.pos);
          const r = Math.max(42, 132 * fw.scale * (5.2 / Math.max(2, this.cams.formation.dist)));
          const d = Math.hypot(x - p.x, (y - p.y) * 1.5);
          if (d < r && d < bd) { bd = d; best = id; }
        }
        return best;
      }
      return null;
    }
    hitSonarNode(x, y) {
      if (this.mode !== 'sonar') return null;
      let best = null, bd = 34;
      for (const id of D.SUB_IDS) {
        if (this.t < AGENTS[id].spawn) continue;
        const p = this.project(D.agentWorldAt(id, this.t)); if (!p.visible) continue;
        const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = id; }
      }
      return best;
    }
  }

  function buildStarCount() {
    // 4400 body + 4*310 fluke + 4*190 fins + 2*90 dorsal
    return 3400 + 4 * 210 + 4 * 140 + 2 * 60;
  }

  window.EchoGL = EchoGL;
})();

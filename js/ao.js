'use strict';
/* Dune Crushers - baked ambient occlusion. Nothing here runs per frame except a few numbers for the trucks.
   1. Volume: each vehicle and prop is turned into a small 3D grid; every cell stores how much open space surrounds
      it. Surfaces look up their cell, so seams, wheel wells and undersides darken without any extra geometry.
   2. Map: one top-down picture of the whole desert, dark in dips and around the feet of rocks and arches.
   3. Contacts: soft dark patches where trucks (moving) and loose objects (until they are hit) meet the ground. */

const AO = {
  X: 32, Y: 28, Z: 48, COLS: 4, ROWS: 4, slots: {}, used: 0,
  tex: { value: null }, on: { value: 1 },
  map: { value: null }, mapB: { value: new THREE.Vector4() },
  cars: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, lift: { value: new Float32Array(8) },

  init() {
    const w = this.X * this.COLS, d = this.Z * this.ROWS; this.data = new Uint8Array(w * this.Y * d).fill(255);
    const t = this.tex.value = new THREE.Data3DTexture(this.data, w, this.Y, d);
    t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    this.slots.none = { i: this.COLS * this.ROWS - 1, min: [0, 0, 0], size: [1, 1, 1], off: 0, open: true };      // stays fully lit
  },
  /* Bake `geos` once under `name`, then give each of them lookup coordinates. `solid(x, y, z)` adds extra blockers. */
  bind(name, geos, o = {}) {
    if (!this.tex.value) this.init();
    const s = this.slots[name] || (this.slots[name] = this.bake(geos, o)), W = this.X * this.COLS, D = this.Z * this.ROWS, dim = [this.X, this.Y, this.Z], org = [(s.i % this.COLS) * this.X, 0, (s.i / this.COLS | 0) * this.Z], tot = [W, this.Y, D];
    for (const g of geos) {
      const P = g.attributes.position, N = g.attributes.normal, A = new Float32Array(P.count * 3);
      for (let k = 0; k < P.count; k++) for (let c = 0; c < 3; c++) {
        const p = s.open ? .5 : (P.array[k * 3 + c] + N.array[k * 3 + c] * s.off - s.min[c]) / s.size[c];
        A[k * 3 + c] = (org[c] + .5 + clamp(p, 0, 1) * (dim[c] - 1)) / tot[c];
      }
      g.setAttribute('aAO', new THREE.BufferAttribute(A, 3));
    }
  },
  bake(geos, o) {
    const { X, Y, Z } = this, n = [X, Y, Z], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const g of geos) { const a = g.attributes.position.array; for (let k = 0; k < a.length; k++) { const c = k % 3; if (a[k] < lo[c]) lo[c] = a[k]; if (a[k] > hi[c]) hi[c] = a[k]; } }
    if (o.min) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], o.min[c]); hi[c] = Math.max(hi[c], o.max[c]); }
    const size = [], vox = []; for (let c = 0; c < 3; c++) { const pad = (hi[c] - lo[c]) * .08; lo[c] -= pad; size[c] = hi[c] + pad - lo[c]; vox[c] = size[c] / (n[c] - 1); }
    const cell = Math.max(...vox), full = new Uint8Array(X * Y * Z), at = (i, j, k) => (k * Y + j) * X + i, mark = (x, y, z) => { full[at(Math.round((x - lo[0]) / vox[0]), Math.round((y - lo[1]) / vox[1]), Math.round((z - lo[2]) / vox[2]))] = 1; };
    for (const g of geos) {
      const a = g.attributes.position.array, ix = g.index ? g.index.array : null, count = ix ? ix.length : a.length / 3, v = q => (ix ? ix[q] : q) * 3, h = Math.min(...vox) * .7;
      for (let q = 0; q < count; q += 3) {
        const A = v(q), B = v(q + 1), C = v(q + 2), e = (p, r) => Math.hypot(a[p] - a[r], a[p + 1] - a[r + 1], a[p + 2] - a[r + 2]), m = Math.min(120, Math.ceil(Math.max(e(A, B), e(B, C), e(C, A)) / h) || 1);
        for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) { const s = i / m, t = j / m, r = 1 - s - t; mark(a[A] * r + a[B] * s + a[C] * t, a[A + 1] * r + a[B + 1] * s + a[C + 1] * t, a[A + 2] * r + a[B + 2] * s + a[C + 2] * t); }
      }
    }
    const floor = o.floor === undefined ? -1e9 : o.floor;
    if (o.solid) for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) if (o.solid(lo[0] + i * vox[0], lo[1] + j * vox[1], lo[2] + k * vox[2])) full[at(i, j, k)] = 1;
    // Only cells next to a surface are ever looked up
    const need = new Uint8Array(full.length);
    for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) if (full[at(i, j, k)]) for (let c = Math.max(0, k - 3); c <= Math.min(Z - 1, k + 3); c++) for (let b = Math.max(0, j - 3); b <= Math.min(Y - 1, j + 3); b++) for (let a = Math.max(0, i - 3); a <= Math.min(X - 1, i + 3); a++) need[at(a, b, c)] = 1;
    const dirs = [], R = 26, reach = 6; for (let q = 0; q < R; q++) { const y = 1 - (q + .5) / R * 2, r = Math.sqrt(1 - y * y), f = q * 2.39996; dirs.push([Math.cos(f) * r * cell / vox[0], y * cell / vox[1], Math.sin(f) * r * cell / vox[2]]); }
    const slot = this.used++, ox = (slot % this.COLS) * X, oz = (slot / this.COLS | 0) * Z, W = X * this.COLS, fj = (floor - lo[1]) / vox[1];
    for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
      if (!need[at(i, j, k)]) continue; let occ = 0;
      for (const d of dirs) for (let t = 1; t <= reach; t++) {
        const a = Math.round(i + d[0] * t), b = j + d[1] * t, c = Math.round(k + d[2] * t);
        if (b < fj) { occ += (1 - (t - 1) / reach) * .8; break; }
        const bj = Math.round(b); if (a < 0 || bj < 0 || c < 0 || a >= X || bj >= Y || c >= Z) break;
        if (full[at(a, bj, c)]) { occ += 1 - (t - 1) / reach; break; }
      }
      this.data[((oz + k) * Y + j) * W + ox + i] = 255 * (1 - occ / R);
    }
    this.tex.value.needsUpdate = true;
    return { i: slot, min: lo, size, off: cell * 1.5 };
  },

  /* Top-down map. `H` is the terrain height grid; blobs are [x, z, radius, strength]. */
  bakeMap(b, H, W, D, blobs) {
    const S = 1024, out = new Uint8Array(S * S), cav = new Float32Array(W * D), tmp = new Float32Array(W * D), r = 5;
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { let s = 0; for (let q = -r; q <= r; q++) s += H[j * W + clamp(i + q, 0, W - 1)]; tmp[j * W + i] = s / (2 * r + 1); }
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { let s = 0; for (let q = -r; q <= r; q++) s += tmp[clamp(j + q, 0, D - 1) * W + i]; cav[j * W + i] = clamp((s / (2 * r + 1) - H[j * W + i]) / 4.5, 0, 1); }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / (S - 1) * (W - 1), v = y / (S - 1) * (D - 1), i = Math.min(W - 2, u | 0), j = Math.min(D - 2, v | 0), a = u - i, c = v - j, k = j * W + i;
      out[y * S + x] = 255 * (1 - .6 * lerp(lerp(cav[k], cav[k + 1], a), lerp(cav[k + W], cav[k + W + 1], a), c));
    }
    const sx = S / (b.x1 - b.x0), sz = S / (b.z1 - b.z0);
    for (const [bx, bz, rad, str] of blobs) {
      const R = rad * 1.7 + 1.2, x0 = Math.max(0, (bx - R - b.x0) * sx | 0), x1 = Math.min(S - 1, Math.ceil((bx + R - b.x0) * sx)), y0 = Math.max(0, (bz - R - b.z0) * sz | 0), y1 = Math.min(S - 1, Math.ceil((bz + R - b.z0) * sz));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const q = Math.hypot((x + .5) / sx + b.x0 - bx, (y + .5) / sz + b.z0 - bz); out[y * S + x] *= 1 - str * (1 - sstep(rad * .7, R, q)); }
    }
    const t = new THREE.DataTexture(out, S, S, THREE.RedFormat); t.unpackAlignment = 1; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    this.map.value = t; this.mapB.value.set(b.x0, b.z0, 1 / (b.x1 - b.x0), 1 / (b.z1 - b.z0));
    return t;
  },
  track(i, v, show) {
    this.cars.value[i].set(v.x, v.z, Math.sin(v.yaw), Math.cos(v.yaw));
    const up = v.y - (v.gp[0] + v.gp[1] + v.gp[2] + v.gp[3]) / 4; this.lift.value[i] = show ? clamp(1 - up / 1.8, 0, 1) : 0;
  }
};

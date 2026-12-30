'use strict';
/* Dune Crushers - world: helpers, track definitions, terrain, props and pick-ups. */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapAngle = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(ix, iz), hash2(ix + 1, iz), fx), lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), fx), fz);
}
const fbm = (x, z) => vnoise(x, z) * .55 + vnoise(x * 2.1 + 17, z * 2.1 + 5) * .3 + vnoise(x * 4.3 + 41, z * 4.3 + 23) * .15;

/* Collects coloured parts into one vertex-coloured geometry, so a whole prop is a single draw call. */
/* How each named colour behaves in the light: [roughness, metalness]. Anything unlisted is semi-matte paint.
   A negative second number means light passes through instead: -.3 dense flesh or bone ... -1 thin leaf or cloth. */
const SURF = {
  '#16202a': [.03, .55], '#26211f': [.7, 0], '#8f8a86': [.34, .85], '#d9d6d2': [.1, 1],                    // glass, black trim, steel, chrome
  '#1a1716': [.85, 0], '#f4ead6': [.5, -.4], '#e2d3b4': [.6, -.3], '#f1e8d4': [.5, -.35], '#ece2cb': [.45, 0], '#fbf4e2': [.5, -.35], '#d9c7a0': [.6, 0], '#8a6f48': [.6, 0],
  '#2a2f36': [.12, .4], '#cfc8bb': [.3, .8], '#211d1b': [.9, 0], '#8a4a28': [.97, 0],                       // wrecks: glass, bumpers, tyres, rust
  '#ffa800': [.2, 1], '#ffd040': [.12, 1], '#d98a10': [.3, 1], '#18b6d9': [.16, .5], '#f2fbff': [.2, .2], '#0f86a3': [.2, .5], '#d8d8d8': [.15, 1],
  '#d42a17': [.34, .1], '#3a1410': [.5, .3], '#ffd23a': [.4, 0], '#b98144': [.72, 0], '#8a5a2b': [.8, 0], '#4f8a45': [.52, -.55], '#3f7439': [.55, -.5],
  '#4f8a3a': [.5, -1], '#3c7432': [.5, -.95], '#8d8a4a': [.8, -.9], '#6f7440': [.8, -.85],                  // palm fronds, scrub
  '#c98d62': [.5, -.5], '#fffffe': [.8, -.9], '#f3ead3': [.6, -.4], '#e9dfc6': [.6, -.4], '#dccfb0': [.6, -.35]   // skin, flags, giant ribs
};
class Parts {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; }
  add(geo, color, o = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(o.x || 0, o.y || 0, o.z || 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0)),
      new THREE.Vector3(o.sx || o.s || 1, o.sy || o.s || 1, o.sz || o.s || 1));
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const P = g.attributes.position, N = g.attributes.normal, v = new THREE.Vector3();
    const sf = SURF[color] || [.42, .05];
    const fixed = typeof color === 'function' ? null : new THREE.Color(color);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      this.p.push(v.x, v.y, v.z); this.f.push(sf[0], sf[1]);
      const c = fixed || color(v);
      this.c.push(c.r, c.g, c.b);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      this.n.push(v.x, v.y, v.z);
    }
    return this;
  }
  box(w, h, d, color, o) { return this.add(new THREE.BoxGeometry(w, h, d), color, o); }
  cyl(rt, rb, h, color, o, seg = 10) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, o); }
  /* Hand-placed occlusion for simple scenery: f(x, y, z) -> 0 dark .. 1 open. */
  occlude(f) { this.shade = f; return this; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const ao = new Float32Array(this.p.length); for (let i = 0, k = 0; i < this.f.length; i += 2, k += 3) { ao[k] = this.f[i]; ao[k + 1] = this.f[i + 1]; ao[k + 2] = this.shade ? clamp(this.shade(this.p[k], this.p[k + 1], this.p[k + 2]), .2, 1) : 1; }
    g.setAttribute('aSurf', new THREE.BufferAttribute(ao, 3));
    return g;
  }
}
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/* Push vertices of a rock-like geometry around; same position always gets the same push, so seams stay shut. */
function roughen(geo, amt, freq) {
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, z) || 1;
    const k = (fbm(x * freq + y * .37 + 50, z * freq - y * .53 + 50) - .5) * 2 * amt;
    P.setXYZ(i, x + x / l * k, y + k * .25, z + z / l * k);
  }
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  return g;
}

const ROAD_W = 9;            // half width of the packed-dirt road
const STEP = 2;              // metres between track samples

const TRACKS = [
  {
    id: 'mirage', name: 'Mirage Loop', blurb: 'Noon heat, wide bends', laps: 2, seed: 11, pace: .93, reward: 1,
    pts: [[0, -200], [110, -205], [205, -165], [235, -70], [180, 10], [110, 60], [125, 140], [195, 205], [160, 290], [50, 300], [-40, 240], [-95, 150], [-190, 120], [-255, 40], [-235, -60], [-150, -110], [-105, -180]],
    sky: { top: '#1f7fc4', mid: '#7cc7e6', low: '#f6e3bd' }, sunDir: [.5, .8, .35], sun: '#fff0d0', sunI: 3.1, soft: .055,
    hemi: ['#cfe8ff', '#d79a55', 1.25], sand: '#e8b36a', sandDark: '#c98a45', road: '#94602f', rock: ['#b5643a', '#d18a55', '#8f4a2e'],
    dust: '#e9c896', fog: [150, 620], amp: 7, wall: 0, jumps: 4, whoops: 1, arches: 1, ribs: 1, palms: true, film: { exposure: 1.04, balance: [.98, 1, 1.03], sat: 1.17, contrast: 1.06 }, bloom: .85, haze: { density: .0042, height: 9, beam: .55 }, pools: 2, water: { deep: '#1c6a6c', spray: '#dff1f0' }
  },
  {
    id: 'canyon', name: 'Rattlesnake Canyon', blurb: 'Red walls, tight turns', laps: 2, seed: 29, pace: .98, reward: 1.5,
    pts: [[-210, -160], [-110, -205], [0, -190], [70, -125], [150, -120], [235, -160], [300, -80], [260, 15], [160, 30], [80, 60], [95, 140], [180, 190], [160, 275], [60, 290], [-20, 220], [-50, 120], [-130, 80], [-215, 130], [-290, 70], [-275, -60]],
    sky: { top: '#3b3f86', mid: '#e0785a', low: '#ffc27a' }, sunDir: [-.72, .42, .5], sun: '#ffb87a', sunI: 3.4, soft: .055,
    hemi: ['#c9a0c8', '#c0603a', 2], sand: '#d27a48', sandDark: '#a64c2c', road: '#8a4229', rock: ['#9c3c24', '#c8653a', '#6f2a1d'],
    dust: '#e09a68', fog: [120, 540], amp: 5, wall: 20, jumps: 5, whoops: 1, arches: 3, ribs: 0, palms: false, film: { exposure: 1.12, balance: [1, 1.01, 1.02], sat: 1, contrast: .99 }, bloom: 1.1, haze: { density: .0062, height: 11, beam: .62 }, pools: 2, water: { deep: '#4a2b30', spray: '#f3cdb4' }
  },
  {
    id: 'bones', name: 'Boneyard Night', blurb: 'Headlights on, big air', laps: 2, seed: 47, pace: 1.02, reward: 2.2,
    pts: [[0, -230], [100, -250], [200, -220], [250, -130], [205, -45], [240, 45], [310, 110], [290, 205], [190, 235], [100, 185], [20, 130], [-60, 175], [-90, 260], [-185, 285], [-265, 220], [-245, 120], [-175, 50], [-205, -45], [-260, -125], [-205, -215], [-100, -215]],
    sky: { top: '#060b24', mid: '#1c2f63', low: '#5a6fa3' }, sunDir: [-.45, .7, -.5], sun: '#b9ccff', sunI: 1.7, soft: .055,
    hemi: ['#6f8cd8', '#5a5280', 1.9], sand: '#a99fb4', sandDark: '#6d6789', road: '#574c68', rock: ['#5b5474', '#7c7494', '#3d385a'],
    dust: '#a9a5c4', fog: [90, 430], amp: 9, wall: 0, jumps: 6, whoops: 2, arches: 1, ribs: 3, palms: false, night: true, film: { exposure: 1.12, balance: [.98, 1, 1.03], sat: .86, contrast: 1.08 }, bloom: 1.5, haze: { density: .0085, height: 5, beam: .3 }, pools: 2, water: { deep: '#101c48', spray: '#a9bbec' }
  }
];

/* ---------------------------------------------------------------- track geometry */
class Track {
  constructor(def) {
    this.def = def; this.pools = [];
    const curve = new THREE.CatmullRomCurve3(def.pts.map(p => new THREE.Vector3(p[0], 0, p[1])), true, 'centripetal');
    curve.arcLengthDivisions = 1200;
    const N = this.N = Math.round(curve.getLength() / STEP);
    this.step = curve.getLength() / N;
    this.L = N * this.step;
    let raw = [], kap = [];
    for (let i = 0; i < N; i++) raw.push(curve.getPointAt(i / N));
    const at = (a, i) => a[(i % N + N) % N];
    for (let i = 0; i < N; i++) {
      const a = at(raw, i - 3), b = at(raw, i), c = at(raw, i + 3);
      const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
      kap.push(-wrapAngle(h2 - h1) / (3 * this.step));          // + means the road bends right
    }
    // Start line goes at the straightest stretch.
    const worst = (from, a, b) => { let m = 0; for (let j = a; j <= b; j++) m = Math.max(m, Math.abs(at(kap, from + j))); return m; };
    let best = 0, bv = 9;
    for (let i = 0; i < N; i++) { const w = worst(i, -34, 24); if (w < bv) { bv = w; best = i; } }
    raw = raw.map((_, i) => at(raw, i + best)); kap = kap.map((_, i) => at(kap, i + best));

    const f = () => new Float32Array(N);
    this.px = f(); this.pz = f(); this.tx = f(); this.tz = f(); this.h = f(); this.jump = f(); this.k = f(); this.lim = f();
    for (let i = 0; i < N; i++) {
      this.px[i] = raw[i].x; this.pz[i] = raw[i].z;
      const a = at(raw, i - 1), c = at(raw, i + 1), l = Math.hypot(c.x - a.x, c.z - a.z);
      this.tx[i] = (c.x - a.x) / l; this.tz[i] = (c.z - a.z) / l;
      let s = 0; for (let j = -4; j <= 4; j++) s += at(kap, i + j);
      this.k[i] = s / 9;
      const near = Math.min(i, N - i) * this.step;
      this.lim[i] = near < 60 ? 13.5 : near < 85 ? lerp(13.5, 22, (near - 60) / 25) : 22;
      this.h[i] = this.dune(raw[i].x, raw[i].z);
    }
    for (let pass = 0; pass < 3; pass++) {
      const src = this.h.slice();
      for (let i = 0; i < N; i++) { let s = 0; for (let j = -9; j <= 9; j++) s += at(src, i + j); this.h[i] = s / 19; }
    }
    // Jumps, whoops and set pieces claim the straightest free stretches.
    const used = [[-60, 75]];
    const claim = len => {
      let bi = -1, bw = 9;
      for (let i = 0; i < N; i += 2) {
        const s = i * this.step;
        if (used.some(u => s < u[1] + 25 && s + len > u[0] - 25) || s + len > this.L - 70) continue;
        const w = worst2(i, len);
        if (w < bw) { bw = w; bi = i; }
      }
      if (bi >= 0) used.push([bi * this.step, bi * this.step + len]);
      return bi;
    };
    const worst2 = (i, len) => { let m = 0; for (let j = -4; j < len / this.step; j++) m = Math.max(m, Math.abs(at(kap, i + j))); return m; };
    this.jumps = [];
    for (let j = 0; j < def.jumps; j++) {
      const i = claim(72); if (i < 0) break;
      const s0 = i * this.step + 8, H = 2.3 + (j % 3) * .35;
      this.jumps.push({ s: s0, H, len: 18 });
      for (let q = 0; q < 14; q++) {
        const idx = (Math.ceil(s0 / this.step) + q) % N, u = idx * this.step - s0;
        this.jump[idx] += u < 18 ? H * (u / 18) ** 1.8 : H * (1 - sstep(18, 23, u));
      }
    }
    this.whoops = [];
    for (let j = 0; j < def.whoops; j++) {
      const i = claim(56); if (i < 0) break;
      this.whoops.push(i * this.step);
      for (let q = 0; q <= 50 / this.step; q++) {
        const u = q * this.step;
        this.jump[(i + q) % N] += .5 * (1 - Math.cos(u / 10 * TAU)) * .5 * sstep(0, 6, u) * sstep(50, 44, u);
      }
    }
    // Oasis pools: flat basins across the road, on level straights well clear of every other stretch
    for (let j = 0; j < (def.pools || 0); j++) {
      const len = 64; let bi = -1, bw = 1e9;
      for (let i = 0; i < N; i += 3) {
        const s = i * this.step; if (used.some(u => s < u[1] + 22 && s + len > u[0] - 22) || s + len > this.L - 70) continue;
        const c = (i + Math.round(len / 2 / this.step)) % N, bend = worst2(i, len); if (bend > 1 / 45) continue;
        let lo = 1e9, hi = -1e9, clear = true;
        for (let q = 0; q < N; q += 4) { let ds = Math.abs(q - c); ds = Math.min(ds, N - ds) * this.step; if (ds > 75 && Math.hypot(this.px[q] - this.px[c], this.pz[q] - this.pz[c]) < 74) { clear = false; break; } if (ds < 46) { lo = Math.min(lo, this.h[q]); hi = Math.max(hi, this.h[q]); } }
        if (!clear) continue; const w = bend * 60 + (hi - lo) * .5; if (w < bw) { bw = w; bi = i; }
      }
      if (bi < 0) break; used.push([bi * this.step, bi * this.step + len]);
      const c = (bi + Math.round(len / 2 / this.step)) % N; let y = 0, n = 0; for (let q = -20; q <= 20; q++) { y += at(this.h, c + q); n++; }
      const p = { x: this.px[c], z: this.pz[c], tx: this.tx[c], tz: this.tz[c], a: 24, b: def.wall ? 25 : 29, y: y / n - .35, s: c * this.step }; this.pools.push(p);
      for (let q = -34; q <= 34; q++) { const i = ((c + q) % N + N) % N; this.h[i] = this.basin(p, this.px[i], this.pz[i], this.h[i]); }
    }
    this.used = used;
    this.claim = claim;
  }
  /* 0 at the middle of a pool, 1 at the waterline, more on dry land */
  shore(p, x, z) {
    const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > 4200) return 9;
    return Math.hypot((dx * p.tx + dz * p.tz) / p.a, (dz * p.tx - dx * p.tz) / p.b) * (1 + (vnoise(x * .11 + 7, z * .11) - .5) * .3);
  }
  basin(p, x, z, y) {
    const r = this.shore(p, x, z); if (r > 1.75) return y;
    return r < 1 ? p.y - .55 * (1 - r * r) : lerp(p.y + .5 * sstep(1, 1.35, r), y, sstep(1.05, 1.75, r));
  }
  wet(x, z) { for (const p of this.pools) if (this.shore(p, x, z) < .97) return p; return null; }
  dune(x, z) {
    const o = this.def.seed * 7.3, A = this.def.amp;
    const w = vnoise(x * .008 + o, z * .008) * 6;
    const ridge = 1 - Math.abs(Math.sin((x * .9 + z * .45) * .021 + w));
    return Math.pow(ridge, 1.5) * A + (fbm(x * .012 + o, z * .012) - .5) * A * .8;
  }
  /* Nearest track position, searched locally from a remembered sample index. */
  locate(x, z, hint, out) {
    const { N, px, pz } = this;
    let i = hint, d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
    for (let guard = 0; guard < N; guard++) {
      const a = (i + 1) % N, b = (i + N - 1) % N;
      const da = (x - px[a]) ** 2 + (z - pz[a]) ** 2, db = (x - px[b]) ** 2 + (z - pz[b]) ** 2;
      if (da < d && da <= db) { i = a; d = da; } else if (db < d) { i = b; d = db; } else break;
    }
    const dx = x - px[i], dz = z - pz[i];
    out.i = i;
    out.s = i * this.step + clamp(dx * this.tx[i] + dz * this.tz[i], -this.step, this.step);
    out.d = -dx * this.tz[i] + dz * this.tx[i];                 // + is right of the centre line
    return out;
  }
  nearestGlobal(x, z, out) {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < this.N; i += 5) { const d = (x - this.px[i]) ** 2 + (z - this.pz[i]) ** 2; if (d < bd) { bd = d; bi = i; } }
    this.locate(x, z, bi, out);
    out.dist = Math.hypot(x - this.px[out.i], z - this.pz[out.i]);
    return out;
  }
  lerpArr(arr, s) {
    let f = s / this.step; f = (f % this.N + this.N) % this.N;
    const i = Math.floor(f), t = f - i;
    return arr[i % this.N] * (1 - t) + arr[(i + 1) % this.N] * t;
  }
  surface(s, d, x, z, dist) {
    const ad = Math.abs(d);
    let y = this.lerpArr(this.h, s) - clamp(this.lerpArr(this.k, s) * 7, -.13, .13) * clamp(d, -ROAD_W - 2, ROAD_W + 2);
    y += this.lerpArr(this.jump, s) * (1 - sstep(ROAD_W - .5, ROAD_W + 2, ad));
    const b = (ad - ROAD_W - 2.6) / 2.2; y += .85 * Math.exp(-b * b);
    const t = sstep(ROAD_W + 3, ROAD_W + 30, dist === undefined ? ad : dist);
    if (t > 0) y = lerp(y, this.outer(x, z, dist === undefined ? ad : dist), t);
    for (const p of this.pools) y = this.basin(p, x, z, y);
    return y;
  }
  outer(x, z, dist) {
    let y = this.dune(x, z);
    const W = this.def.wall;
    if (W) {
      const q = dist + (fbm(x * .03, z * .03) - .5) * 26;
      y += W * (.45 * sstep(25, 31, q) + .55 * sstep(37, 45, q)) + (fbm(x * .05 + 9, z * .05) - .5) * 5 * sstep(30, 50, q);
    }
    return y;
  }
  at(s, d, o = {}) {
    let f = s / this.step; f = (f % this.N + this.N) % this.N;
    const i = Math.floor(f) % this.N, j = (i + 1) % this.N, t = f - Math.floor(f);
    const tx = lerp(this.tx[i], this.tx[j], t), tz = lerp(this.tz[i], this.tz[j], t);
    o.x = lerp(this.px[i], this.px[j], t) - tz * d; o.z = lerp(this.pz[i], this.pz[j], t) + tx * d;
    o.y = this.surface(s, d, o.x, o.z); o.yaw = Math.atan2(tx, tz); o.i = i;
    return o;
  }
}

/* ---------------------------------------------------------------- world */
class World {
  constructor(def, renderer) {
    this.def = def;
    this.track = new Track(def);
    this.scene = new THREE.Scene();
    this.rng = makeRng(def.seed);
    this.solids = []; this.blobs = [];
    this.items = [];
    this.types = {};
    const low = new THREE.Color(def.sky.low);
    this.scene.fog = new THREE.Fog(low, def.fog[0], def.fog[1]);
    this.scene.background = low;
    this.buildSky(renderer);
    this.buildLights();
    this.buildGround();
    this.buildScenery();
    this.aoMap = AO.bakeMap(this.bounds, this.grid.H, this.grid.W, this.grid.D, this.blobs); this.grid = null;
    this.buildItems();
    this.buildContacts();
    this.water = new Water(this);
    this.mist = new Mist(this);
  }
  buildSky(renderer) {
    const d = this.def, S = new THREE.Vector3(...d.sunDir).normalize();
    this.sunDir = S;
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(d.sky.top) }, mid: { value: new THREE.Color(d.sky.mid) }, low: { value: new THREE.Color(d.sky.low) },
        sunC: { value: new THREE.Color(d.sun) }, sunD: { value: S }, night: { value: d.night ? 1 : 0 }
      },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w * .99999; }',
      fragmentShader: `
        varying vec3 vD; uniform vec3 top, mid, low, sunC, sunD; uniform float night;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){
          vec3 v = normalize(vD); float y = max(v.y, 0.);
          vec3 c = mix(low, mid, smoothstep(.02,.2,y)); c = mix(c, top, smoothstep(.16,.7,y));
          float s = max(dot(v, sunD), 0.);
          c += sunC * (pow(s, 7.)*mix(.2,.07,night) + pow(s, 90.)*.4*(1.-night*.5) + smoothstep(.9988,.9993,s)*mix(3.,1.6,night)); float glow = smoothstep(.9988,.9993,s)*mix(.3,.16,night);
          vec2 q = v.xz / (y + .16);
          float cl = n(q*vec2(1.1,3.4)+3.)*.6 + n(q*vec2(2.6,8.))*.4;
          c = mix(c, mix(low*1.12, vec3(1.), .3*(1.-night)), smoothstep(.56,.86,cl)*smoothstep(.03,.2,y)*mix(.55,.18,night));
          vec2 g = floor(v.xz/(y+.35)*90.);
          float star = night * step(.9965, h(g)) * smoothstep(.1,.35,y) * h(g+7.); c += star * .9; glow = max(glow, star * .25);
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb += (h(gl_FragCoord.xy * .37) - .5) / 255.;      // a hint of film grain, so the smooth sky never shows bands
          gl_FragColor.a = 1. - glow;      // the disc itself is a light source, see bloom.js
        }`
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), mat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    // Reflections for the paintwork: the sky above, sand below.
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), mat));
    env.add(new THREE.Mesh(new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2).translate(0, -3, 0), new THREE.MeshBasicMaterial({ color: d.sandDark })));
    const pm = new THREE.PMREMGenerator(renderer);
    this.envRT = pm.fromScene(env, .02, .1, 100); pm.dispose();
    this.scene.add(this.sky);
  }
  buildLights() {
    const d = this.def;
    this.scene.add(new THREE.HemisphereLight(d.hemi[0], d.hemi[1], d.hemi[2]));
    const l = this.sun = new THREE.DirectionalLight(d.sun, d.sunI);
    l.castShadow = true; l.shadow.mapSize.set(1024, 1024);
    const c = l.shadow.camera; c.left = c.bottom = -Shadow.SIZE / 2; c.right = c.top = Shadow.SIZE / 2; c.near = Shadow.NEAR; c.far = Shadow.FAR; l.shadow.radius = d.soft;
    this.sunR = new THREE.Vector3(0, 1, 0).cross(this.sunDir).normalize(); this.sunU = new THREE.Vector3().crossVectors(this.sunDir, this.sunR); this.sunAt = new THREE.Vector3();
    l.shadow.bias = -.0008; l.shadow.normalBias = .06;
    this.scene.add(l, l.target);
    if (d.night) {
      this.head = new THREE.SpotLight('#ffe9b8', 1500, 95, .5, .6, 1.5);
      this.scene.add(this.head, this.head.target);
    }
  }
  follow(p, fx, fz, camPos) {
    const x = p.x + fx * 16, z = p.z + fz * 16;
    // Move the shadow map in whole texels, so edges stay still while the camera drives past
    const at = this.sunAt.set(x, p.y, z), step = Shadow.SIZE / 1024; for (const ax of [this.sunR, this.sunU]) { const q = at.dot(ax); at.addScaledVector(ax, Math.round(q / step) * step - q); }
    this.sun.target.position.copy(at); this.sun.position.copy(at).addScaledVector(this.sunDir, 110);
    this.sky.position.copy(camPos);
    if (this.head) {
      this.head.intensity = fx || fz ? 1500 : 0;
      this.head.position.set(p.x + fx * 2.4, p.y + 3, p.z + fz * 2.4);
      this.head.target.position.set(p.x + fx * 30, p.y + .5, p.z + fz * 30);
    }
  }
  sandTextures() {
    const S = 256, H = new Float32Array(S * S), r = makeRng(5);
    const waves = []; for (let i = 0; i < 9; i++) waves.push([Math.round((r() - .5) * 6), 9 + Math.round(r() * 8), r() * TAU, .5 + r() * .5]);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S * TAU, v = y / S * TAU, wob = Math.sin(u * 2 + Math.sin(v) * 1.5) * .7 + Math.sin(u * 3 - v) * .4;
      let h = 0; for (const w of waves) h += Math.sin(u * w[0] + v * w[1] + w[2] + wob) * w[3];
      H[y * S + x] = h / 9 + (r() - .5) * .16;
    }
    const make = (fn, srgb) => {
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d'), im = g.createImageData(S, S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4, q = fn(x, y); im.data[o] = q[0]; im.data[o + 1] = q[1]; im.data[o + 2] = q[2]; im.data[o + 3] = 255; }
      g.putImageData(im, 0, 0);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const at = (x, y) => H[(y & 255) * S + (x & 255)];
    return {
      map: make((x, y) => { const v = 232 + at(x, y) * 40; return [v, v, v]; }, true),
      normalMap: make((x, y) => [128 - (at(x + 1, y) - at(x - 1, y)) * 150, 128 + (at(x, y + 1) - at(x, y - 1)) * 150, 235], false)
    };
  }
  buildGround() {
    const T = this.track, d = this.def, tex = this.sandTextures();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: tex.map });
    this.sandNormal = tex.normalMap; Noise.sandN.value = tex.normalMap; Noise.apply(mat, 'ground', !!d.wall);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.px[i]); x1 = Math.max(x1, T.px[i]); z0 = Math.min(z0, T.pz[i]); z1 = Math.max(z1, T.pz[i]); }
    const M = 210, C = 5, Q = 26;
    x0 -= M; z0 -= M;
    const cx = Math.ceil((x1 + M - x0) / (C * Q)), cz = Math.ceil((z1 + M - z0) / (C * Q)), W = cx * Q + 1, D = cz * Q + 1;
    const H = new Float32Array(W * D), low = new Uint8Array(W * D), o = {};
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      const x = x0 + i * C, z = z0 + j * C; T.nearestGlobal(x, z, o);
      H[j * W + i] = o.dist > 60 ? T.outer(x, z, o.dist) : T.surface(o.s, o.d, x, z, Math.max(Math.abs(o.d), o.dist * .98));
      low[j * W + i] = o.dist < ROAD_W + 2 ? 1 : 0;
    }
    this.grid = { H, W, D };
    this.bounds = { x0, z0, x1: x0 + (W - 1) * C, z1: z0 + (D - 1) * C };
    const sand = new THREE.Color(d.sand), dark = new THREE.Color(d.sandDark), rock = d.rock.map(c => new THREE.Color(c)), col = new THREE.Color(), n = new THREE.Vector3();
    // Wet sand round the pools: darker, and returns 0..1 so it can shine
    const damp = (x, z) => { let wet = 0; for (const p of T.pools) { const r = T.shore(p, x, z); if (r < 1.3) { wet = 1 - sstep(1.04, 1.3, r); col.multiplyScalar(1 - .42 * wet); } } return wet; };
    const hAt = (i, j) => H[clamp(j, 0, D - 1) * W + clamp(i, 0, W - 1)];
    for (let b = 0; b < cz; b++) for (let a = 0; a < cx; a++) {
      const P = [], N = [], K = [], U = [], I = [], S = [];
      for (let j = 0; j <= Q; j++) for (let i = 0; i <= Q; i++) {
        const gi = a * Q + i, gj = b * Q + j, x = x0 + gi * C, z = z0 + gj * C, y = hAt(gi, gj);
        P.push(x, y - (low[gj * W + gi] ? 1.3 : 0), z);
        n.set(hAt(gi - 1, gj) - hAt(gi + 1, gj), 2 * C, hAt(gi, gj - 1) - hAt(gi, gj + 1)).normalize();
        N.push(n.x, n.y, n.z); U.push(x / 7, z / 7);
        col.copy(sand).lerp(dark, clamp((1 - n.y) * 2.2 + (fbm(x * .02, z * .02) - .45) * .7, 0, 1));
        const st = d.wall ? sstep(.9, .78, n.y) : 0;
        if (st) { const band = Math.floor(y / 2.1 + vnoise(x * .04, z * .04) * 1.5); col.lerp(rock[((band % 3) + 3) % 3], st); }
        S.push(0, damp(x, z), 1); K.push(col.r, col.g, col.b);
        if (i < Q && j < Q) { const p = j * (Q + 1) + i; I.push(p, p + Q + 1, p + 1, p + 1, p + Q + 1, p + Q + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(K, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
      g.setAttribute('aRoad', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3), 1)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(S, 3));
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m);
    }
    // Road ribbon: finer than the dunes, with wheel ruts and soft sandy edges.
    const lat = [-15.5, -13.4, -11.8, -10.4, -9, -7, -5, -3, -1.2, 1.2, 3, 5, 7, 9, 10.4, 11.8, 13.4, 15.5], w = lat.length;
    const road = new THREE.Color(d.road), p = {};
    const ribbon = (i0, i1, lats, lift, uvf, colf) => {
      const P = [], K = [], U = [], I = [], D = [], E = [], w = lats.length;
      for (let i = i0; i <= i1; i++) for (let q = 0; q < w; q++) {
        T.at(i * T.step, lats[q], p);
        P.push(p.x, p.y + (Math.abs(lats[q]) > 15 ? -1 : lift), p.z);
        U.push(...uvf(i, lats[q], p)); D.push(1 - sstep(ROAD_W - 1.5, ROAD_W + 3.5, Math.abs(lats[q]))); colf(i, lats[q], p); E.push(Math.abs(lats[q]) > 2.5 && Math.abs(lats[q]) < 5.5 ? 1 : 0, damp(p.x, p.z), 1); K.push(col.r, col.g, col.b);
        if (i < i1 && q < w - 1) { const a = (i - i0) * w + q; I.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(K, 3)); g.setIndex(I); g.computeVertexNormals();
      g.setAttribute('aRoad', new THREE.Float32BufferAttribute(D, 1)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(E, 3));
      return g;
    };
    const seg = 60;
    for (let i = 0; i < T.N; i += seg) {
      const g = ribbon(i, Math.min(i + seg, T.N), lat, .03, (i, d, p) => [p.x / 7, p.z / 7], (i, d, p) => {
        const ad = Math.abs(d), edge = sstep(ROAD_W - 1.5, ROAD_W + 3.5, ad);
        col.copy(road).lerp(sand, clamp(edge + (fbm(p.x * .06, p.z * .06) - .5) * .35, 0, 1));
        if (ad > 2.5 && ad < 5.5) col.multiplyScalar(.87);
      });
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m);
    }
    // Painted ramp faces so jumps read from far away.
    const ramp = canvasTex(256, 256, (g) => {
      g.fillStyle = '#5b3a22'; g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 32) { g.fillStyle = y % 64 ? '#6a4529' : '#523319'; g.fillRect(0, y, 256, 30); }
      g.strokeStyle = '#ffc21a'; g.lineWidth = 26; g.lineJoin = 'miter';
      for (const y of [60, 145, 230]) { g.beginPath(); g.moveTo(40, y); g.lineTo(128, y - 48); g.lineTo(216, y); g.stroke(); }
      g.fillStyle = '#e5341d'; g.fillRect(0, 0, 10, 256); g.fillRect(246, 0, 10, 256);
    });
    const rm = Noise.apply(new THREE.MeshLambertMaterial({ map: ramp }), 'prop', false, true);
    for (const j of T.jumps) {
      const a = Math.ceil(j.s / T.step), n = Math.floor(j.len / T.step);
      const m = new THREE.Mesh(ribbon(a, a + n, [-7.5, -5, -3, -1.2, 1.2, 3, 5, 7.5], .09, (i, d) => [.5 + d / 15, (i - a) / n], () => col.set('#fff')), rm);
      m.receiveShadow = true; this.scene.add(m);
    }
  }
  inst(geo, mat, list, shadow = true) {
    const m = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach((e, i) => {
      o.position.set(e.x, e.y, e.z); o.rotation.set(e.rx || 0, e.yaw || 0, e.rz || 0); o.scale.set(e.sx || e.s || 1, e.sy || e.s || 1, e.sz || e.s || 1);
      o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      if (e.color) m.setColorAt(i, c.set(e.color));
    });
    m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }
  buildScenery() {
    const T = this.track, d = this.def, R = this.rng, o = {};
    const flat = this.flat = Noise.apply(new THREE.MeshLambertMaterial({ vertexColors: true }), 'prop');
    const stone = Noise.apply(new THREE.MeshStandardMaterial({ vertexColors: true }), 'rock');
    const strata = d.rock.map(c => new THREE.Color(c)), c = new THREE.Color();
    const rockCol = v => { const b = Math.floor(v.y * 1.0 + vnoise(v.x * .3 + 9, v.z * .3) * 1.2); return c.copy(strata[((b % 3) + 3) % 3]); };
    const free = (x, z, r) => { T.nearestGlobal(x, z, o); return o.dist > r && !T.pools.some(p => T.shore(p, x, z) < 1.06); };

    // Mesas around and beyond the circuit
    const mesaGeo = new Parts().add(roughen(new THREE.CylinderGeometry(.72, 1, 1, 16, 7), .16, 1.7), v => c.copy(strata[Math.floor((v.y + .5) * 7 + vnoise(v.x * 3, v.z * 3)) % 3])).occlude((x, y) => .3 + .7 * sstep(-.42, -.12, y)).build();
    const mesas = [], B = this.bounds;
    for (let t = 0; t < 500 && mesas.length < 34; t++) {
      const x = lerp(B.x0 + 30, B.x1 - 30, R()), z = lerp(B.z0 + 30, B.z1 - 30, R()), r = 16 + R() * 34;
      if (!free(x, z, r * 1.2 + 28) || mesas.some(m => Math.hypot(m.x - x, m.z - z) < m.r + r)) continue;
      const h = 16 + R() * 38;
      mesas.push({ x, z, r, y: T.outer(x, z, 99) + h * .5 - 5, yaw: R() * TAU, sx: r, sz: r * (.6 + R() * .5), sy: h });
    }
    for (const m of mesas) this.blobs.push([m.x, m.z, (m.sx + m.sz) / 2, .55]);
    this.inst(mesaGeo, stone, mesas, false);

    // Loose rocks and scrub
    const rockGeo = new Parts().add(roughen(new THREE.IcosahedronGeometry(1, 1), .3, 1.4), v => c.copy(strata[v.y > .3 ? 1 : v.y > -.3 ? 0 : 2])).occlude((x, y) => .25 + .75 * sstep(-.45, .35, y)).build();
    const rocks = [], bush = [];
    for (let i = 0; i < 170; i++) {
      const s = R() * T.L, side = R() < .5 ? -1 : 1, dd = 25 + R() * 32;
      T.at(s, side * dd, o); const p = { ...o }; if (!free(p.x, p.z, 24)) continue;
      const k = .8 + R() * R() * 4.5; p.y = this.groundY(p.x, p.z) + k * .15;
      rocks.push({ ...p, yaw: R() * TAU, rz: R() * .5, sx: k * (.8 + R() * .5), sy: k * (.6 + R() * .6), sz: k });
    }
    for (const k of rocks) this.blobs.push([k.x, k.z, (k.sx + k.sz) / 2, .7]);
    this.inst(rockGeo, stone, rocks);
    const bp = new Parts();
    for (let i = 0; i < 9; i++) bp.add(new THREE.ConeGeometry(.09, 1.1, 3), i % 2 ? '#8d8a4a' : '#6f7440', { x: Math.cos(i * 2.4) * .3, y: .4, z: Math.sin(i * 2.4) * .3, rx: Math.sin(i * 2.4) * .8, rz: -Math.cos(i * 2.4) * .8 });
    for (let i = 0; i < 190; i++) {
      T.at(R() * T.L, (R() < .5 ? -1 : 1) * (11 + R() * 26), o); const p = { ...o }; if (!free(p.x, p.z, 10.6)) continue;
      p.y = this.groundY(p.x, p.z); bush.push({ ...p, yaw: R() * TAU, s: .6 + R() * .9 });
    }
    for (const p of T.pools) for (let i = 0; i < 26; i++) {                       // reeds along the waterline
      const a = R() * TAU, k = 1.06 + R() * .22, u = Math.cos(a) * p.a * k, v = Math.sin(a) * p.b * k; if (Math.abs(v) < 12) continue;
      const x = p.x + p.tx * u - p.tz * v, z = p.z + p.tz * u + p.tx * v; bush.push({ x, z, y: this.groundY(x, z), yaw: R() * TAU, s: 1 + R() * 1.1 });
    }
    bp.occlude((x, y) => .35 + y);
    this.unmirrored = []; this.inst(bp.build(), flat, bush, false);

    // Rock arches and giant ribcages the road runs through
    const archGeo = new Parts().add(roughen(new THREE.TorusGeometry(18.5, 4.2, 8, 18, Math.PI), 1.6, .22).scale(1, .95, 1.5), rockCol).occlude((x, y) => (.35 + .65 * sstep(0, 7, y)) * (Math.hypot(x, y) < 17 ? .72 : 1)).build();
    const arches = [], ribs = [];
    for (let i = 0; i < d.arches; i++) {
      const k = T.claim(24); if (k < 0) break; T.at(k * T.step + 12, 0, o);
      arches.push({ x: o.x, y: o.y - 2, z: o.z, yaw: o.yaw });
      for (const q of [-1, 1]) this.solids.push({ x: o.x - Math.cos(o.yaw) * 18.5 * q, z: o.z + Math.sin(o.yaw) * 18.5 * q, r: 5.2 });
      for (const q of [-1, 0, 1]) this.blobs.push([o.x - Math.cos(o.yaw) * 18.5 * q, o.z + Math.sin(o.yaw) * 18.5 * q, q ? 5 : 9, q ? .7 : .25]);
    }
    if (arches.length) this.inst(archGeo, stone, arches);
    const ribGeo = new Parts().occlude((x, y) => (.35 + .65 * sstep(0, 4, y)) * (Math.hypot(x, y) < 13.8 ? .75 : 1)), rt = new THREE.TorusGeometry(14, .75, 6, 14, Math.PI * .43);
    for (const m of [0, 1]) ribGeo.add(m ? rt.clone().rotateY(Math.PI) : rt, m ? '#e9dfc6' : '#f3ead3', {});
    ribGeo.add(new THREE.SphereGeometry(1.25, 6, 5), '#dccfb0', { y: 14.2, sz: 1.5 });
    for (let i = 0; i < d.ribs; i++) {
      const k = T.claim(52); if (k < 0) break;
      for (let q = 0; q < 6; q++) {
        T.at(k * T.step + 5 + q * 8.5, 0, o); const s = 1 - Math.abs(q - 2.2) * .05;
        ribs.push({ x: o.x, y: o.y - .6, z: o.z, yaw: o.yaw, s });
        for (const e of [-1, 1]) { const x = o.x - Math.cos(o.yaw) * 14 * s * e, z = o.z + Math.sin(o.yaw) * 14 * s * e; this.solids.push({ x, z, r: 1 }); this.blobs.push([x, z, 1.2, .65]); }
      }
    }
    if (ribs.length) this.inst(ribGeo.build(), flat, ribs);

    if (d.palms) {
      const pg = new Parts().occlude((x, y) => y < 6.4 ? .3 + y * .5 : lerp(.35, 1, sstep(.2, 2.2, Math.hypot(x - 1.6, y - 8.6))));
      for (let i = 0; i < 6; i++) pg.cyl(.24 - i * .02, .3 - i * .02, 1.35, i % 2 ? '#8a6238' : '#75522e', { x: i * i * .05, y: .6 + i * 1.25, rz: -i * .07 }, 7);
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * TAU;
        pg.add(new THREE.ConeGeometry(.42, 3.4, 4).scale(1, 1, .22).translate(0, 1.7, 0).rotateX(1.75 + (i % 3) * .16).rotateY(a), i % 2 ? '#4f8a3a' : '#3c7432', { x: 1.6, y: 7.9 });
      }
      const palms = [];
      for (let i = 0; i < 34; i++) {
        T.at((.18 + Math.floor(i / 9) * .22 + R() * .04) * T.L, (i % 2 ? 1 : -1) * (24 + R() * 14), o); const p = { ...o }; if (!free(p.x, p.z, 23)) continue;
        p.y = this.groundY(p.x, p.z) - .2; palms.push({ ...p, yaw: R() * TAU, s: .9 + R() * .5 });
      }
      for (const p of T.pools) for (let i = 0; i < 11; i++) {                     // a grove round each oasis, clear of the driving line
        const a = (i + R() * .6) / 11 * TAU, k = 1.12 + R() * .2, u = Math.cos(a) * p.a * k, v = Math.sin(a) * p.b * k; if (Math.abs(v) < 22) continue;
        const x = p.x + p.tx * u - p.tz * v, z = p.z + p.tz * u + p.tx * v; palms.push({ x, z, y: this.groundY(x, z) - .2, yaw: R() * TAU, s: .9 + R() * .5 });
      }
      for (const p of palms) this.blobs.push([p.x, p.z, .9, .65], [p.x, p.z, 3.6, .18]);
      this.inst(pg.build(), flat, palms);
    }
    this.buildStart();
  }
  groundY(x, z) { const o = this.track.nearestGlobal(x, z, this._o || (this._o = {})); return this.track.surface(o.s, o.d, x, z, Math.max(Math.abs(o.d), o.dist * .98)); }
  buildStart() {
    const T = this.track, R = this.rng, o = T.at(0, 0, {}), g = new Parts();
    for (const s of [-1, 1]) {
      for (const a of [-.6, .6]) for (const b of [-.6, .6]) g.box(.18, 11, .18, '#2b2523', { x: s * 12 + a, y: 5.5, z: b });
      for (let i = 0; i < 6; i++) g.box(1.75, .12, .12, '#e5341d', { x: s * 12, y: 1 + i * 1.7, z: -.6, rz: i % 2 ? .8 : -.8 });
      g.box(2.4, 1, 2.4, '#ffc21a', { x: s * 12, y: .5 });
      this.solids.push({ x: o.x - Math.cos(o.yaw) * 12 * s, z: o.z + Math.sin(o.yaw) * 12 * s, r: 1.3 });
    }
    const gantry = new THREE.Mesh(g.build(), this.flat); gantry.castShadow = true;
    const banner = canvasTex(1024, 192, (c, w, h) => {
      c.fillStyle = '#1d1310'; c.fillRect(0, 0, w, h);
      for (let x = 0; x < 64; x++) for (let y = 0; y < 2; y++) { c.fillStyle = (x + y) % 2 ? '#fff1d6' : '#1d1310'; c.fillRect(x * 16, y * 16, 16, 16); c.fillRect(x * 16, h - 32 + y * 16, 16, 16); }
      c.fillStyle = '#ffc21a'; c.font = 'italic 900 118px Impact, "Arial Narrow", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('DUNE CRUSHERS', w / 2, h / 2 + 6, 900);
    });
    const bm = Bloom.mark(new THREE.MeshLambertMaterial({ map: banner, emissive: '#ffffff', emissiveMap: banner, emissiveIntensity: .35 }), this.def.night ? .35 : .1);
    const grp = new THREE.Group(); grp.add(gantry);
    for (const q of [0, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(23, 4.3), bm); p.position.set(0, 9.6, q ? .65 : -.65); p.rotation.y = q ? 0 : Math.PI; grp.add(p); }
    grp.position.set(o.x, o.y - .2, o.z); grp.rotation.y = o.yaw; this.scene.add(grp);
    // Chequered line on the dirt
    const chk = canvasTex(256, 32, c => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { c.fillStyle = (x + y) % 2 ? '#fff1d6' : '#241a16'; c.fillRect(x * 16, y * 16, 16, 16); } });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W * 2, 2.2).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: chk, polygonOffset: true, polygonOffsetFactor: -4 }));
    line.position.set(o.x, o.y + .1, o.z); line.rotation.y = o.yaw; this.scene.add(line);
    // Tyre wall, crowd, flags
    const tyre = new Parts(); for (let i = 0; i < 3; i++) tyre.add(new THREE.TorusGeometry(.5, .24, 4, 7).rotateX(Math.PI / 2), i === 1 ? '#fff1d6' : '#26211f', { y: .24 + i * .44 });
    const fan = new Parts().add(new THREE.CapsuleGeometry(.3, .8, 1, 5), '#ffffff', { y: .9 }).add(new THREE.SphereGeometry(.24, 5, 4), '#c98d62', { y: 1.85 }).box(.1, .7, .1, '#c98d62', { x: .34, y: 1.75, rz: -.35 }).box(.1, .7, .1, '#c98d62', { x: -.34, y: 1.75, rz: .35 });
    const flag = new Parts().cyl(.05, .07, 5.4, '#eeeeee', { y: 2.7 }, 5).box(.04, 3.6, .95, '#fffffe', { y: 3.6, z: .5 });
    const tl = [], fl = [], gl = [], cols = ['#e5341d', '#ffc21a', '#1f9bb5', '#fff1d6', '#7a3fa0', '#3f9a4a'];
    for (const s of [-1, 1]) for (let q = -56; q <= 56; q += 1.35) {
      if (Math.abs(q) < 2.5) continue;
      T.at(q, s * 15, o); tl.push({ ...o });
      if (R() < .8) { T.at(q, s * (16.6 + R() * 3.4), o); fl.push({ ...o, yaw: o.yaw + s * Math.PI / 2, s: .9 + R() * .25, color: cols[R() * 6 | 0] }); }
      if (Math.abs(q % 10.8) < 1.3) { T.at(q, s * 14.1, o); gl.push({ ...o, yaw: o.yaw + Math.PI, color: cols[(Math.abs(q) / 10.8 | 0) % 3] }); }
    }
    tyre.occlude((x, y) => .4 + y * .6); fan.occlude((x, y) => .35 + y * .6); flag.occlude((x, y) => .3 + y);
    for (const q of tl) this.blobs.push([q.x, q.z, .75, .5]); for (const q of fl) this.blobs.push([q.x, q.z, .5, .4]);
    for (const s of [-1, 1]) { T.at(0, s * 12, o); this.blobs.push([o.x, o.z, 1.6, .7]); }
    this.unmirrored.push(this.inst(tyre.build(), this.flat, tl, false)); this.inst(flag.build(), this.flat, gl, false);
    this.crowd = this.inst(fan.build(), this.flat, fl, false); this.crowdList = fl; this.unmirrored.push(this.crowd);
  }

  /* ------------------------------------------------ interactive items */
  buildItems() {
    const T = this.track, R = this.rng, list = { car: [], crate: [], tnt: [], coin: [], nitro: [], cactus: [], signR: [], signL: [], stake: [] };
    const put = (type, s, d, lift = 0, extra = {}) => { const o = T.at(s, d, {}); o.y += lift; list[type].push({ type, s: (s % T.L + T.L) % T.L, d, ...o, ...extra }); };
    const inJump = (s, a, b) => T.jumps.some(j => s > j.s - a && s < j.s + b) || T.whoops.some(w => s > w - 8 && s < w + 55) || T.pools.some(p => s > p.s - 40 && s < p.s + 34);
    const lanes = [-6, -3, 0, 3, 6], order = ['car', 'coin', 'crate', 'nitro', 'car', 'tnt', 'coin', 'car', 'crate', 'tnt'];
    let s = 95, k = 0;
    while (s < T.L - 45) {
      if (inJump(s, 26, 66)) { s += 10; continue; }
      const t = order[k++ % order.length], l = lanes[R() * 5 | 0];
      if (t === 'car') { const n = 2 + (R() < .5 ? 1 : 0), a = R() < .5 ? -6 : -3.2; for (let i = 0; i < n; i++) put('car', s + (R() - .5) * 2, a + i * 4.1, 0, { yaw0: (R() - .5) * .8 + (R() < .5 ? Math.PI : 0) + Math.PI / 2 * (R() < .45), color: ['#c9543a', '#3f8fa8', '#d9b14a', '#7d8f55', '#d8cfc0', '#8b5a9a'][R() * 6 | 0] }); }
      else if (t === 'crate') { for (let i = 0; i < 3; i++) put('crate', s, l * .8 + (i - 1) * 1.7, 0); for (let i = 0; i < 2; i++) put('crate', s, l * .8 + (i - .5) * 1.7, 1.5); }
      else if (t === 'tnt') { put('tnt', s, l); put('tnt', s + 7, l > 0 ? l - 5 : l + 5); }
      else if (t === 'nitro') { put('nitro', s, l, 1.5); put('nitro', s, l > 0 ? l - 6 : l + 6, 1.5); }
      else { const b = R() < .5 ? -1 : 1; for (let i = 0; i < 7; i++) put('coin', s + i * 4.5, l * .7 + Math.sin(i / 6 * Math.PI) * 3 * b, 1.4); s += 22; }
      s += 26 + R() * 16;
    }
    for (const j of T.jumps) for (let i = 0; i < 6; i++) { const u = 22 + i * 5.5; const o = T.at(j.s + u, 0, {}); list.coin.push({ type: 'coin', s: (j.s + u) % T.L, d: 0, ...o, y: o.y + 2 + 5.4 * i * (6 - i) / 9 }); }
    for (let i = 0; i < 95; i++) {
      const q = 95 + R() * (T.L - 190), side = R() < .5 ? -1 : 1, dd = side * (13.6 + R() * 7); if (T.used.some(u => q > u[0] && q < u[1])) continue;
      put('cactus', q, dd, -.1, { yaw0: R() * TAU, k: .8 + R() * .6 });
    }
    for (let i = 0, last = -99; i < T.N; i++) {
      const kv = T.k[i], q = i * T.step;
      if (Math.abs(kv) > 1 / 62 && q - last > 13 && q > 70 && q < T.L - 60) { last = q; put(kv > 0 ? 'signR' : 'signL', q, (kv > 0 ? -1 : 1) * 12.4); }
    }
    for (let q = 64; q < T.L - 62; q += 13) for (const e of [-1, 1]) put('stake', q, e * 10.3, -.1);
    const G = this.itemGeos(); for (const t of ['car', 'crate', 'tnt', 'cactus']) AO.bind(t, [G[t]], { floor: 0 }); for (const t of ['coin', 'nitro', 'stake']) AO.bind('none', [G[t]]);
    const env = this.envRT.texture, std = (kind, k, o = {}) => Noise.apply(new THREE.MeshStandardMaterial({ vertexColors: true, envMap: env, envMapIntensity: k, ...o }), kind), vc = std('item', .25);
    const mats = { car: std('junk', .5), signR: this.signMat(1), signL: this.signMat(-1) };
    mats.tnt = mats.stake = std('metal', .45);
    mats.coin = Bloom.mark(std('metal', 1.3, { emissive: '#ff9a00', emissiveIntensity: .22 }), .16); mats.nitro = Bloom.mark(std('metal', 1, { emissive: '#1aa8d0', emissiveIntensity: .3 }), .7);
    const rad = { car: 1.5, crate: .7, tnt: .55, coin: 1.1, nitro: 1.2, cactus: .4, signR: 1, signL: 1, stake: .15 };
    for (const t in list) {
      if (!list[t].length) continue;
      const m = new THREE.InstancedMesh(G[t], mats[t] || vc, list[t].length);
      m.castShadow = t !== 'coin' && t !== 'stake'; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.types[t] = m; this.scene.add(m);
      list[t].forEach((e, i) => {
        const it = { ...e, idx: i, r: rad[t], state: 0, t: 0, x0: e.x, y0: e.y, z0: e.z, yaw: e.yaw + (e.yaw0 || 0), rx: 0, rz: 0, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0, squash: 1, k: e.k || 1, home: e.yaw + (e.yaw0 || 0) };
        this.items.push(it); if (e.color) m.setColorAt(i, new THREE.Color(e.color)); this.writeItem(it);
      });
    }
  }
  /* Contact patches for loose objects; each disappears when its object is knocked away. */
  buildContacts() {
    const size = { car: [2.5, 4.9], crate: [2.3, 2.3], tnt: [2.1, 2.1], cactus: [1.9, 1.9], stake: [.8, .8] }, T = this.track, list = this.items.filter(i => size[i.type] && !(i.type === 'crate' && i.y - T.at(i.s, i.d, {}).y > .5));
    const tex = canvasTex(64, 64, c => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); for (let q = 0; q <= 8; q++) g.addColorStop(q / 8, `rgba(0,0,0,${1 - sstep(.3, 1, q / 8)})`); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
    const m = this.contacts = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, color: '#120703', transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), list.length);
    const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    list.forEach((it, i) => {
      const [w, l] = size[it.type], r = l * .4; Z.set(Math.sin(it.home), 0, Math.cos(it.home)); X.set(Z.z, 0, -Z.x);
      const slope = v => (this.groundY(it.x0 + v.x * r, it.z0 + v.z * r) - this.groundY(it.x0 - v.x * r, it.z0 - v.z * r)) / (2 * r); X.y = slope(X); Z.y = slope(Z); Y.crossVectors(Z, X).normalize();
      it.blob = i; it.blobOn = true; it.blobM = new THREE.Matrix4().makeBasis(X.multiplyScalar(w * it.k * 1.25), Y, Z.multiplyScalar(l * it.k * 1.25)).setPosition(it.x0, this.groundY(it.x0, it.z0) + .06, it.z0); m.setMatrixAt(i, it.blobM);
    });
    m.frustumCulled = false; m.renderOrder = 1; this.scene.add(m);
  }
  signMat(dir) {
    const t = canvasTex(256, 128, c => {
      c.fillStyle = '#ffc21a'; c.fillRect(0, 0, 256, 128); c.strokeStyle = '#1d1310'; c.lineWidth = 24;
      for (const x of [40, 110, 180]) { c.beginPath(); c.moveTo(x, 16); c.lineTo(x + 40, 64); c.lineTo(x, 112); c.stroke(); }
    });
    if (dir < 0) { t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; }
    return Bloom.mark(new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: this.def.night ? .5 : .15 }), this.def.night ? .17 : 0);
  }
  itemGeos() {
    const car = new Parts();
    car.box(1.8, .62, 4.1, '#ffffff', { y: .72 }).box(1.55, .55, 2, '#2a2f36', { y: 1.28, z: -.2 }).box(1.6, .1, 1.7, '#ffffff', { y: 1.58, z: -.2 });
    car.box(1.7, .22, .12, '#cfc8bb', { y: .62, z: 2.08 }).box(1.7, .22, .12, '#cfc8bb', { y: .62, z: -2.08 });
    for (const x of [-.62, .62]) { car.box(.34, .2, .06, '#fff6cf', { x, y: .84, z: 2.06 }); car.box(.34, .18, .06, '#a8231a', { x, y: .84, z: -2.06 }); for (const z of [-1.25, 1.3]) car.cyl(.36, .36, .28, '#211d1b', { x: x * 1.4, y: .36, z, rz: Math.PI / 2 }, 10); }
    car.box(.9, .02, .7, '#8a4a28', { x: .3, y: 1.04, z: 1.4 }).box(.5, .02, .9, '#8a4a28', { x: -.4, y: 1.04, z: -1.6 });
    const crate = new Parts().box(1.35, 1.35, 1.35, '#b98144', { y: .7 });
    for (const y of [.1, 1.3]) crate.box(1.46, .18, 1.46, '#8a5a2b', { y });
    for (const x of [-.65, .65]) for (const z of [-.65, .65]) crate.box(.18, 1.3, .18, '#8a5a2b', { x, y: .7, z });
    const tnt = new Parts().cyl(.55, .55, 1.5, '#d42a17', { y: .75 }, 12);
    for (const y of [.06, .52, .98, 1.46]) tnt.cyl(.6, .6, .1, '#3a1410', { y }, 12);
    tnt.cyl(.57, .57, .3, '#ffd23a', { y: .75 }, 12).cyl(.03, .03, .5, '#efe6d2', { y: 1.7, rz: .3 }, 5);
    const coin = new Parts().cyl(.72, .72, .16, '#ffa800', { rx: Math.PI / 2 }, 12).cyl(.5, .5, .2, '#ffd040', { rx: Math.PI / 2 }, 12).box(.16, .56, .24, '#d98a10', {});
    const nitro = new Parts().cyl(.42, .42, 1.2, '#18b6d9', { rz: .25 }, 12).cyl(.44, .44, .24, '#f2fbff', { rz: .25 }, 12).add(new THREE.SphereGeometry(.42, 10, 6), '#0f86a3', { x: -.15, y: .6 }).cyl(.12, .12, .34, '#d8d8d8', { x: -.25, y: 1.05, rz: .25 }, 8).add(new THREE.TorusGeometry(.95, .07, 5, 22), '#bff4ff', {});
    const G = '#4f8a45', G2 = '#3f7439', cactus = new Parts().add(new THREE.CapsuleGeometry(.36, 2.7, 2, 6), G, { y: 1.6 });
    cactus.add(new THREE.CapsuleGeometry(.22, .7, 1, 5), G2, { x: .62, y: 1.6, rz: Math.PI / 2 }).add(new THREE.CapsuleGeometry(.23, .9, 1, 5), G, { x: 1, y: 2.1 });
    cactus.add(new THREE.CapsuleGeometry(.2, .6, 1, 5), G2, { x: -.55, y: 2, rz: Math.PI / 2 }).add(new THREE.CapsuleGeometry(.21, .7, 1, 5), G, { x: -.88, y: 2.4 }).add(new THREE.SphereGeometry(.16, 6, 5), '#e8508a', { y: 3.35 });
    const stake = new Parts().cyl(.09, .11, 1.5, '#fff1d6', { y: .75 }, 4).cyl(.13, .13, .42, '#e5341d', { y: 1.25 }, 4).cyl(.13, .13, .3, '#e5341d', { y: .55 }, 4);
    const sign = new THREE.PlaneGeometry(3.4, 1.7).rotateY(Math.PI).translate(0, 1.75, 0);
    return { car: car.build(), crate: crate.build(), tnt: tnt.build(), coin: coin.build(), nitro: nitro.build(), cactus: cactus.build(), stake: stake.build(), signR: sign, signL: sign.clone() };
  }
  writeItem(it) {
    const o = World.o || (World.o = new THREE.Object3D());
    o.position.set(it.x, it.y, it.z); o.rotation.set(it.rx, it.yaw, it.rz, 'YXZ');
    if (it.state === 2) o.scale.setScalar(0); else o.scale.set(it.k * (2 - it.squash) ** .3, it.k * it.squash, it.k * (2 - it.squash) ** .2);
    o.updateMatrix(); const m = this.types[it.type]; m.setMatrixAt(it.idx, o.matrix); m.instanceMatrix.needsUpdate = true;
    if (it.blobM) { const on = it.type === 'car' || it.state === 0; if (on !== it.blobOn) { it.blobOn = on; this.contacts.setMatrixAt(it.blob, on ? it.blobM : World.gone || (World.gone = new THREE.Matrix4().makeScale(0, 0, 0))); this.contacts.instanceMatrix.needsUpdate = true; } }
  }
  launch(it, vx, vy, vz) { it.state = 1; it.t = 0; it.vx = vx; it.vy = vy; it.vz = vz; it.wx = (Math.random() - .5) * 14; it.wz = (Math.random() - .5) * 14; }
  resetItem(it) { it.state = 0; it.t = 0; it.x = it.x0; it.y = it.y0; it.z = it.z0; it.rx = it.rz = 0; it.yaw = it.home; it.squash = 1; this.writeItem(it); }
  updateItems(dt, time, p) {
    for (const it of this.items) {
      const dx = it.x0 - p.x, dz = it.z0 - p.z, near = dx * dx + dz * dz;
      if (it.state === 0) {
        if ((it.type === 'coin' || it.type === 'nitro') && near < 16000) { it.yaw = time * 2.6 + it.s * .15; this.writeItem(it); }
        continue;
      }
      it.t += dt;
      if (it.type === 'car') { if (it.squash > .34) { it.squash = Math.max(.34, it.squash - dt * 6); this.writeItem(it); } }
      else if (it.state === 1) {
        it.vy -= 22 * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt; it.rx += it.wx * dt; it.rz += it.wz * dt;
        if (it.y < it.y0 - 1.5 || it.t > 2.2) it.state = 2;
        this.writeItem(it);
      }
      if (it.t > 9 && near > 9000) this.resetItem(it);
    }
  }
  updateCrowd(time, p) {
    const o0 = this.track; if (Math.hypot(p.x - o0.px[0], p.z - o0.pz[0]) > 170) return;
    const o = World.o || (World.o = new THREE.Object3D());
    this.crowdList.forEach((f, i) => { o.position.set(f.x, f.y + Math.abs(Math.sin(time * 6 + i * 1.7)) * .45, f.z); o.rotation.set(0, f.yaw, 0); o.scale.setScalar(f.s); o.updateMatrix(); this.crowd.setMatrixAt(i, o.matrix); });
    this.crowd.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.scene.traverse(m => {
      if (m.userData.keep) return;
      if (m.geometry) m.geometry.dispose();
      for (const q of [].concat(m.material || [])) { if (q.map) q.map.dispose(); if (q.normalMap) q.normalMap.dispose(); q.dispose(); }
      if (m.isInstancedMesh) m.dispose();
    });
    this.water.dispose(); this.sandNormal.dispose(); this.aoMap.dispose(); this.sun.dispose(); this.envRT.dispose();
  }
}

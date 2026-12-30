'use strict';
/* Dune Crushers - dust, sparks, debris, tyre marks and all sound (synthesised, no audio files). */

class Particles {
  constructor(max = 620, blend = {}) {
    this.max = max; this.i = 0; this.p = [];
    for (let k = 0; k < max; k++) this.p.push({ life: 0, max: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, a: 0, g: 0 });
    const g = this.geo = new THREE.BufferGeometry(), at = (n, s) => { const b = new THREE.BufferAttribute(new Float32Array(max * s), s); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); return b; };
    this.pos = at('position', 3); this.col = at('aCol', 4); this.siz = at('aSize', 1);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, ...blend, uniforms: { scale: { value: 500 }, cap: { value: 300 }, uNoise: Noise.tex },
      vertexShader: 'attribute vec4 aCol; attribute float aSize; varying vec4 vC; varying vec2 vS; uniform float scale, cap; void main(){ vC = aCol; float id = float(gl_VertexID); vS = fract(vec2(id * .731, id * .417)); vec4 m = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * m; gl_PointSize = aCol.a <= 0. ? 0. : min(cap, aSize * scale / max(.5, -m.z)); vC.a *= smoothstep(1.5, 6., -m.z); }',
      fragmentShader: `varying vec4 vC; varying vec2 vS; uniform sampler2D uNoise; void main(){ vec2 q = gl_PointCoord - .5; float r = length(q) * 2.; vec2 n = texture2D(uNoise, gl_PointCoord * .3 + vS).rg; float a = smoothstep(1., .1, r + (n.x - .45) * .95) * smoothstep(1., .8, r) * vC.a * (.75 + n.y * .5); if (a < .01) discard;
        gl_FragColor = vec4(vC.rgb * (.88 + n.x * .28 - q.y * .35), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
    });
    this.mesh = new THREE.Points(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = blend.blending ? 6 : 5; this.mesh.userData.keep = true;
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, color, a = .5, g = 0) {
    const k = this.i = (this.i + 1) % this.max, p = this.p[k];
    p.life = p.max = life; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.size = size; p.grow = grow; p.a = a; p.g = g;
    this.col.setXYZ(k, color.r, color.g, color.b);
  }
  update(dt) {
    const drag = Math.exp(-1.6 * dt);
    for (let k = 0; k < this.max; k++) {
      const p = this.p[k]; if (p.life <= 0) { if (p.y > -900) { p.y = -999; this.col.setW(k, 0); } continue; }
      p.life -= dt; p.vy -= p.g * dt; p.vx *= drag; p.vz *= drag; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt;
      const t = Math.max(0, p.life / p.max); this.pos.setXYZ(k, p.x, p.y, p.z); this.col.setW(k, p.a * t * Math.min(1, (1 - t) * 8 + .25)); this.siz.setX(k, p.size);
    }
    this.pos.needsUpdate = this.col.needsUpdate = this.siz.needsUpdate = true;
  }
  clear() { for (const p of this.p) p.life = 0; }
}

class Debris {
  constructor(max = 90) {
    this.max = max; this.i = 0; this.o = new THREE.Object3D(); this.c = new THREE.Color();
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), max); this.mesh.frustumCulled = false; this.mesh.userData.keep = true;
    this.p = []; for (let k = 0; k < max; k++) { this.p.push({ life: 0, r: [0, 0, 0], w: [0, 0, 0] }); this.mesh.setColorAt(k, this.c.set('#fff')); this.hide(k); }
  }
  hide(k) { this.o.scale.setScalar(0); this.o.updateMatrix(); this.mesh.setMatrixAt(k, this.o.matrix); this.mesh.instanceMatrix.needsUpdate = true; }
  burst(x, y, z, vx, vz, n, colors, power = 8) {
    const R = () => Math.random() - .5;
    for (let q = 0; q < n; q++) {
      const k = this.i = (this.i + 1) % this.max, p = this.p[k];
      Object.assign(p, { life: 1.1 + Math.random() * .7, x: x + R() * 2, y: y + Math.random(), z: z + R() * 2, vx: vx * .75 + R() * power * 1.6, vy: 3 + Math.random() * power, vz: vz * .75 + R() * power * 1.6, sx: .12 + Math.random() * .4, sy: .06 + Math.random() * .15, sz: .15 + Math.random() * .6, floor: y - .2 });
      p.r = [R() * 6, R() * 6, R() * 6]; p.w = [R() * 22, R() * 22, R() * 22]; this.mesh.setColorAt(k, this.c.set(colors[Math.random() * colors.length | 0]));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    for (let k = 0; k < this.max; k++) {
      const p = this.p[k]; if (p.life <= 0) continue;
      p.life -= dt; if (p.life <= 0) { this.hide(k); continue; }
      p.vy -= 22 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < p.floor && p.vy < 0) { p.y = p.floor; p.vy *= -.4; p.vx *= .6; p.vz *= .6; }
      const o = this.o, s = Math.min(1, p.life * 3); for (let i = 0; i < 3; i++) p.r[i] += p.w[i] * dt;
      o.position.set(p.x, p.y, p.z); o.rotation.set(...p.r); o.scale.set(p.sx * s, p.sy * s, p.sz * s); o.updateMatrix(); this.mesh.setMatrixAt(k, o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* Ring buffer of short dark quads laid behind each wheel pair. */
class TyreMarks {
  constructor(max = 900) {
    this.max = max; this.i = 0; this.last = new Map();
    const g = this.geo = new THREE.BufferGeometry(), I = []; this.pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage);
    for (let k = 0; k < max; k++) { const a = k * 4; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', this.pos); g.setIndex(I);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#e6dcd5', transparent: true, blending: THREE.MultiplyBlending, fog: false, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.mesh.frustumCulled = false; this.mesh.userData.keep = true;
  }
  clear() { this.pos.array.fill(0); this.pos.needsUpdate = true; this.last.clear(); }
  add(v) {
    const down = v.contacts > 1, rx = -Math.cos(v.yaw), rz = Math.sin(v.yaw), fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    for (const s of [0, 1]) {
      const key = v.i * 2 + s, q = s ? -1 : 1, cx = v.x + rx * TRACK_X * q - fx * BASE_Z, cz = v.z + rz * TRACK_X * q - fz * BASE_Z, y = v.gp[s ? 2 : 3] + .07;
      const now = [cx - rx * .36, y, cz - rz * .36, cx + rx * .36, y, cz + rz * .36], l = this.last.get(key);
      if (!down) { this.last.delete(key); continue; }
      if (!l) { this.last.set(key, now); continue; }
      const d = Math.hypot(now[0] - l[0], now[2] - l[2]); if (d < 1.3) continue;
      if (d < 6) { this.pos.array.set([...l, ...now], this.i * 12); this.i = (this.i + 1) % this.max; this.pos.needsUpdate = true; }
      this.last.set(key, now);
    }
  }
}

/* ---------------------------------------------------------------- sound */
const Sound = {
  ctx: null, muted: false,
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : .8;
    const comp = c.createDynamicsCompressor(); this.out.connect(comp); comp.connect(c.destination);
    const nb = this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Engine: two detuned saws and a sub, shaped by one filter
    this.eg = c.createGain(); this.eg.gain.value = 0; this.ef = c.createBiquadFilter(); this.ef.type = 'lowpass'; this.ef.frequency.value = 300; this.ef.Q.value = 3;
    this.eo = [['sawtooth', 1], ['sawtooth', 1.013], ['square', .5]].map(([t, m]) => { const o = c.createOscillator(), g = c.createGain(); o.type = t; g.gain.value = m === .5 ? .5 : .32; o.connect(g); g.connect(this.ef); o.start(); return [o, m]; });
    const lfo = c.createOscillator(), lg = c.createGain(); this.lfo = lfo; lfo.type = 'square'; lfo.frequency.value = 14; lg.gain.value = .16; const trem = c.createGain(); trem.gain.value = .8; lfo.connect(lg); lg.connect(trem.gain); lfo.start();
    this.ef.connect(trem); trem.connect(this.eg); this.eg.connect(this.out);
    this.wg = this.loop('bandpass', 700, .7); this.ng = this.loop('highpass', 1500, .5);
    this.mg = c.createGain(); this.mg.gain.value = .32; this.mg.connect(this.out);
    this.beat = 0; this.next = c.currentTime + .1; setInterval(() => this.sequence(), 60);
  },
  loop(type, f, q) { const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.out); s.start(); return g; },
  setMuted(m) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : .8, this.ctx.currentTime, .03); },
  engine(on, v, boost, air, slip) {
    if (!this.ctx) return; const t = this.ctx.currentTime, k = clamp(Math.abs(v) / 45, 0, 1.3), gear = (k * 3.6) % 1, f = 38 + k * 46 + gear * 30 + (air ? 26 : 0) + (boost ? 16 : 0);
    for (const [o, m] of this.eo) o.frequency.setTargetAtTime(f * m, t, .05);
    this.lfo.frequency.setTargetAtTime(f / 3.5, t, .05); this.ef.frequency.setTargetAtTime(260 + k * 800 + gear * 300 + (boost ? 500 : 0), t, .06);
    this.eg.gain.setTargetAtTime(on ? .2 + k * .06 : 0, t, .08); this.wg.gain.setTargetAtTime(on ? Math.min(.13, Math.abs(slip) * .012 + k * .03) : 0, t, .08); this.ng.gain.setTargetAtTime(on && boost ? .11 : 0, t, .06);
  },
  tone(type, f0, f1, dur, vol, when = 0, dest) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g); g.connect(dest || this.out); o.start(t); o.stop(t + dur + .02); },
  hiss(type, f, dur, vol, when = 0, dest) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime + when, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; b.type = type; b.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(b); b.connect(g); g.connect(dest || this.out); s.start(t, Math.random()); s.stop(t + dur + .02); },
  crush() { this.hiss('lowpass', 1400, .4, .7); this.hiss('bandpass', 3200, .22, .35, .03); this.tone('square', 110, 38, .28, .3); },
  smash() { this.hiss('bandpass', 1700, .18, .5); this.tone('triangle', 240, 80, .12, .25); },
  boom() { this.hiss('lowpass', 620, .9, 1); this.tone('sine', 130, 28, .7, .8); },
  thud(k) { this.tone('sine', 95, 34, .25, clamp(k * .05, .1, .6)); this.hiss('lowpass', 500, .2, clamp(k * .03, .05, .35)); },
  splash(k) { this.hiss('bandpass', 900, .55, .55 * k); this.hiss('highpass', 2600, .4, .3 * k, .05); this.tone('sine', 150, 50, .2, .25 * k); },
  coin() { this.tone('square', 988, 988, .06, .08); this.tone('square', 1319, 1319, .16, .08, .06); },
  pick() { this.tone('sawtooth', 220, 1100, .3, .14); this.hiss('highpass', 2500, .35, .15); },
  beep(go) { this.tone('square', go ? 880 : 440, go ? 880 : 440, go ? .5 : .16, .16); },
  click() { this.tone('triangle', 520, 380, .06, .15); },
  fanfare(win) { (win ? [392, 494, 587, 784, 587, 784] : [392, 349, 330, 262]).forEach((f, i) => this.tone('sawtooth', f, f, .24, .13, i * .14)); },
  /* A stomping desert-rock loop on a Phrygian dominant riff. */
  mode: 'menu',
  sequence() {
    const c = this.ctx; if (!c || c.state !== 'running') return; if (this.next < c.currentTime - .5) this.next = c.currentTime + .05;
    const race = this.mode === 'race', st = 60 / (race ? 148 : 104) / 4, riff = [0, 0, 12, 0, 1, 0, 4, 0, 5, 0, 4, 1, 0, 0, 1, 4], bars = [0, 0, 5, 1];
    while (this.next < c.currentTime + .2) {
      const i = this.beat % 16, bar = (this.beat >> 4) % 4, w = this.next - c.currentTime, n = 41.2 * Math.pow(2, (riff[i] + bars[bar]) / 12);
      if (race || i % 2 === 0) this.tone('sawtooth', n, n, st * 1.4, .2, w, this.mg);
      if (i % 8 === 0 || (race && i === 10)) this.tone('sine', 140, 42, .16, .8, w, this.mg);
      if (i % 8 === 4) { this.hiss('bandpass', 1900, .13, .45, w, this.mg); this.tone('triangle', 210, 130, .09, .3, w, this.mg); }
      if (race && i % 2 === 0) this.hiss('highpass', 7000, .035, .14, w, this.mg);
      if (bar === 3 && i % 4 === 2) { const l = n * 8; this.tone('square', l, l * .995, st * 2.4, .045, w, this.mg); }
      this.next += st; this.beat++;
    }
  }
};

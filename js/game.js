'use strict';
/* Dune Crushers - game flow: garage, race rules, rivals, controls, camera and HUD. */

(() => {
  const $ = id => document.getElementById(id), stage = $('stage');
  if (!window.THREE) { $('load').textContent = 'The 3D engine could not load. Check your internet connection and reload.'; return; }

  /* ------------------------------------------------ saved progress */
  const KEY = 'dune-crushers.v1';
  const save = Object.assign({ coins: 0, car: 0, track: 0, open: 1, best: {}, muted: false, taught: false }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })());
  save.open = TRACKS.length;      // every track is open from the start, in old saves too
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* private mode: play on without saving */ } };
  Sound.muted = save.muted;

  /* ------------------------------------------------ renderer */
  const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) { $('load').textContent = 'This browser is too old for the 3D graphics. Please update it and try again.'; return; }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;      // exposure and grade: see tone.js
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const camera = new THREE.PerspectiveCamera(70, .5, .5, 1400);
  const RATIOS = [2, 1.5, 1.15, .9]; let quality = 0, W = 1, H = 1;
  function resize() {
    W = stage.clientWidth || 1; H = stage.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, RATIOS[quality])); renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const px = H * renderer.getPixelRatio(); for (const q of [dust, embers]) { q.mat.uniforms.scale.value = px * .7; q.mat.uniforms.cap.value = px * .22; }
  }

  const fleet = new Fleet(), dust = new Particles(), embers = new Particles(240, Bloom.fire), debris = new Debris(), marks = new TyreMarks();
  Lens.wheels = fleet.wheels; const cars = SPECS.map((_, i) => new Vehicle(i));
  let world = null, me = cars[0], state = 'menu', time = 0, raceT = 0, countT = 0, endT = 0, shake = 0, dustC = new THREE.Color(), mapPath = null, stats = null, slowFrames = 0, frames = 0;
  const fire = ['#ffd76a', '#ff8a2a', '#ff4a1a'].map(c => new THREE.Color(c).multiplyScalar(2)), smoke = new THREE.Color('#3a302c'), spark = new THREE.Color('#ffe9a8').multiplyScalar(2.5), blue = new THREE.Color('#8fe9ff').multiplyScalar(2), sprayC = new THREE.Color();

  function loadTrack(i) {
    if (world && world.def === TRACKS[i]) return;
    if (world) { world.scene.remove(fleet.group, dust.mesh, embers.mesh, debris.mesh, marks.mesh); world.dispose(); }
    Tone.set(TRACKS[i].film, renderer); world = new World(TRACKS[i], renderer);
    world.scene.add(fleet.group, dust.mesh, embers.mesh, debris.mesh, marks.mesh); world.unmirrored.push(marks.mesh, dust.mesh, embers.mesh); world.water.on = world.mist.on = Bloom.on = quality < 2; Lens.on = quality < 1; Bloom.strength = world.def.bloom; Haze.set(world.def, world.sunDir); sprayC.set(world.def.water.spray);
    world.sun.castShadow = quality < 3; if (quality > 1) world.sun.shadow.radius = 0; fleet.setEnv(world.envRT); dustC.set(world.def.dust); Noise.dustColor.value.copy(dustC); Noise.skyLow.value.set(world.def.sky.low); Noise.skyMid.value.set(world.def.sky.mid); dust.clear(); embers.clear(); marks.clear();
    const T = world.track; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let k = 0; k < T.N; k++) { a = Math.min(a, T.px[k]); b = Math.max(b, T.px[k]); c = Math.min(c, T.pz[k]); d = Math.max(d, T.pz[k]); }
    const s = 176 / Math.max(b - a, d - c); mapPath = (x, z) => [104 - (x - (a + b) / 2) * s, 104 - (z - (c + d) / 2) * s];
  }

  /* ------------------------------------------------ screens */
  const show = id => { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id); };
  const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  const ord = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

  function trackIcon(def) {
    const p = new THREE.CatmullRomCurve3(def.pts.map(q => new THREE.Vector3(-q[0], 0, -q[1])), true, 'centripetal').getPoints(70);
    const xs = p.map(q => q.x), zs = p.map(q => q.z), x0 = Math.min(...xs), z0 = Math.min(...zs), k = 90 / Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0);
    return `<svg viewBox="0 0 100 100"><path d="M${p.map(q => ((q.x - x0) * k + 5).toFixed(1) + ' ' + ((q.z - z0) * k + 5).toFixed(1)).join('L')}Z"/></svg>`;
  }
  const icons = TRACKS.map(trackIcon);

  function menu() {
    state = 'menu'; Sound.mode = 'menu'; show('menu'); loadTrack(save.track);
    dust.clear(); embers.clear(); marks.clear(); for (const it of world.items) if (it.state) world.resetItem(it);
    pickCar(save.car);
  }
  let shown = 0;
  function pickCar(i) {
    shown = (i + SPECS.length) % SPECS.length; me = cars[shown];
    me.place(world.track, -9, 0); me.y += .8;
    save.car = shown; store();
    drawMenu();
  }
  function drawMenu() {
    const s = SPECS[shown], pct = (v, a, b) => `<div class="bar"><i style="width:${clamp((v - a) / (b - a), .08, 1) * 100}%"></i></div>`;
    $('coins').textContent = save.coins; $('vname').textContent = s.name; $('vkind').textContent = s.kind;
    $('stats').innerHTML = `Speed${pct(s.top, 37, 45.5)}Power${pct(s.acc, 12, 19.5)}Grip${pct(s.grip, 4.4, 6.4)}Weight${pct(s.mass, .6, 1.9)}`;
    $('tracks').innerHTML = TRACKS.map((t, i) => `<button class="trk${i === save.track ? ' on' : ''}" data-i="${i}">${icons[i]}<span>${t.name}</span><small>${save.best[t.id] ? `Best ${ord(save.best[t.id])}` : t.blurb}</small></button>`).join('');
    $('snd').innerHTML = `<svg width="24" height="22" fill="none" stroke="#fff1d6" stroke-width="2.6"><path d="M2 8v6h4l6 5V3L6 8z" fill="#fff1d6"/>${save.muted ? '<path d="m16 8 6 6m0-6-6 6"/>' : '<path d="M16 7q3 4 0 8M19.5 4q5.5 7 0 14"/>'}</svg>`;
  }

  /* ------------------------------------------------ race */
  function startRace() {
    const T = world.track, others = cars.filter(c => c !== cars[save.car]).sort((a, b) => b.spec.top - a.spec.top); me = cars[save.car];
    const grid = [...others]; grid.splice(5, 0, me);                         // start sixth: rivals ahead to hunt, some behind
    grid.forEach((v, k) => {
      v.place(T, -7 - Math.floor(k / 2) * 9 - (k % 2) * 4, k % 2 ? 4 : -4); v.nitro = v === me ? .5 : .35;
      v.ai = { lane: k % 2 ? 3.5 : -3.5, t: Math.random() * 2, skill: lerp(1, .93, k / 7) * world.def.pace };
    });
    for (const it of world.items) if (it.state) world.resetItem(it);
    dust.clear(); embers.clear(); marks.clear(); raceT = 0; endT = 0; countT = 3.6; stats = { coins: 0, crush: 0, air: 0, slams: 0, bestAir: 0 };
    cam.yaw = me.yaw; cam.snap = true; input.steer = 0; state = 'count'; Sound.mode = 'race'; show('hud'); $('pops').innerHTML = ''; lastCount = 4;
    tip(save.taught ? '' : 'Drag anywhere to steer. Your truck drives itself forward.', 5); drawHud(true);
  }
  let lastCount = 4, tipT = 0;
  function tip(s, t) { $('tip').textContent = s || $('tip').textContent; $('tip').classList.toggle('on', !!s); tipT = t; }
  function bigText(s) { const b = $('big'); b.textContent = s; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
  function pop(s, cls = '') { const p = $('pops'), d = document.createElement('div'); d.className = cls; d.textContent = s; p.prepend(d); while (p.children.length > 3) p.lastChild.remove(); setTimeout(() => d.remove(), 1250); }
  const buzz = n => { if (navigator.vibrate && !save.muted && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) try { navigator.vibrate(n); } catch (e) { /* not allowed yet */ } };

  function ranks() {
    const r = [...cars].sort((a, b) => (a.finished || 1e9) - (b.finished || 1e9) || b.prog - a.prog); r.forEach((v, i) => { v.rank = i + 1; }); return r;
  }
  function finish() {
    state = 'finish'; endT = 0; $('pops').innerHTML = ''; const win = me.rank <= 3; bigText(me.rank === 1 ? 'WIN!' : ord(me.rank)); Sound.fanfare(win); buzz([60, 40, 120]);
  }
  function results() {
    state = 'result'; const L = world.track.L * world.def.laps, order = ranks(), id = world.def.id, place = me.rank;
    const est = v => v.finished || raceT + Math.max(.4, (L - v.prog) / 36);
    const prize = Math.round([300, 230, 180, 130, 100, 80, 60, 50][place - 1] * world.def.reward), total = prize + stats.coins;
    save.coins += total;
    save.best[id] = Math.min(save.best[id] || 9, place); save.taught = true; store();
    $('rtitle').textContent = place === 1 ? 'You won!' : `${ord(place)} place`;
    $('rsub').textContent = world.def.name;
    $('board').innerHTML = order.map((v, i) => `<li class="${v === me ? 'me' : ''}"><span>${i + 1}</span><i style="background:${v.spec.paint}"></i><span>${v.spec.name}</span><span class="num">${fmt(est(v))}</span></li>`).join('');
    $('earn').innerHTML = `<span>Prize <b>${prize}</b></span><span>Track pickups <b>${stats.coins}</b></span><span>Cars crushed <b>${stats.crush}</b></span><span>Longest jump <b>${stats.bestAir.toFixed(1)}s</b></span><span class="tot"><i class="dot"></i>+${total}</span>`;
    show('result');
  }

  /* ------------------------------------------------ rivals */
  const aimO = {};
  function autopilot(v, dt) {
    const T = world.track, ai = v.ai || (v.ai = { lane: 0, t: 0, skill: 1 }), sp = Math.max(0, v.speed); ai.t -= dt;
    if (ai.t <= 0) { ai.t = 1.4 + Math.random() * 2.4; ai.lane = clamp(ai.lane + (Math.random() - .5) * 7, -6, 6); ai.boost = Math.random() < .4; }
    let lane = ai.lane;
    for (const it of world.items) if (it.type === 'tnt' && it.state === 0) { let g = it.s - v.loc.s; if (g < -9) g += T.L; if (g > 0 && g < 34 && Math.abs(it.d - lane) < 2.8) lane = it.d + (it.d > 0 ? -4 : 4); }
    for (const o of cars) if (o !== v) { const g = o.prog - v.prog; if (g > 0 && g < 13 && Math.abs(o.loc.d - lane) < 3.4 && o.speed < v.speed + 2) lane = clamp(o.loc.d + (v.loc.d > o.loc.d ? 4 : -4), -7, 7); }
    ai.smooth = ai.smooth === undefined ? v.loc.d : ai.smooth + (lane - ai.smooth) * Math.min(1, dt * 1.6);
    let k = 0; const reach = 8 + sp * .95; for (let q = 0; q < reach; q += 4) k = Math.max(k, Math.abs(T.lerpArr(T.k, v.loc.s + q)));
    T.at(v.loc.s + 9 + sp * .42, ai.smooth, aimO);
    const dy = wrapAngle(Math.atan2(aimO.x - v.x, aimO.z - v.z) - v.yaw); v.steer = clamp(-dy * 2.6, -1, 1);
    let want = 60; while (want > 13 && want * k > .84 * v.maxYaw(want)) want -= 1.5;
    v.thr = sp > want ? 0 : 1; v.brake = sp > want + 5 ? .7 : 0;
    const gap = v.prog - me.prog; v.pace = ai.skill * (v === me ? 1 : clamp(1 - gap * .0011, .86, 1.09)); v.nitro = Math.min(1, v.nitro + dt * .03);
    v.nitroOn = v !== me && k < .009 && (ai.boost && v.nitro > .25 || v.nitroOn && v.nitro > .02) && gap < 40;
    if (v.stuck > 2.2) v.respawn(T);
  }

  /* ------------------------------------------------ hitting things */
  function touchItems(v) {
    const T = world.track, mine = v === me, fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    for (const it of world.items) {
      if (it.state === 2 || (it.state === 1 && it.type !== 'car')) continue;
      const dx = it.x - v.x, dz = it.z - v.z; if (dx * dx + dz * dz > 30) continue;
      const f = dx * fx + dz * fz, r = -dx * fz + dz * fx, dy = v.y - it.y; if (Math.abs(f) > 2.5 + it.r || Math.abs(r) > 1.75 + it.r) continue;
      const near = Math.hypot(v.x - camera.position.x, v.z - camera.position.z) < 70;
      if (it.type === 'coin') { if (!mine || dy > 1.4 || dy < -4.6) continue; it.state = 2; world.writeItem(it); stats.coins += 5; v.nitro = Math.min(1, v.nitro + .025); Sound.coin(); for (let i = 0; i < 4; i++) embers.emit(it.x, it.y, it.z, (Math.random() - .5) * 6 + v.vx * .7, 3 + Math.random() * 3, (Math.random() - .5) * 6 + v.vz * .7, .4, .4, 0, spark, 1, 8); continue; }
      if (it.type === 'nitro') { if (dy > 1.4 || dy < -4.6) continue; it.state = 2; world.writeItem(it); v.nitro = Math.min(1, v.nitro + .45); if (mine) { pop('Nitro +', 'cool'); Sound.pick(); buzz(20); for (let i = 0; i < 12; i++) embers.emit(it.x, it.y, it.z, (Math.random() - .5) * 9 + v.vx, Math.random() * 6, (Math.random() - .5) * 9 + v.vz, .5, .7, .6, blue, .9, 5); } continue; }
      if (dy > (it.type === 'car' ? 1.6 : 2.2) || dy < -2) continue;
      if (it.type === 'car') {
        if (it.state === 1) { if (it.t > .5 && v.contacts && !it.hop) { it.hop = 1; setTimeout(() => { it.hop = 0; }, 600); v.vy += 1.6; } continue; }
        it.state = 1; it.t = 0; v.vy = Math.max(v.vy, 0) + 5.2; v.pr -= .9; v.rr += (r > 0 ? 1 : -1) * .7; v.vx *= .93; v.vz *= .93;
        if (near) { debris.burst(it.x, it.y + 1, it.z, v.vx, v.vz, 12, [it.color, it.color, '#2a2f36', '#bfe0ea'], 8); puff(it.x, it.y + .6, it.z, 7, 2.4, v.vx * .3, v.vz * .3); }
        if (mine) { stats.crush++; stats.coins += 15; v.nitro = Math.min(1, v.nitro + .12); pop('Car crush +15'); Sound.crush(); shake = Math.max(shake, .6); buzz(45); }
      } else if (it.type === 'tnt') {
        world.launch(it, 0, 0, 0); it.state = 2; world.writeItem(it); v.vy = Math.max(v.vy, 0) + 8; v.pr -= 1.6; v.rr += (r > 0 ? 1.6 : -1.6); v.vx *= .72; v.vz *= .72;
        if (near) { debris.burst(it.x, it.y + 1, it.z, v.vx * .4, v.vz * .4, 10, ['#d42a17', '#3a1410', '#ffd23a'], 12); for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, q = 3 + Math.random() * 9; embers.emit(it.x, it.y + 1, it.z, Math.cos(a) * q + v.vx * .5, Math.random() * 11, Math.sin(a) * q + v.vz * .5, .45 + Math.random() * .4, 1.6, 4, fire[i % 3], .9, 0); } for (let i = 0; i < 10; i++) dust.emit(it.x, it.y + 2, it.z, (Math.random() - .5) * 7, 3 + Math.random() * 5, (Math.random() - .5) * 7, 1.6, 2, 3, smoke, .55, 0); Sound.boom(); shake = Math.max(shake, mine ? 1.3 : .5); }
        if (mine) { pop('Boom!', 'hot'); buzz(110); }
      } else {
        const k = .75 + Math.random() * .5; world.launch(it, v.vx * k + (Math.random() - .5) * 6, 5 + Math.random() * 6, v.vz * k + (Math.random() - .5) * 6); v.vx *= .985; v.vz *= .985;
        if (near) debris.burst(it.x, it.y + 1, it.z, v.vx, v.vz, 4, it.type === 'cactus' ? ['#4f8a45', '#3f7439'] : it.type === 'crate' ? ['#b98144', '#8a5a2b'] : ['#ffc21a', '#1d1310'], 6);
        if (mine) { Sound.smash(); shake = Math.max(shake, it.type === 'stake' ? .06 : .22); v.nitro = Math.min(1, v.nitro + .015); if (it.type === 'crate') { stats.coins += 3; if (performance.now() - (stats.cr || 0) > 900) { stats.cr = performance.now(); pop('Smash!'); } } }
      }
    }
  }
  function onHit(a, b, v, stomp) {
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, y = Math.max(a.y, b.y) + 1.5;
    if (Math.hypot(x - camera.position.x, z - camera.position.z) < 80) { for (let i = 0; i < 8; i++) embers.emit(x, y, z, a.vx + (Math.random() - .5) * 14, Math.random() * 7, a.vz + (Math.random() - .5) * 14, .35, .28, 0, spark, 1, 18); if (v > 9) debris.burst(x, y, z, a.vx, a.vz, 4, [a.spec.paint, b.spec.paint, '#26211f'], 6); }
    if (a !== me && b !== me) return; const o = a === me ? b : a; Sound.crush(); shake = Math.max(shake, clamp(v * .05, .2, .9)); buzz(30);
    if (state !== 'race') return;
    if (stomp && a === me) { stats.coins += 40; me.nitro = Math.min(1, me.nitro + .3); pop(`Stomped ${o.spec.name} +40`, 'hot'); }
    else if (!stomp && v > 7 && me.speed > o.speed) { o.stun = .9; stats.coins += 10; stats.slams++; me.nitro = Math.min(1, me.nitro + .1); pop('Slam +10'); }
  }
  function puff(x, y, z, n, size, vx = 0, vz = 0, color = dustC) { for (let i = 0; i < n; i++) dust.emit(x + (Math.random() - .5) * 2, y, z + (Math.random() - .5) * 2, vx + (Math.random() - .5) * 7, 1 + Math.random() * 3, vz + (Math.random() - .5) * 7, .8 + Math.random() * .7, size, 3.4, color, .5); }
  /* A ring of droplets thrown outwards, with a little mist in the middle */
  function splash(v, k) {
    const n = Math.round(clamp(20 + k * 14, 20, 44) * (quality > 1 ? .5 : 1)), y = v.wet.y + .2;
    for (let i = 0; i < n; i++) { const a = i / n * TAU, q = (4 + Math.random() * 6) * (.7 + k * .3); dust.emit(v.x + Math.cos(a) * 1.8, y, v.z + Math.sin(a) * 1.8, v.vx * .6 + Math.cos(a) * q, (4 + Math.random() * 7) * (.7 + k * .3), v.vz * .6 + Math.sin(a) * q, .55 + Math.random() * .45, .12 + Math.random() * .1, .12, sprayC, 1, 18); }
    puff(v.x, y, v.z, 5, 1.1, v.vx * .6, v.vz * .6, sprayC);
  }
  function kickUp(v, dt) {
    const pool = world.track.wet(v.x, v.z), was = v.wet; v.wet = pool && v.y < pool.y + .5 && v.contacts ? pool : null;
    if (v.wet && !was && Math.abs(v.speed) > 8) {
      if (v === me) { Sound.splash(clamp(v.speed / 40, .3, 1)); shake = Math.max(shake, .2); buzz(20); }
      if (Math.hypot(v.x - camera.position.x, v.z - camera.position.z) < 95) splash(v, 1);
    }
    const far = Math.hypot(v.x - camera.position.x, v.z - camera.position.z); if (far > 95) return;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    if (v.wet && v.speed > 4) {
      v.dustT = (v.dustT || 0) + dt * (v === me ? 95 : 42) * (.3 + v.speed / 45) * (quality > 1 ? .5 : 1);
      while (v.dustT > 1) { v.dustT--; const s = Math.random() < .5 ? -1 : 1, e = Math.random() < .5 ? 1 : -1; const mist = Math.random() < .2; dust.emit(v.x + fx * 1.7 * e - fz * TRACK_X * s, v.wet.y + .2, v.z + fz * 1.7 * e + fx * TRACK_X * s, v.vx * .5 - fz * s * (2 + Math.random() * 5), 3 + Math.random() * 5.5, v.vz * .5 + fx * s * (2 + Math.random() * 5), .45 + Math.random() * .4, mist ? .6 : .1 + Math.random() * .1, mist ? 2.6 : .1, sprayC, mist ? .4 : .95, mist ? 6 : 17); }
    } else if (v.contacts && v.speed > 6) {
      v.dustT = (v.dustT || 0) + dt * (v === me ? 34 : 17) * (.4 + v.speed / 60 + Math.abs(v.slip) * .06) * (quality > 1 ? .6 : 1);
      while (v.dustT > 1) { v.dustT--; const s = Math.random() < .5 ? -1 : 1; dust.emit(v.x - fx * 2.1 - fz * TRACK_X * s, v.y + .35, v.z - fz * 2.1 + fx * TRACK_X * s, v.vx * .28 + (Math.random() - .5) * 3, 1.2 + Math.random() * 2.4, v.vz * .28 + (Math.random() - .5) * 3, .75 + Math.random() * .75, .9, 3.6 + Math.abs(v.slip) * .15, dustC, v.off ? .62 : .42); }
    }
    if (v.boosting && Math.random() < dt * 40) { const e = fleet.bodies[v.i].userData.flames[0].getWorldPosition(new THREE.Vector3()); embers.emit(e.x, e.y, e.z, v.vx * .7, Math.random(), v.vz * .7, .28, .55, 1.4, fire[Math.random() * 3 | 0], .7); }
    if (v.landed) { if (v.landed > 4) { if (v.wet) splash(v, v.landed / 6); else puff(v.x, v.y + .3, v.z, Math.min(16, v.landed | 0) + 3, 1.6, v.vx * .5, v.vz * .5); if (v === me) { Sound.thud(v.landed); shake = Math.max(shake, clamp(v.landed * .06, 0, .9)); buzz(25); } } }
  }

  /* ------------------------------------------------ controls */
  const input = { steer: 0, id: null, x0: 0, keys: {}, brake: false, nitro: false }, knob = $('knob');
  const press = (el, key) => {
    const off = () => { input[key] = false; el.classList.remove('on'); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } input[key] = true; el.classList.add('on'); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, off);
  };
  press($('brake'), 'brake'); press($('nitro'), 'nitro');
  const reach = () => Math.max(46, W * .17);
  stage.addEventListener('pointerdown', e => {
    Sound.start(); if (!['race', 'count'].includes(state) || input.id !== null || e.target.closest('button')) return;
    input.id = e.pointerId; input.x0 = e.clientX; input.drag = 0; const r = stage.getBoundingClientRect(); knob.style.cssText = `display:block;left:${e.clientX - r.left}px;top:${e.clientY - r.top}px`; knob.firstElementChild.style.transform = '';
  });
  window.addEventListener('pointermove', e => {
    if (e.pointerId !== input.id) return; const R = reach(); let d = e.clientX - input.x0; if (Math.abs(d) > R) { input.x0 = e.clientX - Math.sign(d) * R; d = Math.sign(d) * R; }
    input.drag = d / R; knob.firstElementChild.style.transform = `translateX(${input.drag * 48}px)`;
  });
  const lift = e => { if (e.pointerId === input.id) { input.id = null; input.drag = 0; knob.style.display = 'none'; } };
  window.addEventListener('pointerup', lift); window.addEventListener('pointercancel', lift);
  window.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase(); if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k) && state !== 'menu') e.preventDefault(); if (e.repeat) return; input.keys[k] = true; Sound.start();
    if (k === 'escape' || k === 'p') { if (state === 'race' || state === 'count') pause(); else if (state === 'paused') resume(); }
    if (k === 'r' && state === 'race') me.respawn(world.track);
    if (state === 'menu') { if (k === 'arrowleft') pickCar(shown - 1); if (k === 'arrowright') pickCar(shown + 1); if (k === 'enter' && document.activeElement.tagName !== 'BUTTON') $('go').click(); }
  });
  window.addEventListener('keyup', e => { input.keys[e.key.toLowerCase()] = false; });
  function drive(dt) {
    const K = input.keys, kb = (K.arrowright || K.d ? 1 : 0) - (K.arrowleft || K.a ? 1 : 0), d = input.id !== null ? Math.sign(input.drag) * Math.pow(Math.abs(input.drag), 1.25) : 0;
    let want = clamp(kb + d, -1, 1);
    if (Math.abs(want) < .06) { const T = world.track, i = T.loc = me.loc.i, a = Math.atan2(T.tx[(i + 4) % T.N], T.tz[(i + 4) % T.N]); const d = me.loc.d, back = clamp((clamp(d, -5, 5) - d) * .05, -.45, .45); want = clamp((wrapAngle(me.yaw - a) + back) * 1.5, -.5, .5); }   // hands off: hold the road's heading and ease back onto it
    input.steer += (want - input.steer) * Math.min(1, dt * (kb ? 7 : 14)); me.steer = input.steer;
    me.brake = input.brake || K.arrowdown || K.s ? 1 : 0; me.thr = 1; me.nitroOn = !!(input.nitro || K[' '] || K.shift) && !me.brake; me.pace = 1;
  }

  /* ------------------------------------------------ camera */
  const cam = { yaw: 0, x: 0, y: 0, z: 0, snap: true, fov: 70, orbit: 0 }, look = new THREE.Vector3();
  function moveCamera(dt) {
    let fov = 70;
    if (state === 'menu') {
      cam.orbit += dt * .32; const a = me.yaw + .65 + Math.sin(cam.orbit) * .95, R = 15 / clamp(camera.aspect / .46, .7, 1.15);
      camera.position.set(me.x + Math.sin(a) * R, me.y + 4.2, me.z + Math.cos(a) * R); look.set(me.x, me.y + 1.75, me.z); fov = 52;
      camera.setViewOffset(W, H, 0, H * .13, W, H);
    } else {
      if (camera.view && camera.view.enabled) camera.clearViewOffset();
      if (state === 'finish' || state === 'result') {
        cam.orbit += dt * .5; const a = me.yaw + 2.6 + cam.orbit, t = Math.min(1, dt * 2.4), tx = me.x + Math.sin(a) * 11, tz = me.z + Math.cos(a) * 11;
        cam.x += (tx - cam.x) * t + me.vx * dt * (1 - t); cam.z += (tz - cam.z) * t + me.vz * dt * (1 - t); cam.y += (me.y + 4.6 - cam.y) * t; look.set(me.x, me.y + 1.6, me.z);
      } else {
        const sp = Math.hypot(me.vx, me.vz), dir = sp > 6 && me.speed > 0 ? me.yaw + wrapAngle(Math.atan2(me.vx, me.vz) - me.yaw) * .45 : me.yaw;
        cam.yaw = cam.snap ? dir : cam.yaw + wrapAngle(dir - cam.yaw) * Math.min(1, dt * 5);
        const intro = state === 'count' ? sstep(1.2, 3.6, countT) : 0, yaw = cam.yaw + intro * 2.3, D = 13 - intro * 3.3 + (me.boosting ? 1.6 : 0), hgt = 7 - intro * 3.6;
        cam.D = cam.D === undefined || cam.snap ? D : cam.D + (D - cam.D) * Math.min(1, dt * 3);
        const ty = me.y + hgt; cam.y = cam.snap ? ty : cam.y + (ty - cam.y) * Math.min(1, dt * 7);
        cam.x = me.x - Math.sin(yaw) * cam.D; cam.z = me.z - Math.cos(yaw) * cam.D; cam.snap = false; cam.orbit = 0;
        const f = 8 * (1 - intro); look.set(me.x + Math.sin(cam.yaw) * f, me.y * .6 + (cam.y - hgt) * .4 + 1.7, me.z + Math.cos(cam.yaw) * f);
        fov = 70 + clamp(sp - 25, 0, 25) * .35 + (me.boosting ? 9 : 0);
      }
      shake *= Math.exp(-5 * dt); const j = shake * .5; cam.y = Math.max(cam.y, world.groundY(cam.x, cam.z) + 1.6);
      camera.position.set(cam.x + (Math.random() - .5) * j, cam.y + (Math.random() - .5) * j, cam.z + (Math.random() - .5) * j);
    }
    // Focus: a portrait lens in the menu and at the finish, pulling out to a gentle far blur for the race
    const D = Math.hypot(camera.position.x - me.x, camera.position.y - me.y, camera.position.z - me.z), pull = Math.min(1, dt * 3);
    if (state === 'menu') Lens.aim(D + 3, D + 34, .011, pull); else if (state === 'finish' || state === 'result') Lens.aim(D + 5, D + 60, .008, pull);
    else if (state === 'count') { const q = sstep(.6, 3, countT); Lens.aim(lerp(62, D + 5, q), lerp(260, D + 60, q), lerp(.0045, .008, q), pull); } else Lens.aim(me.boosting ? 44 : 62, me.boosting ? 200 : 260, me.boosting ? .0065 : .0045, pull);
    // Shutter: opens up with speed, further with nitro. Closed in the menu and on the grid.
    const quick = Math.hypot(me.vx, me.vz); Lens.track(cam.x, cam.y, cam.z, look, dt, state === 'menu' || state === 'count' ? 0 : .0085 * sstep(14, 42, quick) + (me.boosting ? .008 : 0));
    camera.lookAt(look); cam.fov += (fov - cam.fov) * Math.min(1, dt * 5); if (Math.abs(camera.fov - cam.fov) > .02) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  }

  /* ------------------------------------------------ HUD */
  const hud = { pos: $('pos').firstChild, lap: $('lap'), clock: $('clock').firstChild, coins: $('clock').querySelector('b'), speed: $('speed').firstChild, nitro: $('nitro') }, was = {};
  const put = (k, v) => { if (was[k] !== v) { was[k] = v; hud[k].textContent = v; } }, mg = $('map').getContext('2d'); let hudT = 0;
  function drawHud(force) {
    if (!force && time - hudT < .06) return; hudT = time; ranks(); const T = world.track, laps = world.def.laps;
    put('pos', me.rank); put('lap', `Lap ${clamp(Math.floor(me.prog / T.L) + 1, 1, laps)}/${laps}`); put('clock', fmt(raceT)); put('coins', stats.coins); put('speed', Math.round(Math.max(0, me.speed) * 4.3));
    hud.nitro.style.setProperty('--n', me.nitro.toFixed(3)); hud.nitro.classList.toggle('dry', me.nitro < .03);
    mg.clearRect(0, 0, 208, 208); mg.beginPath(); for (let i = 0; i < T.N; i += 6) mg.lineTo(...mapPath(T.px[i], T.pz[i])); mg.closePath(); mg.lineJoin = 'round'; mg.lineWidth = 15; mg.strokeStyle = 'rgba(29,19,16,.75)'; mg.stroke(); mg.lineWidth = 6; mg.strokeStyle = '#fff1d6'; mg.stroke();
    for (const v of [...cars.filter(c => c !== me), me]) { const [x, y] = mapPath(v.x, v.z); mg.beginPath(); mg.arc(x, y, v === me ? 12 : 7, 0, TAU); mg.fillStyle = v === me ? '#ffc21a' : v.spec.paint; mg.fill(); mg.lineWidth = 3; mg.strokeStyle = '#1d1310'; mg.stroke(); }
  }

  /* ------------------------------------------------ main step */
  let lapSeen = 0, wrong = 0, lessons = 0;
  function tick(dt) {
    time += dt; const T = world.track;
    if (state === 'menu') { me.thr = 0; me.brake = 0; me.steer = Math.sin(time * .8) * .7; me.vx = me.vz = 0; const n = Math.ceil(dt * 120); for (let k = 0; k < n; k++) me.step(dt / n, world); me.vx = me.vz = 0; }
    else if (state !== 'paused' && state !== 'result') {
      if (state === 'count') {
        countT -= dt; const c = Math.ceil(countT - .0); if (c < lastCount && c > 0 && c <= 3) { lastCount = c; bigText(c); Sound.beep(false); }
        if (countT <= 0) { state = 'race'; lapSeen = 0; lessons = save.taught ? 9 : 0; bigText('GO!'); Sound.beep(true); me.pr -= 1.4; }
        for (const v of cars) { v.thr = 0; v.brake = 0; v.steer = 0; v.vx *= .9; v.vz *= .9; }
      } else {
        raceT += dt; for (const v of cars) if (v !== me || state === 'finish') autopilot(v, dt); if (state === 'race') { if (game.auto) { autopilot(me, dt); me.nitroOn = game.auto === 'boost' && me.contacts > 1 && me.nitro > (me.boosting ? .02 : .4) && Math.abs(me.steer) < .5; } else drive(dt); } else me.nitroOn = false;
      }
      const n = Math.max(1, Math.ceil(dt * 120));
      for (const v of cars) v.landed = 0;
      for (let k = 0; k < n; k++) { for (const v of cars) v.step(dt / n, world); for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) collidePair(cars[a], cars[b], onHit); }
      const L = T.L * world.def.laps;
      for (const v of cars) {
        if (state !== 'count') touchItems(v); kickUp(v, dt); if (v.wet) { marks.last.delete(v.i * 2); marks.last.delete(v.i * 2 + 1); } else marks.add(v);
        if (v.bump) { if (v === me) { Sound.crush(); shake = Math.max(shake, .5); } puff(v.x, v.y + 1, v.z, 6, 1.2); v.bump = 0; }
        if (!v.finished && v.prog >= L) v.finished = raceT;
      }
      if (state === 'race') raceRules(dt);
      if (state === 'finish') { endT += dt; if (endT > 2.8) results(); }
      drawHud();
    } else if (state === 'result') { for (const v of cars) { autopilot(v, dt); v.nitroOn = false; } const n = Math.max(1, Math.ceil(dt * 120)); for (let k = 0; k < n; k++) { for (const v of cars) v.step(dt / n, world); for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) collidePair(cars[a], cars[b], () => {}); } for (const v of cars) kickUp(v, dt); }
    if (state !== 'paused') { world.updateItems(dt, time, me); world.updateCrowd(time, me); dust.update(dt); embers.update(dt); debris.update(dt); }
    world.water.time.value = time % 600;
    Noise.dirt.value = state === 'menu' ? .1 : clamp(.12 + raceT * .012, .12, 1);   // trucks get dirtier as the race goes on
    cars.forEach((v, i) => {
      fleet.sync(v, i, state !== 'menu' || v === me); for (const f of fleet.bodies[i].userData.flames) { f.visible = !!v.boosting; f.scale.set(1, 1, .75 + Math.random() * .6); }
    });
    if (state !== 'paused') moveCamera(dt);
    world.follow(me, Math.sin(state === 'menu' ? me.yaw : cam.yaw) * (state === 'menu' ? 0 : 1), Math.cos(cam.yaw) * (state === 'menu' ? 0 : 1), camera.position);
    const on = ['race', 'finish', 'count'].includes(state); Sound.engine(on, state === 'count' ? 8 + Math.sin(time * 9) * 7 : me.speed, me.boosting, !me.contacts, me.contacts ? me.slip : 0);
    $('rush').style.opacity = state === 'race' && me.boosting ? .55 : 0;
    if (tipT > 0 && (tipT -= dt) <= 0) tip('', 0);
  }
  function raceRules(dt) {
    const T = world.track;
    if (me.lastAir && me.contacts > 1) { const a = me.lastAir; me.lastAir = 0; if (a > .9) { const c = Math.round(a * 15); stats.coins += c; stats.bestAir = Math.max(stats.bestAir, a); me.nitro = Math.min(1, me.nitro + a * .14); pop(`Big air ${a.toFixed(1)}s +${c}`, 'cool'); } }
    const lap = Math.floor(me.prog / T.L); if (lap > lapSeen) { lapSeen = lap; if (lap === world.def.laps - 1) { bigText('Last lap'); $('big').style.fontSize = '84px'; setTimeout(() => { $('big').style.fontSize = ''; }, 900); Sound.beep(true); } }
    const i = me.loc.i, face = Math.sin(me.yaw) * T.tx[i] + Math.cos(me.yaw) * T.tz[i]; wrong = face < -.35 ? wrong + dt : 0; if (wrong > 1.2) { tip('Wrong way. Turning you around.', 1.2); if (wrong > 3) { me.respawn(T); wrong = 0; cam.snap = true; } }
    if (me.stuck > 2.5 && !me.brake) { me.respawn(T); cam.snap = true; }
    if (lessons === 0 && raceT > 6) { lessons = 1; tip('Hold Nitro for a boost. Crush cars and jump to refill it.', 5); } else if (lessons === 1 && raceT > 15) { lessons = 2; tip('Hold Brake while turning to drift through tight bends.', 5); }
    if (me.finished) { ranks(); finish(); }
  }

  /* ------------------------------------------------ buttons */
  let before = 'race';
  function pause() { before = state; state = 'paused'; show('paused'); Sound.engine(false, 0, false, false, 0); }
  function resume() { state = before; show('hud'); last = 0; }
  const click = (id, fn) => $(id).addEventListener('click', e => { Sound.start(); Sound.click(); fn(e); });
  click('pause', pause); click('resume', resume); click('restart', startRace); click('quit', menu); click('again', startRace); click('garage', menu);
  click('prev', () => pickCar(shown - 1)); click('next', () => pickCar(shown + 1));
  click('snd', () => { save.muted = !save.muted; Sound.setMuted(save.muted); store(); drawMenu(); });
  click('go', startRace);
  click('tracks', e => {
    const b = e.target.closest('.trk'); if (!b) return; const i = +b.dataset.i; if (i === save.track) return; save.track = i; store(); drawMenu();
    $('load').textContent = `Driving to ${TRACKS[i].name}…`; $('load').classList.add('on'); setTimeout(() => { menu(); }, 40);
  });
  let sw = null; $('swipe').addEventListener('pointerdown', e => { sw = e.clientX; }); window.addEventListener('pointerup', e => { if (sw !== null && state === 'menu' && Math.abs(e.clientX - sw) > 45) pickCar(shown + (e.clientX < sw ? 1 : -1)); sw = null; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'race' || state === 'count') pause(); if (Sound.ctx) Sound.ctx.suspend(); } else if (Sound.ctx) Sound.ctx.resume(); });
  window.addEventListener('resize', resize); new ResizeObserver(resize).observe(stage);
  $('view').addEventListener('webglcontextlost', e => { e.preventDefault(); $('load').textContent = 'The graphics were interrupted. Reload to carry on.'; $('load').classList.add('on'); });

  /* ------------------------------------------------ loop */
  const draw = () => { world.mist.update(fleet, time % 3600); world.water.render(renderer, camera); Bloom.render(renderer, Lens.render(renderer, world.scene, camera, cars)); };
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame); const raw = last ? (now - last) / 1000 : 1 / 60; last = now; if (game.hold) return;
    tick(clamp(raw, .001, .05)); draw();
    if (state === 'race' && raw < .25) { frames++; if (raw > 1 / 42) slowFrames++; if (frames >= 90) { if (slowFrames > 50 && quality < 3) { quality++; Lens.on = false; resize(); if (quality === 2) { world.sun.shadow.radius = 0; world.water.on = world.mist.on = Bloom.on = false; } if (quality === 3) { world.sun.castShadow = false; Noise.detail.value = 0; } } frames = slowFrames = 0; } }
  }
  const game = window.DuneCrushers = { auto: false, hold: false, tick, cars, save, get world() { return world; }, get state() { return state; }, get me() { return me; }, get stats() { return stats; }, get raceT() { return raceT; }, get quality() { return quality; }, renderer, camera, startRace, menu, render: draw, pickCar };
  setTimeout(() => { save.track = Math.min(save.track, save.open - 1); resize(); menu(); requestAnimationFrame(frame); }, 30);
})();

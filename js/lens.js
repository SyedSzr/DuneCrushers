'use strict';
/* Dune Crushers - depth of field and motion blur. The camera focuses on your truck; what lies far behind it melts into soft round blur.
     1. the frame is drawn into a smoothed picture that also keeps the distance of every pixel
     2. at half size, far pixels are spread over a round lens shape. Each counts by its own blur, so sharp trucks never
        smear into the background, and light sources count extra: far lamps and stars open up into little discs
     3. sharp and blurred pictures are mixed by distance onto the screen
   Nothing in front of the focus is blurred, so the road ahead and its obstacles stay readable.
   Motion blur: from its distance, every pixel's place in the world is known, and so is where the camera saw that place a moment
   ago (while the shutter was open). The gap is the streak. Pixels inside a truck's box move with that truck, so your own truck
   stays sharp. Pixels on a wheel also turn with it: the top of a tyre streaks forward, the bottom moves with the ground.
   Streaks only mix pixels moving the same way, so trucks never smear into the ground. */

const Lens = {
  on: true, start: 60, end: 240, size: .004, TAPS: 22, view: new THREE.Vector2(), shutter: 0, spin: 1, wheels: null, REACH: .045, calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
  /* Glide towards a new focus: blur begins at `start` metres and is full at `end`; `size` is its radius as a share of the screen height */
  aim(start, end, size, k = 1) { this.start += (start - this.start) * k; this.end += (end - this.end) * k; this.size += (size - this.size) * k; },
  init() {
    const vs = 'varying vec2 vU; void main() { vU = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', U = this.u = { t: { value: null }, z: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, foc: { value: new THREE.Vector4() }, rad: { value: new THREE.Vector2() },
      m: { value: null }, asp: { value: 1 }, now: { value: new THREE.Matrix4() }, was: { value: new THREE.Matrix4() }, box: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0)) }, vel: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
      hub: { value: Array.from({ length: 32 }, () => new THREE.Vector4(0, -999, 0, 0)) }, axle: { value: Array.from({ length: 32 }, () => new THREE.Vector3(1, 0, 0)) } };
    this.old = new THREE.PerspectiveCamera(); this.qa = new THREE.Quaternion(); this.qb = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.pose = { p: new THREE.Vector3(), q: new THREE.Quaternion(), on: false }; this.tmp = new THREE.PerspectiveCamera(); this.move = new THREE.Vector3(); this.turn = new THREE.Quaternion();
    const make = fs => new THREE.ShaderMaterial({
      vertexShader: vs, uniforms: U, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
      fragmentShader: `varying vec2 vU; uniform sampler2D t, b; uniform highp sampler2D z; uniform vec2 px, rad; uniform vec4 foc;      // foc = blur start, blur end, near, far
        float blurAt(vec2 p) { highp float d = texture2D(z, p).r; d = foc.z * foc.w / (foc.w - d * (foc.w - foc.z)); return smoothstep(foc.x, foc.y, d); }` + fs
    });
    this.far = make(`vec4 g(vec2 o) { vec2 p = vU + o * px; vec4 c = texture2D(t, p); float w = blurAt(p) * (1. + 5. * (1. - c.a)); return vec4(c.rgb * w, w); }
      void main() { gl_FragColor = (g(vec2(-.5)) + g(vec2(.5, -.5)) + g(vec2(-.5, .5)) + g(vec2(.5))) * .25; }`);
    this.disc = make(`void main() {
        vec4 s = texture2D(b, vU); float k = blurAt(vU); vec2 r = rad * max(k, .15);
        for (int i = 1; i < ${this.TAPS}; i++) { float f = float(i), a = f * 2.39996; s += texture2D(b, vU + vec2(cos(a), sin(a)) * sqrt(f / ${this.TAPS}.) * r); }
        gl_FragColor = s / ${this.TAPS}.;
      }`);
    // Streak of every pixel in screen heights, packed into 0..1
    this.motion = make(`uniform highp mat4 now, was; uniform highp vec4 box[8]; uniform highp vec3 vel[8]; uniform highp vec4 hub[32]; uniform vec3 axle[32]; uniform float asp;      // box = truck x, y, z, heading; vel = distance moved while the shutter was open; hub = wheel x, y, z, angle turned
      void main() {
        highp vec4 P = now * vec4(vec3(vU, texture2D(z, vU).r) * 2. - 1., 1.); P /= P.w; highp vec3 w = P.xyz; float edge = 0.;
        for (int i = 0; i < 8; i++) { highp vec3 d = P.xyz - box[i].xyz; float c = cos(box[i].w), s = sin(box[i].w); vec3 l = abs(vec3(d.x * c - d.z * s, d.y - 2.2, d.x * s + d.z * c)); 
          if (l.x < 2.3 && l.y < 3.2 && l.z < 3.3) {
            bool on = l.y < 2.1;
            for (int k = i * 4; k < i * 4 + 4; k++) { highp vec3 r = P.xyz - hub[k].xyz; float a = dot(r, axle[k]), far = dot(r, r) - a * a; if (abs(a) < .48 && far < 1.07) { edge = step(.8, far); w -= cross(axle[k], r) * hub[k].w; on = true; break; } }
            if (on) { w -= vel[i]; break; }
          }
        }
        highp vec4 q = was * vec4(w, 1.); vec2 v = (vU - (q.xy / max(q.w, .1) * .5 + .5)) * vec2(asp, 1.); float n = length(v); v *= min(1., ${this.REACH} / max(n, 1e-5)) / ${this.REACH};
        gl_FragColor = vec4(v * .5 + .5, edge, 1.);      // edge: spinning tread blocks, which also let the view between them show through
      }`);
    // Two versions of the last step, so slow moments don't pay for streaks
    const mix = moving => make((moving ? '\n#define STREAK\n' : '') + `
      #ifdef STREAK
      uniform sampler2D m; uniform float asp;
      vec2 go(vec2 p) { return (texture2D(m, p).rg * 2. - 1.) * ${this.REACH}; }
      #endif
      void main() {
        vec3 c = texture2D(t, vU).rgb;
        #ifdef STREAK
        {
          vec2 v = go(vU); float n = length(v), edge = texture2D(m, vU).b;
          if (n > px.y * 1.5) {
            vec2 st = v / vec2(asp, 1.); float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), sum = 1.;
            for (int i = 0; i < 9; i++) { vec2 p = vU + st * ((float(i) + j) / 9. - .5); float w = max(edge, smoothstep(.25, .7, dot(go(p), v) / (n * n))); c += texture2D(t, p).rgb * w; sum += w; }
            c /= sum;
          }
        }
        #endif
        float k = min(1., blurAt(vU) * 5.);
        if (k > .003) { vec4 s = texture2D(b, vU + px * vec2(1.5, .5)) + texture2D(b, vU + px * vec2(-.5, 1.5)) + texture2D(b, vU + px * vec2(-1.5, -.5)) + texture2D(b, vU + px * vec2(.5, -1.5)); if (s.a > .002) c = mix(c, s.rgb / s.a, k); }
        gl_FragColor = vec4(c, 1.);
      }`);
    this.still = mix(false); this.mix = mix(true);
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), this.far); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad); this.cam = new THREE.Camera();
  },
  fit(w, h, r) {
    this.w = w; this.h = h; this.free(); const deep = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
    // Marked like the water's mirror, so three.js reuses the shaders already compiled for the screen
    const p = this.pic = new THREE.WebGLRenderTarget(w, h, { samples: 4, colorSpace: THREE.SRGBColorSpace, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); p.isXRRenderTarget = true; p.texture.internalFormat = 'RGBA8';
    this.way = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.half = [0, 1].map(() => new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), { depthBuffer: false, type: deep ? THREE.HalfFloatType : THREE.UnsignedByteType }));
  },
  free() { if (this.pic) { this.pic.depthTexture.dispose(); this.pic.dispose(); this.way.dispose(); for (const q of this.half) q.dispose(); this.pic = null; } },
  pass(r, mat, to) { this.quad.material = mat; r.setRenderTarget(to); r.render(this.scene, this.cam); },
  /* Call after the camera has moved. (x, y, z) and `look` are its place and target without crash shake, so bumps don't smear the picture. */
  track(x, y, z, look, dt, shutter) {
    if (!this.quad) this.init(); const o = this.pose, t = this.tmp; t.position.set(x, y, z); t.lookAt(look);
    this.shutter += ((this.calm ? 0 : shutter) - this.shutter) * Math.min(1, dt * 4);
    if (!o.on || o.p.distanceTo(t.position) > 6) { this.move.set(0, 0, 0); this.turn.identity(); }                      // a cut, not a move
    else { this.move.subVectors(t.position, o.p).divideScalar(dt); this.turn.copy(o.q).multiply(this.qa.copy(t.quaternion).invert()); this.qb.identity(); this.turn.copy(this.qb.slerp(this.turn, Math.min(1, this.shutter / dt) * .5)); }      // turning streaks at half strength, to keep corners readable
    o.p.copy(t.position); o.q.copy(t.quaternion); o.on = true;
  },
  /* Where everything was when the shutter opened */
  streaks(camera, cars) {
    const u = this.u, c = this.old, s = this.shutter; if (s < .0008) return false;
    camera.updateMatrixWorld(); u.asp.value = camera.aspect; u.now.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    c.position.copy(camera.position).addScaledVector(this.move, -s); c.quaternion.copy(this.turn).multiply(camera.quaternion); c.updateMatrixWorld(); u.was.value.multiplyMatrices(camera.projectionMatrix, c.matrixWorldInverse);
    cars.forEach((v, i) => { u.box.value[i].set(v.x, v.y, v.z, v.yaw); u.vel.value[i].set(v.vx, v.vy, v.vz).multiplyScalar(s); });
    if (this.wheels) for (let k = 0, m = this.wheels.instanceMatrix.array; k < 32; k++) { const j = k * 16; u.hub.value[k].set(m[j + 12], m[j + 13], m[j + 14], cars[k >> 2].speed / WHEEL_R * s * this.spin); u.axle.value[k].set(m[j], m[j + 1], m[j + 2]); }
    return true;
  },
  /* Draws the scene through the lens onto the screen. Returns the sharp picture, which still carries the light marks for bloom. */
  render(r, scene, camera, cars) {
    if (!this.on) { if (this.pic) { this.free(); this.w = 0; } r.render(scene, camera); return null; }
    if (!this.quad) this.init(); const v = r.getDrawingBufferSize(this.view); if (this.w !== v.x || this.h !== v.y) this.fit(v.x, v.y, r);
    const u = this.u, p = this.pic, [a, b] = this.half; r.setRenderTarget(p); r.render(scene, camera);
    u.t.value = p.texture; u.z.value = p.depthTexture; u.px.value.set(1 / v.x, 1 / v.y); u.foc.value.set(this.start, this.end, camera.near, camera.far); u.rad.value.set(this.size * v.y / v.x, this.size);
    const auto = r.autoClear; r.autoClear = false; u.b.value = null; this.pass(r, this.far, a); u.b.value = a.texture; this.pass(r, this.disc, b); u.b.value = b.texture;
    const fast = this.streaks(camera, cars); if (fast || !this.warm) { u.m.value = null; this.pass(r, this.motion, this.way); u.m.value = this.way.texture; }
    if (!fast && !this.warm) this.pass(r, this.mix, null); this.warm = true;      // prepare the streak shaders on the very first frame, in the menu, not mid-race
    this.pass(r, fast ? this.mix : this.still, null); r.autoClear = auto;
    return p.texture;
  }
};

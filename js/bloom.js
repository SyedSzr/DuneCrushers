'use strict';
/* Dune Crushers - emissive bloom. Only real light sources glow, never pale sand or white paint.
   While the frame is drawn, glowing things write 1 - glow into the picture's alpha channel (everything else writes 1), so
   they are hidden correctly behind other objects at no extra cost. Afterwards:
     1. copy the finished frame, keep only the marked pixels, at a quarter of the size
     2. shrink and blur it in three steps, then grow it back, adding every step: a tight core with a wide soft halo
     3. lay that light over the frame, and reset alpha to 1 */

const Bloom = {
  on: true, strength: 1, spread: 1.9, LEVELS: 4, rts: [], size: new THREE.Vector2(), at: new THREE.Vector2(),
  /* Make a material glow. `amount` 0..1 is scaled by how bright the pixel is. */
  mark(mat, amount) {
    const before = mat.onBeforeCompile, key = mat.customProgramCacheKey, k = { value: amount };
    mat.onBeforeCompile = function (sh, r) {
      before.call(this, sh, r); sh.uniforms.uGlowing = k;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n uniform float uGlowing;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 1. - uGlowing * max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b);');
    };
    mat.customProgramCacheKey = function () { return key.call(this) + '-glow'; };
    return mat;
  },
  /* Blending for see-through lights: both mark the pixel by lowering alpha. `light` adds colour (flames), `fire` covers what is behind it (sparks, explosions) */
  light: { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor },
  get fire() { return { ...this.light, blendDst: THREE.OneMinusSrcAlphaFactor }; },
  init() {
    const vs = 'varying vec2 vU; void main() { vU = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
    const make = (fs, o = {}) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: 'varying vec2 vU; uniform sampler2D t; uniform vec2 px; uniform float k;' + fs, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false, fog: false, ...o });
    this.pick = make('vec3 g(vec2 o) { vec4 c = texture2D(t, vU + o * px); return c.rgb * (1. - c.a); } void main() { gl_FragColor = vec4((g(vec2(-1.)) + g(vec2(1., -1.)) + g(vec2(-1., 1.)) + g(vec2(1.))) * .25 * k, 1.); }');
    this.down = make('vec3 g(vec2 o) { return texture2D(t, vU + o * px).rgb; } void main() { gl_FragColor = vec4((g(vec2(0.)) * 4. + g(vec2(-1.)) + g(vec2(1., -1.)) + g(vec2(-1., 1.)) + g(vec2(1.))) * .125, 1.); }');
    const tent = 'vec3 g(vec2 o) { return texture2D(t, vU + o * px).rgb; } vec3 soft() { return (g(vec2(-1., 0.)) + g(vec2(1., 0.)) + g(vec2(0., -1.)) + g(vec2(0., 1.)) + (g(vec2(-.5)) + g(vec2(.5, -.5)) + g(vec2(-.5, .5)) + g(vec2(.5))) * 2.) / 12.; }';
    this.up = make(tent + 'void main() { gl_FragColor = vec4(soft() * k, 1.); }', { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    // Squeeze strong glow by its brightest channel so fire stays orange, then screen blend: brightens softly and never burns out. Alpha ends at 1 everywhere.
    this.lay = make(tent + 'void main() { vec3 c = soft() * k; float m = max(max(c.r, c.g), max(c.b, 1e-4)); gl_FragColor = vec4(c * .8 * (1. - exp(-m * 1.25)) / m, 1.); }', { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor });
    this.seal = make('void main() { gl_FragColor = vec4(0., 0., 0., 1.); }', { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), this.pick); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad); this.cam = new THREE.Camera();
  },
  fit(w, h, r) {
    const deep = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');      // headroom above white, where the phone can do it
    this.w = w; this.h = h; if (this.copy) this.copy.dispose(); for (const r of this.rts) r.dispose();
    this.copy = new THREE.FramebufferTexture(w, h); this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter; this.copy.generateMipmaps = false;
    this.rts = []; for (let i = 0, a = w >> 2, b = h >> 2; i < this.LEVELS; i++, a >>= 1, b >>= 1) this.rts.push(new THREE.WebGLRenderTarget(Math.max(2, a), Math.max(2, b), { depthBuffer: false, generateMipmaps: false, type: deep ? THREE.HalfFloatType : THREE.UnsignedByteType }));
  },
  pass(r, mat, from, to, k) {
    const im = from.image, u = mat.uniforms; u.t.value = from; u.px.value.set(1 / im.width, 1 / im.height); u.k.value = k; this.quad.material = mat; r.setRenderTarget(to); r.render(this.scene, this.cam);
  },
  /* Call straight after the frame has been drawn to the screen. `pic` = the marked frame, when the lens has already kept one */
  render(r, pic) {
    if (!this.quad) this.init();
    if (!this.on) { const auto = r.autoClear; r.autoClear = false; this.quad.material = this.seal; r.setRenderTarget(null); r.render(this.scene, this.cam); r.autoClear = auto; return; }      // only resets alpha
    r.getDrawingBufferSize(this.size); if (this.w !== this.size.x || this.h !== this.size.y) this.fit(this.size.x, this.size.y, r);
    const R = this.rts, n = R.length, auto = r.autoClear; if (!pic) r.copyFramebufferToTexture(this.at, this.copy); r.autoClear = false;
    this.pass(r, this.pick, pic || this.copy, R[0], 1); for (let i = 1; i < n; i++) this.pass(r, this.down, R[i - 1].texture, R[i], 1);
    for (let i = n - 1; i > 0; i--) this.pass(r, this.up, R[i].texture, R[i - 1], this.spread);      // small lamps fade as they shrink, so each wider step is boosted
    this.pass(r, this.lay, R[0].texture, null, this.strength); r.autoClear = auto;
  }
};

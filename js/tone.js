'use strict';
/* Dune Crushers - film look. three.js's ACES filmic curve turns scene brightness into screen colour: highlights roll off
   softly towards white instead of clipping, and shadows keep a gentle toe.
   This adds a small grade in front of the curve (white balance, saturation, contrast), set for each track along with its
   exposure. It runs inside every material's existing tone mapping step, so there is no extra full-screen pass. */

const Tone = {
  balance: { value: new THREE.Vector3(1, 1, 1) }, mood: { value: new THREE.Vector2(1, 1) }, exposure: 1,      // mood = saturation, contrast
  attach(sh) { sh.uniforms.uToneBal = this.balance; sh.uniforms.uToneMood = this.mood; },
  set(film, renderer) { this.balance.value.set(...film.balance); this.mood.value.set(film.sat, film.contrast); this.exposure = renderer.toneMappingExposure = film.exposure; },
  install() {
    const C = THREE.ShaderChunk, at = 'vec3 ACESFilmicToneMapping( vec3 color ) {', line = 'color *= toneMappingExposure / 0.6;', s = C.tonemapping_pars_fragment;
    if (!s.includes(at) || !s.includes(line)) { this.attach = () => {}; return; }                               // unknown three.js version: plain ACES
    C.tonemapping_pars_fragment = s.replace(at, `uniform vec3 uToneBal; uniform vec2 uToneMood;
      vec3 filmLook(vec3 c) {
        c *= uToneBal; c = max(mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, uToneMood.x), 0.);
        return pow(c / .3 + 1e-5, vec3(uToneMood.y)) * .3;      // contrast turns around the middle grey, which stays put
      }
      ` + at).replace(line, line + ' color = filmLook(color);');
  },
  /* The same sum in JavaScript, for flat colours that must match the finished picture. '#rrggbb' in, screen colour 0..1 out. */
  screen(hex) {
    const c = new THREE.Color(hex), b = this.balance.value, m = this.mood.value, k = this.exposure / .6; let v = [c.r * k * b.x, c.g * k * b.y, c.b * k * b.z];
    const l = v[0] * .2126 + v[1] * .7152 + v[2] * .0722; v = v.map(x => Math.pow(Math.max(0, l + (x - l) * m.x) / .3 + 1e-5, m.y) * .3);
    const mul = (M, a) => M.map(r => r[0] * a[0] + r[1] * a[1] + r[2] * a[2]);
    v = mul([[.59719, .35458, .04823], [.076, .90834, .01566], [.0284, .13383, .83777]], v).map(x => (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .432951) + .238081));
    v = mul([[1.60475, -.53108, -.07367], [-.10208, 1.10813, -.00605], [-.00327, -.07276, 1.07602]], v).map(x => clamp(x, 0, 1));
    return new THREE.Vector3(...v.map(x => x <= .0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - .055));
  }
};
Tone.install();

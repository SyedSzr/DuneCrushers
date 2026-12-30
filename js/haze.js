'use strict';
/* Dune Crushers - volumetric fog, in two cheap layers.
   Haze: replaces three.js's flat distance fog in every material. The air is thickest near the ground and thins with height;
         the amount between the eye and each point is solved exactly, and it glows towards the sun just like the sky behind it.
   Mist: shafts of light standing along the sun's direction. Each point of a shaft asks the shadow map "does sunlight reach
         this bit of air?", so arches, ribs and trucks cut through them. At night every truck also gets a headlight beam. */

const Haze = {
  air: { value: new THREE.Vector4(.003, .12, 0, 0) },      // density, 1 / thickness, ground height, night
  dir: { value: new THREE.Vector3(0, 1, 0) }, glow: { value: new THREE.Color() }, low: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, time: { value: 0 }, top: { value: new THREE.Color() },
  attach(sh) { Tone.attach(sh); sh.uniforms.uAir = this.air; sh.uniforms.uAirSun = this.dir; sh.uniforms.uAirGlow = this.glow; sh.uniforms.uAirLow = this.low; sh.uniforms.uAirMid = this.mid; sh.uniforms.uAirTex = Noise.tex; sh.uniforms.uAirTime = this.time; sh.uniforms.uAirTop = this.top; },
  set(def, sunDir) {
    this.air.value.set(def.haze.density, 1 / def.haze.height, 0, def.night ? 1 : 0); this.dir.value.copy(sunDir); this.low.value.set(def.sky.low); this.mid.value.set(def.sky.mid); this.top.value.set(def.sky.top); this.glow.value.set(def.sun).multiplyScalar(def.night ? .07 : .2);
  },
  install() {
    const C = THREE.ShaderChunk;
    C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogP;\n#endif';
    C.fog_vertex = '#ifdef USE_FOG\n vFogP = mvPosition.xyz;\n#endif';
    C.fog_pars_fragment = `#ifdef USE_FOG
      uniform vec3 fogColor; uniform float fogNear, fogFar; varying vec3 vFogP; uniform vec4 uAir; uniform sampler2D uAirTex; uniform float uAirTime; uniform vec3 uAirSun, uAirGlow, uAirLow, uAirMid, uAirTop;
      vec3 throughAir(vec3 c) {
        float d = length(vFogP); vec3 v = (vec4(vFogP / d, 0.) * viewMatrix).xyz;
        float eye = max(cameraPosition.y - uAir.z, 0.) * uAir.y, rise = clamp(v.y * d * uAir.y, -eye - 1.5, 30.);
        float thick = uAir.x * max(d - 12., 0.) * exp(-eye) * (abs(rise) > .01 ? (1. - exp(-rise)) / rise : 1.);
        vec2 at = cameraPosition.xz + v.xz * d; thick *= .55 + .95 * smoothstep(.25, .7, texture2D(uAirTex, at / 118. + uAirTime * vec2(.011, .006)).r);      // drifting banks
        float a = 1. - exp(-thick) * (1. - smoothstep(fogNear, fogFar, d));
        vec3 sky = mix(mix(uAirLow, uAirMid, smoothstep(.02, .2, v.y)), uAirTop, smoothstep(.16, .7, v.y));      // same gradient as the sky dome (three.js's own fogColor is in screen format, so it can't be used here)
        return mix(c, sky + uAirGlow * pow(max(dot(v, uAirSun), 0.), 7.), a);
      }
    #endif`;
    C.fog_fragment = '';                                       // now done before tone mapping, so haze and sky match
    C.tonemapping_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = throughAir(gl_FragColor.rgb);\n#endif\n' + C.tonemapping_fragment;
    THREE.Material.prototype.onBeforeCompile = function (sh) { Haze.attach(sh); };
  }
};
Haze.install();

class Mist {
  constructor(world) {
    const d = world.def, T = world.track, R = makeRng(d.seed + 5), at = [], o = {}; this.world = world;
    const col = c => { const n = parseInt(c.slice(1), 16); return new THREE.Vector3(n >> 16, n >> 8 & 255, n & 255).multiplyScalar(1 / 255); };
    const add = (s, lat, w, k) => { T.at(s, lat, o); at.push([o.x, o.y - .2, o.z, w, R() * 9, k]); };
    for (const u of T.used) if (Math.abs(u[1] - u[0] - 24) < .1) for (const q of [-9, -4, 1, 6, 11]) add(u[0] + 12 + (R() - .5) * 16, q, 2 + R() * 2.4, 1.25);                     // through each arch
      else if (Math.abs(u[1] - u[0] - 52) < .1) for (let q = 0; q < 6; q++) add(u[0] + 9 + q * 8.5, (R() - .5) * 18, 1.8 + R() * 2, 1.2);                                          // between giant ribs
    for (let s = 90; s < T.L - 40; s += 58) { const c = (R() - .5) * 30; for (let q = 0; q < 3; q++) add(s + R() * 14, c + q * 5.5 + R() * 3, 2 + R() * 3.4, .7 + R() * .5); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = at.length;
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap(a => a.slice(0, 3))), 3)); g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap(a => a.slice(3))), 3));
    const add2 = { transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };      // brightens without ever burning out
    this.u = { uNoise: Noise.tex, uTime: Haze.time, uSun: { value: world.sunDir }, uSunC: { value: col(d.sun) }, uBeam: { value: d.haze.beam }, uSh: { value: null }, uShM: { value: world.sun.shadow.matrix }, uShOn: { value: 0 }, uLen: { value: 25 / world.sunDir.y } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...add2, uniforms: this.u,
      vertexShader: `attribute vec3 aAt, aKind; uniform vec3 uSun; uniform float uLen; varying vec3 vP, vK; varying vec2 vQ; varying float vThin;
        void main() { vec3 c = aAt + uSun * position.y * uLen, v = normalize(cameraPosition - c), side = cross(uSun, v); vThin = length(side); side /= max(vThin, .05);
          vP = c + side * position.x * aKind.x * (.75 + position.y * .5); vK = aKind; vQ = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
      fragmentShader: `#include <packing>
        varying vec3 vP, vK; varying vec2 vQ; varying float vThin; uniform sampler2D uNoise, uSh; uniform mat4 uShM; uniform vec3 uSun, uSunC; uniform float uTime, uShOn, uBeam;
        void main() {
          float across = 1. - vQ.x * vQ.x, a = across * across * smoothstep(0., .2, vQ.y) * (1. - smoothstep(.45, 1., vQ.y));
          vec3 v = vP - cameraPosition; float d = length(v); v /= d; a *= smoothstep(9., 24., d) * (1. - smoothstep(120., 210., d)) * smoothstep(.12, .5, vThin); if (a < .004) discard;
          a *= .55 + .9 * smoothstep(.3, .7, texture2D(uNoise, vec2(vQ.x * .11 + vK.y, vQ.y * .22 + uTime * .012 + vK.y)).r);
          if (uShOn > .5) { vec3 c = (uShM * vec4(vP, 1.)).xyz; vec2 e = abs(c.xy - .5); float m = max(e.x, e.y); if (m < .5) a *= mix(.12 + .88 * step(c.z - .002, unpackRGBAToDepth(texture2D(uSh, c.xy))), 1., smoothstep(.4, .5, m)); }
          float s = max(dot(v, uSun), 0.); gl_FragColor = vec4(uSunC * a * vK.z * uBeam * (.3 + s * s * .7), 1.);
        }`
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; world.scene.add(this.mesh); world.unmirrored.push(this.mesh);
    if (d.night) {
      const cone = new THREE.CylinderGeometry(3.1, .55, 25, 18, 6, true).rotateX(Math.PI / 2).translate(0, 0, 12.5);
      this.lamps = new THREE.InstancedMesh(cone, new THREE.ShaderMaterial({
        ...add2,
        vertexShader: 'varying vec3 vN, vV; varying float vT; void main() { vT = position.z / 25.; mat4 m = viewMatrix * instanceMatrix; vec4 p = m * vec4(position, 1.); vN = mat3(m) * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
        fragmentShader: 'varying vec3 vN, vV; varying float vT; void main() { float f = abs(dot(normalize(vN), normalize(vV))); float a = pow(f, .9) * pow(1. - vT, 1.5) * smoothstep(0., .06, vT) * .62 * smoothstep(5., 15., length(vV)); gl_FragColor = vec4(vec3(1., .88, .64) * a, 1.); }'
      }), 8);
      this.lamps.frustumCulled = false; this.lamps.renderOrder = 4; world.scene.add(this.lamps); this.m = new THREE.Matrix4(); this.off = new THREE.Matrix4().makeRotationX(.035).setPosition(0, 2, 2.5);
    }
  }
  set on(v) { this.mesh.visible = v; }
  get on() { return this.mesh.visible; }
  /* Called before each frame is drawn */
  update(fleet, time) {
    const w = this.world, s = w.sun.shadow, u = this.u; Haze.time.value = time; u.uShOn.value = w.sun.castShadow && s.map ? 1 : 0; u.uSh.value = s.map ? s.map.texture : null;
    if (this.lamps) { fleet.bodies.forEach((b, i) => { this.m.multiplyMatrices(b.matrixWorld, this.off); if (!b.visible) this.m.makeScale(0, 0, 0); this.lamps.setMatrixAt(i, this.m); }); this.lamps.instanceMatrix.needsUpdate = true; }
  }
}

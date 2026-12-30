'use strict';
/* Dune Crushers - calm oasis pools with planar (mirror) reflections.
   When a pool is in view the scene is drawn once more from a camera mirrored below the water, into a half-size
   picture. The water then shows that picture at the matching screen position, bent slightly by ripples. */

class Water {
  constructor(world) {
    this.world = world; this.meshes = []; this.on = true; this.t = 0;
    const d = world.def, T = world.track;
    // Marked so three.js reuses the shaders already compiled for the screen; RGBA8 because colours arrive display-ready
    const rt = this.rt = new THREE.WebGLRenderTarget(4, 4, { colorSpace: THREE.SRGBColorSpace });
    rt.isXRRenderTarget = true; rt.texture.internalFormat = 'RGBA8';
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = true;
    this.mat4 = { value: new THREE.Matrix4() }; this.plane = new THREE.Plane(); this.clip = new THREE.Vector4(); this.q = new THREE.Vector4();
    this.fr = new THREE.Frustum(); this.m = new THREE.Matrix4(); this.v = new THREE.Vector3(); this.sph = new THREE.Sphere();
    const time = this.time = { value: 0 }, hex = c => { const n = parseInt(c.slice(1), 16); return new THREE.Vector3(n >> 16, n >> 8 & 255, n & 255).multiplyScalar(1 / 255); };
    for (const p of T.pools) {
      const P = [], D = [], I = [], RINGS = 12, SEG = 44, o = {};
      for (let i = 0; i <= RINGS; i++) for (let j = 0; j < SEG; j++) {
        const f = i / RINGS * 1.3, a = j / SEG * TAU, u = Math.cos(a) * f * p.a, v = Math.sin(a) * f * p.b, x = p.x + p.tx * u - p.tz * v, z = p.z + p.tz * u + p.tx * v;
        P.push(x, p.y, z); D.push(p.y - world.groundY(x, z));
        if (i < RINGS) { const k = i * SEG + j, n = i * SEG + (j + 1) % SEG; I.push(k, n, k + SEG, n, n + SEG, k + SEG); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aDepth', new THREE.Float32BufferAttribute(D, 1)); g.setIndex(I);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        uniforms: {
          uTex: { value: rt.texture }, uMat: this.mat4, uTime: time, uAir: Haze.air, uFres: Noise.fres, uMirror: { value: 0 }, uWave: Noise.sandN, uCar: AO.cars, uLift: AO.lift,
          uDeep: { value: hex(d.water.deep) }, uSky: { value: Tone.screen(d.sky.mid) }, uLow: { value: Tone.screen(d.sky.low) }, uFog: { value: new THREE.Vector2(d.fog[0], d.fog[1]) }
        },
        vertexShader: `attribute float aDepth; varying float vD; varying vec3 vW; varying vec4 vP; uniform mat4 uMat;
          void main() { vD = aDepth; vW = position; vP = uMat * vec4(position, 1.); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying float vD; varying vec3 vW; varying vec4 vP;
          uniform sampler2D uTex, uWave; uniform float uTime, uMirror, uFres; uniform vec3 uDeep, uSky, uLow; uniform vec2 uFog; uniform vec4 uAir; uniform vec4 uCar[8]; uniform float uLift[8];
          void main() {
            float shore = smoothstep(.0, .14, vD); if (shore < .01) discard;
            vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
            vec2 q = vW.xz, w = (texture2D(uWave, q / 9. + uTime * vec2(.012, .02)).rg + texture2D(uWave, q.yx / 5.3 - uTime * vec2(.017, .011)).rg - 1.) * .55;
            float foam = 0.;
            for (int i = 0; i < 8; i++) {                                  // rings spreading from trucks in the water
              vec2 d = q - uCar[i].xy; float l = length(d); if (uLift[i] <= 0. || l > 16.) continue;
              float k = exp(-l * .24) * uLift[i]; w += d / max(l, .1) * sin(l * 2.6 - uTime * 11.) * k * .9; foam += smoothstep(3.4, 1.6, l) * uLift[i];
            }
            float up = clamp(V.y + dot(w, V.xz) * .22 * uFres, 0., 1.);                          // each ripple tilts the surface, so it changes the angle too
            float F = uFres > 0. ? .1 + .9 * pow(1. - up, 2.5) : .4;
            vec2 bend = w * vec2(.022, .05) * min(1., 14. / dist);
            vec3 mirror = mix(mix(uLow, uSky, clamp(up * 1.6 + w.y * .3, 0., 1.)), uDeep, .5);      // plain sky tint when there is no mirror picture
            if (uMirror > .5) mirror = texture2D(uTex, clamp(vP.xy / vP.w + bend, .002, .998)).rgb;
            float murk = 1. - exp(-max(vD, 0.) * 3.2), a = F + (1. - F) * murk;
            vec3 c = (mirror * F + uDeep * (1. - F) * murk) / max(a, .01);
            float lap = smoothstep(.16, .02, abs(vD - .1 - w.x * .06)) * .16 + foam * .22 * (.5 + w.x + w.y); c += lap;
            float fog = max(smoothstep(uFog.x, uFog.y, dist), 1. - exp(-uAir.x * max(dist - 12., 0.) * .55)); gl_FragColor = vec4(mix(c, uLow, fog), a * shore);
          }`
      }));
      m.frustumCulled = false; m.renderOrder = 2; m.userData.pool = p; world.scene.add(m); this.meshes.push(m);
    }
  }
  /* Call before drawing the frame. Returns true when a mirror picture was drawn. */
  render(renderer, camera) {
    const W = this.world; camera.updateMatrixWorld(); this.fr.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let best = null, near = 190;
    for (const m of this.meshes) {
      const p = m.userData.pool, d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z); m.material.uniforms.uMirror.value = 0;
      this.sph.center.set(p.x, p.y, p.z); this.sph.radius = Math.max(p.a, p.b) * 1.2; if (d < near && camera.position.y > p.y + .3 && this.fr.intersectsSphere(this.sph)) { near = d; best = m; }
    }
    if (!best || !this.on) return false;
    const y = best.userData.pool.y, c = this.cam, e = camera.matrixWorld.elements, s = renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(64, Math.min(640, s.x >> 1)), h = Math.round(w * s.y / s.x);
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    c.position.set(camera.position.x, 2 * y - camera.position.y, camera.position.z); c.up.set(e[4], -e[5], e[6]);
    c.lookAt(this.v.set(c.position.x - e[8], c.position.y + e[9], c.position.z - e[10])); c.updateMatrixWorld(); c.projectionMatrix.copy(camera.projectionMatrix);
    this.mat4.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // Slide the near plane onto the water, so nothing below the surface gets into the mirror
    this.plane.set(this.v.set(0, 1, 0), -y + .02).applyMatrix4(c.matrixWorldInverse);
    const P = c.projectionMatrix.elements, k = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant), q = this.q.set((Math.sign(k.x) + P[8]) / P[0], (Math.sign(k.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    k.multiplyScalar(2 / k.dot(q)); P[2] = k.x; P[6] = k.y; P[10] = k.z + 1; P[14] = k.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const hide = [...this.meshes, W.contacts, ...W.unmirrored].filter(m => m && m.visible), auto = renderer.shadowMap.autoUpdate, detail = Noise.detail.value, sky = W.sky.position.clone();
    for (const m of hide) m.visible = false; renderer.shadowMap.autoUpdate = false; Noise.detail.value = 0; W.sky.position.copy(c.position);
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(W.scene, c); renderer.setRenderTarget(null);
    for (const m of hide) m.visible = true; renderer.shadowMap.autoUpdate = auto; Noise.detail.value = detail; W.sky.position.copy(sky);
    best.material.uniforms.uMirror.value = 1; return true;
  }
  dispose() { this.rt.dispose(); }
}

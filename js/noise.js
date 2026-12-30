'use strict';
/* Dune Crushers - procedural noise. One small tiling texture is computed at start-up and layered onto the
   materials in their shaders, so sand, rock, metal and rubber get natural variation without any image files.
   Channels: R soft clouds, G fine grain, B cracks and scratches (bright = crack).
   Four normal maps are baked beside it, two to a texture (each needs only x and y):
   normA = cracked mud (RG) + rock (BA), normB = dented, scratched metal (RG) + wood grain (BA).
   They tilt the light per pixel, so relief costs no extra triangles.
   rough holds four roughness maps made from the same detail (R mud, G rock, B metal, A wood and rubber):
   bright = matte, dark = glossy, so cracks and scratches go dull exactly where they are cut. */

const Noise = {
  dirt: { value: .35 },                               // how dusty the vehicles are, 0..1; rises during a race
  dustColor: { value: new THREE.Color('#e9c896') },
  tex: { value: null }, normA: { value: null }, normB: { value: null }, sandN: { value: null }, rough: { value: null },
  skyLow: { value: new THREE.Color('#f6e3bd') }, skyMid: { value: new THREE.Color('#7cc7e6') }, fres: { value: 1 },   // sky tints for wet sand; Fresnel on/off
  sss: { value: 1 }, detail: { value: 1 },                               // 0 switches normal mapping off (slow phones)

  bake(S = 256) {
    const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
    const value = (u, v, n, s) => {                   // value noise on an n x n lattice that wraps, so it tiles
      const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const g = (a, b) => hash((a % n + n) % n, (b % n + n) % n, s);
      const a = g(ix, iy), b = g(ix + 1, iy), c = g(ix, iy + 1), d = g(ix + 1, iy + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const fbm = (u, v, n, s, oct) => { let t = 0, a = .5, w = 0; for (let o = 0; o < oct; o++, n *= 2, a *= .5) { t += value(u, v, n, s + o) * a; w += a; } return t / w; };
    const cell = (u, v, n, s) => {                    // distance between the two nearest cell points: thin lines = cracks
      const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y); let d1 = 9, d2 = 9;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const cx = ((ix + i) % n + n) % n, cy = ((iy + j) % n + n) % n, d = Math.hypot(ix + i + hash(cx, cy, s) - x, iy + j + hash(cx, cy, s + 1) - y); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
      return d2 - d1;
    };
    const F = () => new Float32Array(S * S), mud = F(), rock = F(), metal = F(), grain = F(), scratch = F(), smear = F();
    const raw = [new Float32Array(S * S), new Float32Array(S * S)], out = new Uint8Array(S * S * 4), lo = [9, 9], hi = [-9, -9];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, k = y * S + x; raw[0][k] = fbm(u, v, 4, 1, 5); raw[1][k] = fbm(u, v, 24, 40, 3);
      for (const c of [0, 1]) { lo[c] = Math.min(lo[c], raw[c][k]); hi[c] = Math.max(hi[c], raw[c][k]); }
      const wu = u + (fbm(u, v, 6, 70, 3) - .5) * .09, wv = v + (fbm(u, v, 6, 80, 3) - .5) * .09;
      const crack = Math.max(0, 1 - cell(wu, wv, 7, 90) / .07) * clampN(raw[0][k] * 2.6 - .7);
      out[k * 4 + 2] = crack * 255; out[k * 4 + 3] = 255;
      mud[k] = -crack; rock[k] = (1 - Math.abs(fbm(u, v, 5, 110, 4) * 2 - 1)) * 1.1 + cell(wu, wv, 6, 120) * .3;
      metal[k] = Math.pow(value(u, v, 9, 130), 3) * -.55 + value(u, v, 60, 131) * .018;
      grain[k] = grainAt(u, v); smear[k] = fbm(u + (value(u, v, 3, 170) - .5) * .2, v, 5, 171, 4);
    }
    function grainAt(u, v) { let t = 0; for (const [n, a] of [[14, .5], [37, .3], [90, .2]]) { const w = u + (value(u, v, 4, 140) - .5) * .05, x = w * n, ix = Math.floor(x), f = x - ix, m = q => { const y = v * 3, iy = Math.floor(y), g = y - iy, h = j => hash(((ix + q) % n + n) % n, j % 3, 150 + n); return h(iy) * (1 - g) + h(iy + 1) * g; }; t += (m(0) * (1 - f) + m(1) * f) * a; } return t; }
    function clampN(t) { return Math.max(0, Math.min(1, t)); }
    for (let k = 0; k < S * S; k++) for (const c of [0, 1]) out[k * 4 + c] = (raw[c][k] - lo[c]) / (hi[c] - lo[c]) * 255;
    // Scratches: short straight strokes that wrap round the edges
    for (let n = 0; n < 70; n++) { let x = hash(n, 1, 160) * S, y = hash(n, 2, 160) * S; const a = hash(n, 3, 160) * 6.283, l = 12 + hash(n, 4, 160) * 46; for (let q = 0; q < l; q++) { x += Math.cos(a); y += Math.sin(a); const k = ((y | 0) % S + S) % S * S + ((x | 0) % S + S) % S, d = Math.sin(q / l * Math.PI); metal[k] -= .07 * d; scratch[k] = Math.max(scratch[k], d); } }
    for (let k = 0; k < S * S; k++) { const g = out[k * 4 + 1] / 255; mud[k] += clampN((g - .62) / .16) * .42 + g * .3; rock[k] += g * .16; }
    const R = new Uint8Array(S * S * 4), sm = (a, b, t) => { t = clampN((t - a) / (b - a)); return t * t * (3 - 2 * t); };
    for (let k = 0; k < S * S; k++) {
      const g = out[k * 4 + 1] / 255, c = out[k * 4 + 2] / 255, f = out[k * 4] / 255;
      R[k * 4] = clampN(.62 + c * .5 - sm(.66, .82, g) * .5 + (g - .5) * .3) * 255;          // mud: dull cracks, polished pebbles
      R[k * 4 + 1] = clampN(.95 - sm(.42, .72, smear[k]) * .7 + (g - .5) * .25) * 255;       // rock: patches of dark, smooth desert varnish
      R[k * 4 + 2] = clampN(sm(.4, .75, smear[k]) * .6 + scratch[k] * .7 + (g - .5) * .12) * 255;   // metal: smears and scratches over polish
      R[k * 4 + 3] = clampN(.35 + grain[k] * .7 + (f - .5) * .4) * 255;                      // wood and rubber
    }
    // Height to slope, scaled so every map has the same average steepness
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let m = 0; for (const [a, b] of [[6, 0], [-6, 0], [0, 6], [0, -6], [4, 4], [-4, 4], [4, -4], [-4, -4]]) m += rock[(y + b & S - 1) * S + (x + a & S - 1)]; out[(y * S + x) * 4 + 3] = 255 * clampN(1 - Math.max(0, m / 8 - rock[y * S + x]) * 5); }
    const slopes = h => {
      const gx = F(), gy = F(), at = (x, y) => h[(y & S - 1) * S + (x & S - 1)]; let e = 0;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = y * S + x; gx[k] = at(x - 1, y) - at(x + 1, y); gy[k] = at(x, y - 1) - at(x, y + 1); e += gx[k] ** 2 + gy[k] ** 2; }
      const m = .3 / Math.sqrt(e / (S * S)); for (let k = 0; k < S * S; k++) { gx[k] *= m; gy[k] *= m; } return [gx, gy];
    };
    const finish = (data, slot) => {
      const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
      if (this[slot].value) this[slot].value.dispose(); this[slot].value = t;
    };
    const pack = (a, b, slot) => { const d = new Uint8Array(S * S * 4), c = [...slopes(a), ...slopes(b)]; for (let k = 0; k < S * S; k++) for (let i = 0; i < 4; i++) d[k * 4 + i] = Math.max(-1, Math.min(1, c[i][k])) * 127 + 128; finish(d, slot); };
    pack(mud, rock, 'normA'); pack(metal, grain, 'normB'); finish(out, 'tex'); finish(R, 'rough');
  },

  /* Fresnel: a surface seen edge-on reflects far more than one seen straight on. Skipped on slow phones and inside mirror
     pictures (uDetail 0). `coat` is how much clear, smooth surface there is to reflect in; dirt and rust take it away. */
  fresnel(kind) {
    const coat = { paint: '1. - smoothstep(.05, .6, nDirt)', trim: '(1. - smoothstep(.08, .5, nRough)) * 1.15', metal: '1. - smoothstep(.2, .7, nRough)', junk: '(1. - smoothstep(.12, .6, nRough)) * .9' }[kind];
    const open = `if (uFres > 0. && uDetail > .5) { vec3 fV = normalize(vViewPosition);`;
    if (coat) return `
          #ifdef USE_ENVMAP
          ${open}
            vec3 fN = normalize(mix(normalize(vNormal), normal, .35)); float edge = 1. - clamp(dot(fN, fV), 0., 1.), kc = clamp(${coat}, 0., 1.) * uFres;
            float fr = (.04 + .96 * pow(edge, 3.6)) * kc;
            reflectedLight.directDiffuse *= 1. - fr; reflectedLight.indirectDiffuse *= 1. - fr;
            reflectedLight.indirectSpecular += getIBLRadiance(fV, fN, .1) / max(envMapIntensity, .01) * fr * nAO * .9;
            ${kind === 'metal' ? 'totalEmissiveRadiance += emissive * pow(edge, 2.5) * 2.2 * uFres;' : ''}      // pickups get a glowing outline
          }
          #endif`;
    if (kind === 'ground') return `
          if (uFres > 0. && vSurf.y > .01) {                                                       // wet sand mirrors the sky at low angles
            vec3 fV = normalize(vViewPosition), fN = normalize(mix(normalize(vNormal), normal, .3)), fR = inverseTransformDirection(reflect(-fV, fN), viewMatrix); float edge = 1. - clamp(dot(fN, fV), 0., 1.);
            float fr = (.02 + .42 * pow(edge, 4.)) * vSurf.y * vSurf.y * uFres; reflectedLight.directDiffuse *= 1. - fr; reflectedLight.indirectDiffuse *= 1. - fr;
            reflectedLight.indirectSpecular += mix(uSkyLow, uSkyMid, smoothstep(.02, .45, fR.y)) * fr * nAO * .8;
          }`;
    if (kind === 'item') return `
          if (uFres > 0. && vSurf.y < 0.) { float edge = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.); reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, uSkyLow, .5) * pow(edge, 3.) * .4 * nAO * uFres; }   // cactus spines catch the light at the outline`;
    return '';
  },

  /* Subsurface scattering. The shadow map holds where sunlight enters an object, so the distance from there to this
     pixel is how much material the light crossed: it fades and takes on the material's own colour on the way. */
  scatter() {
    const depth = (Shadow.FAR - Shadow.NEAR).toFixed(1);
    return `
          #if NUM_DIR_LIGHTS > 0
          float sA = max(-vSurf.y, 0.) * uSSS;
          if (sA > 0.) {
            vec3 sL = directionalLights[0].direction, sV = normalize(vViewPosition);
            float nl = dot(normal, sL), thin = smoothstep(.6, .9, sA), fade = mix(3., .55, thin), pass = exp(-.2 * fade);
            #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
              vec3 sc = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w; vec2 sr = abs(sc.xy - .5);
              if (receiveShadow && max(sr.x, sr.y) < .49) {
                float turn = 6.28318 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); pass = 0.;
                for (int i = 0; i < 4; i++) pass += exp(-fade * ${depth} * max(sc.z - shDepth(directionalShadowMap[0], sc.xy + shSpiral(float(i), 4., turn) * 1.6 / directionalLightShadows[0].shadowMapSize), 0.));
                pass *= .25;
              }
            #endif
            float glow = pow(clamp(dot(sV, -normalize(sL + normal * .3)), 0., 1.), 4.);
            float thru = clamp(.15 - nl, 0., 1.) * (.3 + thin * .3 + glow * 1.3);
            float bleed = smoothstep(-.6, 0., nl) * (1. - smoothstep(0., .6, nl)) * (1. - thin) * .3;      // softens the edge between light and shade
            float top = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) + 1e-3; vec3 tint = diffuseColor.rgb / top;
            tint = tint * mix(tint, vec3(1.), .15) * sqrt(top); tint.r += tint.g * .45 * step(diffuseColor.r, diffuseColor.g);   // leaves pass yellow-green
            reflectedLight.directDiffuse += directionalLights[0].color * RECIPROCAL_PI * tint * sA * pass * (thru + bleed) * mix(1., nAO, .5);
          }
          #endif`;
  },

  /* kind: ground | rock | prop | item | metal | junk | paint | trim | tyre */
  apply(mat, kind, cliff, onGround) {
    if (!this.tex.value) this.bake();
    const world = kind === 'rock' || kind === 'prop', surf = {
      ground: `
        vec2 q = vNP.xz; vec3 big = texture2D(uNoise, q / 171.).rgb, mid = texture2D(uNoise, q.yx / 43. + .37).rgb, fin = texture2D(uNoise, q / 6.3).rgb;
        float road = smoothstep(.25, .8, vRoad + (mid.r - .5) * .7);
        diffuseColor.rgb *= 1. + (big.r - .5) * .42 + (mid.r - .5) * .3 + (fin.g - .5) * mix(.16, .34, road);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.13, .95, .8), smoothstep(.5, .8, big.g * .3 + mid.r * .7));
        float peb = smoothstep(.7, .8, fin.g) * mix(.18, .75, road);
        diffuseColor.rgb *= 1. - fin.b * road * .5 - peb * .3;
        if (uDetail > .5) {
          vec2 rip = nx(texture2D(uSandN, q / 7.).rg), mud = nx(texture2D(uNormA, q / 6.3).rg), sm = nx(texture2D(uNormA, q.yx / 2.1 + .2).rg).yx;
          vec2 g = rip * .6 * (1. - road * .85) + mud * road * 1.15 + sm * mix(.1, .3, road); nG = vec3(g.x, 0., g.y);
          #ifdef CLIFF
            float cliff = smoothstep(.93, .74, vNN.y); nG = mix(nG, triN(uNormA, vNP / 15., 1.) * 1.3 + triN(uNormA, vNP / 4.6 + .3, 1.) * .6, cliff);
          #endif
          float pol = max(vSurf.x, smoothstep(.55, .8, mid.r)) * road;                      // wheel-polished ruts and hardpan
          nRough = max(.6, mix(1., mix(.96, .72, pol) + (texture2D(uRough, q / 6.3).r - .62) * .5, road));   // floor keeps low sun from glaring
        } else nRough = mix(.95, .8, road);
        nAO = texture2D(uAOMap, (q - uAOMapB.xy) * uAOMapB.zw).r * (1. - fin.b * road * .6) * contact(q);`,
      rock: `
        vec4 a = tri4(vNP / 13.); vec3 b = tri(vNP / 3.7 + .31); nAO = vSurf.z * mix(1., a.a, .75); float lay = texture2D(uNoise, vec2(a.r * .25 + vNP.x * .004, vNP.y / 9.)).g;
        diffuseColor.rgb *= (.62 + a.r * .5 + lay * .3) * (1. - a.b * .45) * (.86 + b.g * .28);
        diffuseColor.rgb = mix(diffuseColor.rgb, uDust * .8, smoothstep(.35, .95, vNN.y) * smoothstep(.35, .7, b.r) * .5);
        if (uDetail > .5) nG = triN(uNormA, vNP / 13., 1.) * 1.25 + triN(uNormA, vNP / 3.7 + .31, 1.) * .7;
        nRough = uDetail > .5 ? .3 + triR(vNP / 13.).g * .7 : .9; diffuseColor.rgb *= .8 + nRough * .24;`,
      prop: `
        vec3 a = tri(vNP / 4.3); diffuseColor.rgb *= .8 + a.r * .26 + a.g * .16; nAO = vSurf.z;
        #ifdef CONTACT
          nAO *= contact(vNP.xz);
        #endif
        if (uDetail > .5) nG = triN(uNormB, vNP / 2.6, 1.) * .45;`,
      item: `
        vec3 a = tri(vNP / 3.1 + vSeed); diffuseColor.rgb *= .82 + a.r * .24 + a.g * .24; if (uDetail > .5) nG = triN(uNormB, vNP / 1.7 + vSeed, 1.) * .8;
        nRough = vSurf.x; if (uDetail > .5) nRough += (triR(vNP / 1.7 + vSeed).a - .7) * .6;`,
      metal: `
        vec3 a = tri(vNP / 1.9 + vSeed); diffuseColor.rgb *= .86 + a.r * .24; nMetal = vSurf.y; nRough = vSurf.x;
        if (uDetail > .5) { nG = triN(uNormB, vNP / 1.6 + vSeed, 0.) * .35; nRough += triR(vNP / 1.6 + vSeed).b * .4; }`,
      junk: `
        vec3 a = tri(vNP / 3.1 + vSeed); diffuseColor.rgb *= .74 + a.r * .34 + a.g * .2;
        float rust = smoothstep(.58, .72, a.r); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .075, .03) * (.7 + a.g), rust * .6);
        diffuseColor.rgb = mix(diffuseColor.rgb, uDust * .75, clamp(vNN.y, 0., 1.) * smoothstep(.3, .7, a.g) * .3); if (uDetail > .5) nG = triN(uNormB, vNP / 2.2 + vSeed, 0.) * 1.3;
        nMetal = vSurf.y * (1. - rust); nRough = mix(vSurf.x + (uDetail > .5 ? triR(vNP / 2.2 + vSeed).b * .45 : 0.), .97, rust);`,
      paint: `
        vec3 a = tri(vNP / 3.3 + .13), b = tri(vNP / 1.2 + .57);
        float low = 1. - smoothstep(1.35, 2.75, vNP.y + (a.r - .5) * 1.1);
        nDirt = clamp(low * smoothstep(.2, .62, a.r * .6 + b.g * .4) * 1.05 + clamp(vNN.y, 0., 1.) * smoothstep(.45, .85, a.r) * .26 + smoothstep(.66, .9, a.r) * .16, 0., 1.) * uDirt;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .19, .18), smoothstep(.35, .8, b.b) * .38);
        diffuseColor.rgb = mix(diffuseColor.rgb * (.94 + a.r * .12), uDust * (.5 + b.g * .3), nDirt * .78); if (uDetail > .5) nG = triN(uNormB, vNP / 2.4 + .2, 0.) * .3 + triN(uNormA, vNP / 1.5, 0.) * nDirt * .45;
        nMetal = .12; nRough = mix(.16 + (uDetail > .5 ? triR(vNP / 2.4 + .2).b * .42 : .12), .96, smoothstep(.05, .6, nDirt));`,
      trim: `
        vec3 a = tri(vNP / 2.3 + .4); nDirt = clamp(smoothstep(.25, .75, a.r * .7 + a.g * .3) * (1.15 - smoothstep(1., 3., vNP.y) * .7), 0., 1.) * uDirt;
        diffuseColor.rgb = mix(diffuseColor.rgb * (.82 + a.g * .3), uDust * (.42 + a.g * .3), nDirt * .7); if (uDetail > .5) nG = triN(uNormB, vNP / 1.6, 0.) * .3 * smoothstep(.02, .2, vSurf.x);
        nMetal = vSurf.y * (1. - nDirt * .8); nRough = mix(vSurf.x + (uDetail > .5 ? triR(vNP / 1.6).b * .3 : .08), .95, smoothstep(.1, .8, nDirt));`,
      tyre: `
        vec3 a = tri(vNP / 1.9 + vSeed); float rim = 1. - smoothstep(.5, .62, length(vNP.yz));
        nDirt = smoothstep(.22, .72, a.r * .6 + a.g * .4) * uDirt * mix(1., .6, rim);
        diffuseColor.rgb = mix(diffuseColor.rgb * (.8 + a.g * .4), uDust * (.34 + a.g * .32), nDirt * .72); if (uDetail > .5) nG = triN(uNormA, vNP / 1.4 + vSeed, 0.) * mix(.35, 1.1, nDirt) * mix(1., .3, rim);
        nMetal = rim * .7 * (1. - nDirt); nRough = mix(mix(.55 + (uDetail > .5 ? (triR(vNP / 1.4 + vSeed).a - .6) * .6 : .1), .26, rim), .97, smoothstep(.1, .7, nDirt));`
    }[kind], std = kind !== 'prop', soft = ['prop', 'item', 'trim'].includes(kind), vol = !['ground', 'rock', 'prop'].includes(kind);
    if (soft) mat.shadowSide = THREE.FrontSide;            // record the sunlit side, so depth behind it means thickness
    if (onGround) mat.defines = Object.assign({}, mat.defines, { CONTACT: 1 });
    if (cliff) mat.defines = Object.assign({}, mat.defines, { CLIFF: 1 });
    mat.onBeforeCompile = sh => {
      Haze.attach(sh);
      sh.uniforms.uNoise = this.tex; sh.uniforms.uDirt = this.dirt; sh.uniforms.uDust = this.dustColor;
      sh.uniforms.uNormA = this.normA; sh.uniforms.uNormB = this.normB; sh.uniforms.uSandN = this.sandN; sh.uniforms.uDetail = this.detail; sh.uniforms.uRough = this.rough;
      sh.uniforms.uSSS = this.sss; sh.uniforms.uFres = this.fres; sh.uniforms.uSkyLow = this.skyLow; sh.uniforms.uSkyMid = this.skyMid; sh.uniforms.uAO = AO.tex; sh.uniforms.uAOn = AO.on; sh.uniforms.uAOMap = AO.map; sh.uniforms.uAOMapB = AO.mapB; sh.uniforms.uCar = AO.cars; sh.uniforms.uLift = AO.lift;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${kind === 'ground' ? 'attribute float aRoad; varying float vRoad;' : ''} attribute vec3 aSurf; varying vec3 vSurf; ${vol ? 'attribute vec3 aAO; varying vec3 vAO;' : ''} varying vec3 vNP, vNN; varying float vSeed; flat varying mat3 vTM;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vNP = transformed; vNN = objectNormal; vSurf = aSurf; ${vol ? 'vAO = aAO;' : ''} vSeed = 0.; vTM = ${world || kind === 'ground' ? 'mat3(viewMatrix)' : 'normalMatrix'}; ${kind === 'ground' ? 'vRoad = aRoad;' : ''}
          #ifdef USE_INSTANCING
            vSeed = fract(float(gl_InstanceID) * .381);
            ${world ? '' : 'vTM = normalMatrix * mat3(instanceMatrix);'}
            ${world ? 'vNP = (instanceMatrix * vec4(transformed, 1.)).xyz; vNN = normalize(mat3(instanceMatrix) * objectNormal);' : ''}
          #endif
          ${world ? 'vNP = (modelMatrix * vec4(vNP, 1.)).xyz;' : ''}
          ${kind === 'prop' ? `
          #ifdef USE_INSTANCING_COLOR
            if (abs(aSurf.y + .5) < .02) vColor.xyz = color * mix(vec3(.3, .2, .15), vec3(1.25, 1.35, 1.5), vSeed);   // skin keeps its own tone, not the shirt's
          #endif` : ''}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uNoise; uniform float uDirt; uniform vec3 uDust; uniform sampler2D uNormA, uNormB, uSandN, uRough; varying vec3 vSurf;
          uniform float uSSS, uAOn, uFres; uniform vec3 uSkyLow, uSkyMid; ${vol ? 'uniform mediump sampler3D uAO; varying vec3 vAO;' : ''}
          uniform sampler2D uAOMap; uniform vec4 uAOMapB, uCar[8]; uniform float uLift[8];
          /* Soft dark patch under each truck, darkest where the four tyres press down. */
          float contact(vec2 q) {
            float occ = 0.;
            for (int i = 0; i < 8; i++) {
              vec2 d = q - uCar[i].xy; if (uLift[i] <= 0. || dot(d, d) > 16.) continue;
              vec2 l = abs(vec2(d.x * uCar[i].w - d.y * uCar[i].z, d.x * uCar[i].z + d.y * uCar[i].w));
              float body = 1. - smoothstep(0., 1.5, length(max(l - vec2(.7, 1.7), 0.))), tyre = 1. - smoothstep(.2, 1.05, length((l - vec2(1.42, 1.72)) * vec2(1., .8)));
              occ = max(occ, uLift[i] * max(body * .6, tyre * .88));
            }
            return 1. - occ;
          } uniform float uDetail; varying vec3 vNP, vNN; varying float vSeed; flat varying mat3 vTM; ${kind === 'ground' ? 'varying float vRoad;' : ''}
          vec2 nx(vec2 t) { return t * 2. - 1.; }
          /* Normal map projected from three sides; returns the tilt in the same space as p, so no UVs or tangents are needed. */
          vec3 triN(sampler2D t, vec3 p, float second) {
            vec3 w = pow(abs(vNN), vec3(4.)); w /= w.x + w.y + w.z + 1e-4; vec4 a = texture2D(t, p.zy), b = texture2D(t, p.xz), c = texture2D(t, p.xy);
            vec2 x = nx(mix(a.rg, a.ba, second)) * w.x, y = nx(mix(b.rg, b.ba, second)) * w.y, z = nx(mix(c.rg, c.ba, second)) * w.z;
            return vec3(y.x + z.x, x.y + z.y, x.x + y.y);
          }
          vec4 tri4(vec3 p) { vec3 w = pow(abs(vNN), vec3(4.)); w /= w.x + w.y + w.z + 1e-4; return texture2D(uNoise, p.zy) * w.x + texture2D(uNoise, p.xz) * w.y + texture2D(uNoise, p.xy) * w.z; }
          vec4 triR(vec3 p) { vec3 w = pow(abs(vNN), vec3(4.)); w /= w.x + w.y + w.z + 1e-4; return texture2D(uRough, p.zy) * w.x + texture2D(uRough, p.xz) * w.y + texture2D(uRough, p.xy) * w.z; }
          vec3 tri(vec3 p) { vec3 w = pow(abs(vNN), vec3(4.)); w /= w.x + w.y + w.z + 1e-4; return texture2D(uNoise, p.zy).rgb * w.x + texture2D(uNoise, p.xz).rgb * w.y + texture2D(uNoise, p.xy).rgb * w.z; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n vec3 nG = vec3(0.); float nDirt = 0., nRough = .9, nMetal = 0., nAO = 1.; { ${surf} } ${vol ? 'nAO *= .14 + .86 * smoothstep(.1, .6, texture(uAO, vAO).r);' : ''} nAO = mix(1., nAO, uAOn);`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          reflectedLight.indirectDiffuse *= nAO; reflectedLight.directDiffuse *= mix(1., nAO, .45); reflectedLight.directSpecular *= mix(1., nAO, .6);
          ${std ? 'reflectedLight.indirectSpecular *= nAO * nAO;' : ''}
          ${soft ? this.scatter() : ''}
          ${this.fresnel(kind)}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normal + vTM * nG);');
      if (std) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(nRough, .04, 1.);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(nMetal, 0., 1.);');
    };
    mat.customProgramCacheKey = () => 'noise-' + kind;
    return mat;
  }
};

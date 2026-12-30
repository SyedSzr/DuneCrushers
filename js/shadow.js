'use strict';
/* Dune Crushers - soft sun shadows. Replaces three.js's fixed-width shadow blur with one that behaves like real sunlight:
   crisp where an object touches the ground, wider the further the shadow falls from whatever casts it.
     1. look at a few points of the shadow map around the pixel: nothing in the way -> fully lit, stop here
     2. the average gap between blocker and surface sets the width of the blur
     3. average a small spiral of samples of that width, turned differently per pixel, then smooth each 2x2 block
   `light.shadow.radius` carries the softness (blur width per metre of gap); 0 picks a cheap 4-sample version. */

const Shadow = {
  SIZE: 68, NEAR: 10, FAR: 220,          // metres covered by the shadow map, and its depth range
  install() {
    const chunk = THREE.ShaderChunk, src = chunk.shadowmap_pars_fragment, a = src.indexOf('float getShadow('), b = src.indexOf('vec2 cubeToUV(');
    if (a < 0) return;
    let end = b; if (end < 0) { let depth = 0, i = src.indexOf('{', a); for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && !--depth) break; } end = i + 1; }
    chunk.shadowmap_pars_fragment = src.slice(0, a) + this.glsl() + src.slice(end);
  },
  glsl() {
    const f = v => v.toFixed(4), D = this.FAR - this.NEAR;
    return `
  float shDepth(sampler2D m, vec2 uv) { return unpackRGBAToDepth(texture2D(m, uv)); }
  vec2 shSpiral(float i, float n, float turn) { float r = sqrt((i + .5) / n), t = i * 2.39996 + turn; return vec2(cos(t), sin(t)) * r; }

  float getShadow(sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord) {
    vec3 c = shadowCoord.xyz / shadowCoord.w;
    // Slope of the surface as the sun sees it, so a tilted surface never shades itself
    vec3 dx = dFdx(c), dy = dFdy(c); float det = dx.x * dy.y - dx.y * dy.x;
    vec2 slope = abs(det) > 1e-12 ? vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det : vec2(0.);
    slope = clamp(slope, -1.6, 1.6);
    c.z += shadowBias;
    float lit = 1.;
    vec2 rim = abs(c.xy - .5);
    if (max(rim.x, rim.y) < .5 && c.z <= 1.) {
      float texel = 1. / shadowMapSize.x;
      if (shadowRadius <= 0.) {
        lit = 0.;
        for (int i = 0; i < 4; i++) { vec2 o = (vec2(float(i & 1), float(i >> 1)) - .5) * texel * 1.2; lit += step(c.z + dot(slope, o), shDepth(shadowMap, c.xy + o)); }
        lit *= .25;
      } else {
        float turn = 6.28318 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        float reach = clamp(shadowRadius * 11., .35, 1.3) / ${f(this.SIZE)}, gap = 0., n = 0.;
        for (int i = 0; i < 8; i++) {
          vec2 o = shSpiral(float(i), 8., turn) * reach; float z = c.z + dot(slope, o) - length(o) * .06, d = shDepth(shadowMap, c.xy + o);
          if (d < z) { gap += z - d; n++; }
        }
        if (n > 0.) {
          float r = clamp(gap / n * ${f(D)} * shadowRadius / ${f(this.SIZE)}, texel * 1.1, reach); lit = 0.;
          for (int i = 0; i < 14; i++) { vec2 o = shSpiral(float(i), 14., turn) * r; lit += step(c.z + dot(slope, o) - length(o) * .03, shDepth(shadowMap, c.xy + o)); }
          lit /= 14.;
        }
      }
    }
    if (shadowRadius > 0.) {                                      // share results across each 2x2 block of pixels
      vec2 odd = .5 - mod(floor(gl_FragCoord.xy), 2.);
      lit += dFdx(lit) * odd.x; lit += dFdy(lit) * odd.y; lit = clamp(lit, 0., 1.);
    }
    return mix(lit, 1., smoothstep(.42, .495, max(rim.x, rim.y))); // fade out at the edge of the shadow area
  }
`;
  }
};
Shadow.install();

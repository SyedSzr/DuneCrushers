'use strict';
/* Dune Crushers - the eight monsters: looks, stats and driving physics. Forward is +z, up is +y. */

const WHEEL_R = .95, TRACK_X = 1.42, BASE_Z = 1.72, GRAV = 21;

const SPECS = [
  { id: 'dustbull', name: 'Dust Bull', kind: 'Monster truck', no: '07', paint: '#d9281c', accent: '#ffc21a', rim: '#ffc21a', top: 40, acc: 15.5, grip: 5.6, mass: 1.1 },
  { id: 'bugout', name: 'Bug Out', kind: 'Monster car', no: '53', paint: '#7cc21e', accent: '#fff1d6', rim: '#fff1d6', top: 39, acc: 18.5, grip: 6.4, mass: .8 },
  { id: 'reaper', name: 'Road Reaper', kind: 'Monster car', no: '13', paint: '#3a2263', accent: '#ff4fa0', rim: '#ff4fa0', top: 42.5, acc: 16.5, grip: 5.1, mass: 1 },
  { id: 'bigyella', name: 'Big Yella', kind: 'Monster bus', no: '88', paint: '#f5b112', accent: '#1f1a18', rim: '#e5341d', top: 40.5, acc: 14.5, grip: 5.4, mass: 1.75 },
  { id: 'viper', name: 'Sand Viper', kind: 'Monster car', no: '22', paint: '#12a5a8', accent: '#ff7a1a', rim: '#f2f2f2', top: 43.5, acc: 18, grip: 6.2, mass: .85 },
  { id: 'rhino', name: 'Iron Rhino', kind: 'Monster truck', no: '44', paint: '#6d7a45', accent: '#e8dcc0', rim: '#c9beab', top: 42, acc: 17, grip: 6, mass: 1.6 },
  { id: 'scorcho', name: 'El Scorcho', kind: 'Monster hot rod', no: '66', paint: '#ef5a12', accent: '#1f1a18', rim: '#c8c8c8', top: 45, acc: 19.5, grip: 5.8, mass: .95 },
  { id: 'hauler', name: 'Bone Hauler', kind: 'Monster truck', no: '99', paint: '#efe6d2', accent: '#b3201a', rim: '#d6d6d6', top: 45.5, acc: 18.5, grip: 6, mass: 1.9 }
];

/* Side-view outline [z, y] pulled out to a width; `taper` narrows it towards the top like a real cabin. */
function slab(pts, width, o = {}) {
  const b = o.bevel === undefined ? .07 : o.bevel, sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width - b * 2, bevelEnabled: b > 0, bevelSize: b * .8, bevelThickness: b, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -(width - b * 2) / 2).rotateY(-Math.PI / 2);
  if (o.taper) taper(g, o.taper);
  return g;
}
function taper(g, [y0, y1, k]) {
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) P.setX(i, P.getX(i) * lerp(1, k, clamp((P.getY(i) - y0) / (y1 - y0), 0, 1)));
  g.computeVertexNormals();
}
/* Thin window pane lying on the outline edge a -> b. */
function pane(a, b, width, tp, out = .1) {
  const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy), g = new THREE.BoxGeometry(width, l * .82, .05);
  const s = (a[0] + b[0]) / 2 >= 0 ? 1 : -1;
  let nz = dy / l, ny = -dz / l; if (ny < 0 || (Math.abs(ny) < .05 && nz * s < 0)) { nz = -nz; ny = -ny; }
  g.rotateX(Math.atan2(dz, dy)).translate(0, (a[1] + b[1]) / 2 + ny * out, (a[0] + b[0]) / 2 + nz * out);
  if (tp) taper(g, tp);
  return g;
}

const GLASS = '#16202a', DARK = '#26211f', STEEL = '#8f8a86', CHROME = '#d9d6d2';

/* Each body fills: P = glossy paint, T = matte trim, L = glowing lights. Returns decal anchor points. */
const BODIES = {
  dustbull(P, T, L, s) {
    P.add(slab([[-2.4, 1.55], [-2.45, 2.2], [-.5, 2.26], [1, 2.26], [2.25, 2.12], [2.42, 1.9], [2.42, 1.55]], 2), s.paint);
    const c = [[-.65, 2.2], [-.5, 3.02], [.45, 3.05], [1.08, 2.22]], tp = [2.2, 3.05, .8];
    P.add(slab(c, 1.9, { taper: tp }), s.paint);
    T.add(slab([[-.45, 2.34], [-.36, 2.9], [.38, 2.92], [.84, 2.34]], 2, { taper: tp, bevel: .02 }), GLASS).add(pane(c[2], c[3], 1.6, tp), GLASS).add(pane(c[0], c[1], 1.5, tp), GLASS);
    T.box(1.6, .06, 1.55, DARK, { y: 2.27, z: -1.5 });
    for (const x of [-.9, .9]) P.box(.18, .24, 1.75, s.paint, { x, y: 2.34, z: -1.5 });
    T.cyl(.07, .07, 1.7, CHROME, { y: 3.22, z: -.8, rz: Math.PI / 2 }); for (const x of [-.8, .8]) T.cyl(.07, .07, 1.1, CHROME, { x, y: 2.75, z: -.95, rx: .22 }).cyl(.05, .05, 1.35, CHROME, { x, y: 2.75, z: -1.45, rx: .75 });
    for (const x of [-.6, -.2, .2, .6]) { T.cyl(.17, .15, .14, DARK, { x, y: 3.38, z: -.76, rx: Math.PI / 2 }); L.cyl(.13, .13, .04, '#fff3c4', { x, y: 3.38, z: -.67, rx: Math.PI / 2 }); }
    P.box(.8, .2, .9, s.accent, { y: 2.28, z: 1.55, rx: .1 }); T.box(.62, .1, .06, DARK, { y: 2.33, z: 2.02 });
    T.box(1.5, .3, .08, DARK, { y: 1.93, z: 2.46 }); for (const x of [-.5, -.25, 0, .25, .5]) T.box(.05, .3, .1, CHROME, { x, y: 1.93, z: 2.48 });
    for (const x of [-.82, .82]) L.box(.3, .22, .06, '#fff3c4', { x, y: 1.95, z: 2.5 });
    for (const x of [-1.02, 1.02]) for (let i = 0; i < 4; i++) P.add(slab([[1.9 - i * .5, 1.7], [1.2 - i * .5, 2.02], [1.5 - i * .5, 1.7]], .04, { bevel: 0 }), s.accent, { x });
    // Bull horns on the nose
    for (const k of [-1, 1]) T.add(new THREE.ConeGeometry(.13, .8, 7), '#f4ead6', { x: k * .95, y: 2.55, z: 2.05, rz: -k * .75 }).cyl(.13, .15, .5, '#e2d3b4', { x: k * .52, y: 2.3, z: 2.05, rz: k * 1.25 }, 7);
    return { side: [1.03, 1.9, -.4], roof: [3.13, -.05, 1.1], tail: [1.88, -2.54], ex: [[-.55, 1.6, -2.55], [.55, 1.6, -2.55]] };
  },
  bugout(P, T, L, s) {
    const dome = []; for (let i = 0; i <= 14; i++) { const a = Math.PI * (1 - i / 14); dome.push([Math.cos(a) * 1.72 - .15, 1.95 + Math.pow(Math.sin(a), .8) * 1.18]); }
    P.add(slab([[-2.2, 1.55], [-2.25, 1.8], [-1.95, 2.12], [1.4, 2.12], [2.1, 1.95], [2.3, 1.7], [2.25, 1.55]], 1.95, { bevel: .14 }), s.paint);
    const tp = [1.95, 3.15, .72]; P.add(slab(dome, 1.85, { taper: tp, bevel: .16 }), s.paint);
    P.add(slab([[.9, 1.9], [1.05, 2.36], [1.6, 2.32], [2.12, 2.05], [2.2, 1.8]], 1.2, { bevel: .16 }), s.paint);
    T.add(slab([[-1.05, 2.3], [-.75, 2.78], [-.2, 2.95], [-.2, 2.3]], 1.95, { taper: tp, bevel: .02 }), GLASS).add(slab([[-.05, 2.3], [-.05, 2.95], [.45, 2.86], [.95, 2.3]], 1.95, { taper: tp, bevel: .02 }), GLASS);
    T.add(pane([.62, 2.92], [1.2, 2.4], 1.45, tp, .16), GLASS).add(pane([-1.5, 2.45], [-.95, 2.92], 1.05, tp, .16), GLASS);
    for (const x of [-1, 1]) for (const z of [-1.5, 1.5]) P.add(new THREE.CylinderGeometry(.62, .62, .34, 14, 1, false, 0, Math.PI), s.paint, { x: x * .95, y: 1.62, z, rz: Math.PI / 2, ry: 0, rx: 0 });
    for (const x of [-.72, .72]) { L.add(new THREE.SphereGeometry(.24, 12, 8), '#fff3c4', { x, y: 2.08, z: 2.12 }); T.add(new THREE.TorusGeometry(.25, .05, 6, 14), CHROME, { x, y: 2.08, z: 2.14 }); }
    for (const x of [-.22, .22]) P.box(.22, .03, 1.5, s.accent, { x, y: 3.24, z: -.2 });
    T.box(1.1, .5, .5, DARK, { y: 2.3, z: -2.1 }); for (const x of [-.42, -.14, .14, .42]) T.cyl(.09, .07, .55, CHROME, { x, y: 2.65, z: -2.15, rx: -.35 }, 8);
    // Wind-up key, because it is a toy gone wrong
    T.cyl(.06, .06, .4, CHROME, { y: 3.35, z: -1 }, 8); for (const x of [-.24, .24]) T.add(new THREE.TorusGeometry(.19, .06, 6, 12), CHROME, { x, y: 3.62, z: -1 });
    return { side: [1, 1.84, 0], roof: [3.27, -.15, .01], tail: [1.8, -2.4], ex: [[-.42, 2.95, -2.3], [.42, 2.95, -2.3]] };
  },
  reaper(P, T, L, s) {
    P.add(slab([[-2.5, 1.55], [-2.62, 2.12], [-1.9, 2.3], [.35, 2.26], [2.35, 2.12], [2.55, 1.86], [2.45, 1.55]], 2.05), s.paint);
    const c = [[-2, 2.24], [-.85, 2.84], [.05, 2.86], [.72, 2.24]], tp = [2.24, 2.86, .8]; P.add(slab(c, 1.85, { taper: tp }), s.paint);
    T.add(slab([[-1.3, 2.35], [-.74, 2.72], [-.02, 2.74], [.42, 2.35]], 1.95, { taper: tp, bevel: .02 }), GLASS).add(pane(c[2], c[3], 1.6, tp), GLASS).add(pane(c[0], c[1], 1.4, tp), GLASS);
    for (const x of [-.33, .33]) P.box(.26, .03, 1.75, s.accent, { x, y: 2.31, z: 1.45, rx: .065 }).box(.24, .03, .85, s.accent, { x, y: 2.95, z: -.4 });
    T.box(.66, .3, .8, STEEL, { y: 2.42, z: 1.25 }).box(.8, .26, .56, CHROME, { y: 2.68, z: 1.25 }).box(.86, .2, .1, DARK, { y: 2.7, z: 1.55 }); for (const x of [-.24, 0, .24]) T.cyl(.09, .09, .1, '#b3201a', { x, y: 2.7, z: 1.62, rx: Math.PI / 2 }, 8);
    P.box(2.1, .07, .5, s.accent, { y: 2.78, z: -2.35, rx: .12 }); for (const x of [-.8, .8]) T.box(.08, .5, .25, DARK, { x, y: 2.5, z: -2.32 });
    T.box(1.8, .3, .08, DARK, { y: 1.93, z: 2.52 }); for (const x of [-.72, -.46, .46, .72]) L.cyl(.12, .12, .06, '#fff3c4', { x, y: 1.93, z: 2.57, rx: Math.PI / 2 });
    // Skull hood ornament
    T.add(new THREE.SphereGeometry(.24, 10, 8), '#f1e8d4', { y: 2.36, z: 2.2 }).box(.26, .16, .2, '#f1e8d4', { y: 2.19, z: 2.3 }); for (const x of [-.09, .09]) T.add(new THREE.SphereGeometry(.07, 6, 5), DARK, { x, y: 2.37, z: 2.4 });
    for (const x of [-1.08, 1.08]) for (let i = 0; i < 4; i++) T.cyl(.07, .07, .42, CHROME, { x, y: 1.72, z: .3 + i * .28, rz: x > 0 ? -.9 : .9 }, 7);
    return { side: [1.06, 1.94, -.45], roof: [2.99, -.4, .75], tail: [1.88, -2.7], ex: [[-.7, 1.6, -2.65], [.7, 1.6, -2.65]] };
  },
  bigyella(P, T, L, s) {
    P.add(slab([[-2.85, 1.5], [-2.85, 3.3], [-2.65, 3.5], [1.25, 3.5], [1.5, 2.45], [2.5, 2.32], [2.65, 2.1], [2.65, 1.5]], 2.1, { bevel: .1 }), s.paint);
    for (const y of [1.78, 2.42]) T.box(2.16, .1, 4.1, s.accent, { y, z: -.75 });
    for (let i = 0; i < 5; i++) T.box(2.14, .52, .56, GLASS, { y: 2.86, z: -2.35 + i * .74 });
    T.add(pane([1.25, 3.46], [1.5, 2.45], 1.75, null, .1), GLASS).box(1.5, .6, .05, GLASS, { y: 2.88, z: -2.92 });
    P.box(1.5, .3, .3, s.accent, { y: 3.68, z: 1 }); T.box(1.6, .5, .08, DARK, { y: 1.95, z: 2.72 }); for (let i = 0; i < 4; i++) T.box(1.5, .05, .1, CHROME, { y: 1.78 + i * .11, z: 2.74 });
    for (const x of [-.86, .86]) { L.cyl(.17, .17, .06, '#fff3c4', { x, y: 1.98, z: 2.76, rx: Math.PI / 2 }); L.add(new THREE.SphereGeometry(.12, 8, 6), '#ff5a2a', { x, y: 3.6, z: 1.05 }); L.add(new THREE.SphereGeometry(.12, 8, 6), '#ff5a2a', { x, y: 3.55, z: -2.75 }); }
    // Stop-sign arm and roof rack of spare tyres
    T.cyl(.34, .34, .05, '#d9281c', { x: 1.42, y: 2.55, z: .85, rx: Math.PI / 2 }, 8).box(.35, .06, .06, DARK, { x: 1.15, y: 2.55, z: .85 });
    for (const z of [-2, -.6]) T.add(new THREE.TorusGeometry(.42, .17, 7, 14).rotateX(Math.PI / 2), DARK, { y: 3.72, z });
    return { side: [1.12, 2.1, -.3], roof: [3.62, .3, .9], tail: [2.12, -2.97], ex: [[-.7, 1.55, -2.95], [.7, 1.55, -2.95]] };
  },
  viper(P, T, L, s) {
    P.add(slab([[-2.35, 1.58], [-2.45, 2.18], [-1.7, 2.42], [.2, 2.3], [2.6, 1.86], [2.68, 1.6]], 2), s.paint);
    const c = [[-1.75, 2.36], [-.75, 2.9], [-.05, 2.92], [1.1, 2.14]], tp = [2.2, 2.92, .72]; P.add(slab(c, 1.6, { taper: tp }), s.paint);
    T.add(slab([[-1, 2.42], [-.66, 2.78], [-.08, 2.8], [.55, 2.36]], 1.7, { taper: tp, bevel: .02 }), GLASS).add(pane(c[2], c[3], 1.35, tp), GLASS);
    P.add(slab([[-2.3, 1.72], [-1.2, 2.06], [2.2, 1.78], [1.9, 1.7]], 2.12, { bevel: .03 }), s.accent);
    P.box(2.5, .08, .62, s.accent, { y: 3.16, z: -2.3, rx: .16 }); for (const x of [-1.24, 1.24]) P.box(.06, .42, .8, s.paint, { x, y: 3.1, z: -2.3 }); for (const x of [-.6, .6]) T.box(.09, .85, .3, DARK, { x, y: 2.72, z: -2.2, rx: .2 });
    P.box(.5, .24, .9, s.paint, { y: 3, z: -.5 }); T.box(.4, .15, .04, DARK, { y: 3.02, z: -.03 });
    for (const x of [-.66, .66]) { L.box(.55, .1, .08, '#fff3c4', { x, y: 1.93, z: 2.58, ry: x > 0 ? .3 : -.3 }); T.add(new THREE.ConeGeometry(.08, .5, 6), '#fff8e6', { x: x * .5, y: 1.6, z: 2.72, rx: Math.PI - .25 }); }
    for (const x of [-.3, .3]) T.box(.1, .04, 1.3, DARK, { x, y: 2.2, z: 1.4, rx: .18 });
    T.cyl(.13, .17, .5, STEEL, { y: 2.26, z: -2.5, rx: Math.PI / 2 }, 12);
    return { side: [1.09, 1.92, -.35], roof: [3.13, -.5, .55], tail: [1.86, -2.5], ex: [[0, 2.26, -2.75]] };
  },
  rhino(P, T, L, s) {
    P.add(slab([[-2.45, 1.55], [-2.55, 2.4], [1.05, 2.4], [2.35, 2.3], [2.5, 1.9], [2.3, 1.55]], 2.12, { bevel: .1 }), s.paint);
    const c = [[-2.4, 2.35], [-2.15, 3.18], [.5, 3.2], [1.05, 2.38]], tp = [2.35, 3.2, .82]; P.add(slab(c, 2, { taper: tp, bevel: .1 }), s.paint);
    for (const z of [-1.6, -.65, .25]) T.add(slab([[z - .32, 2.58], [z - .28, 2.95], [z + .28, 2.95], [z + .34, 2.58]], 2.1, { taper: tp, bevel: .02 }), GLASS);
    T.add(pane([.58, 3.05], [.96, 2.52], 1.55, tp, .12), GLASS).box(1.15, .32, .05, GLASS, { y: 2.85, z: -2.42, rx: .28 });
    // Horn, ears and bolted armour
    T.add(new THREE.ConeGeometry(.3, 1.35, 9), '#ece2cb', { y: 2.72, z: 2.5, rx: .55 }).add(new THREE.ConeGeometry(.17, .6, 8), '#ece2cb', { y: 2.62, z: 1.75, rx: .2 });
    T.box(2.2, .5, .3, STEEL, { y: 1.72, z: 2.58 }); for (const x of [-.85, -.4, .4, .85]) T.cyl(.07, .07, .1, DARK, { x, y: 1.8, z: 2.75, rx: Math.PI / 2 }, 6);
    for (const x of [-.8, .8]) L.box(.34, .16, .08, '#fff3c4', { x, y: 2.14, z: 2.48 });
    T.box(1.6, .06, 2.1, DARK, { y: 3.42, z: -.85 }); for (const x of [-.78, .78]) T.box(.06, .22, 2.1, DARK, { x, y: 3.5, z: -.85 });
    T.box(.42, .4, .28, '#b3201a', { x: .45, y: 3.62, z: -1.5 }).box(.42, .4, .28, '#54603a', { x: -.1, y: 3.62, z: -1.5 }).add(new THREE.TorusGeometry(.38, .16, 7, 14).rotateX(Math.PI / 2), '#1a1716', { x: -.2, y: 3.58, z: -.5 });
    for (const x of [-.6, -.2, .2, .6]) L.box(.26, .14, .06, '#fff3c4', { x, y: 3.42, z: .32 });
    T.add(new THREE.TorusGeometry(.46, .2, 8, 16), '#1a1716', { y: 2.12, z: -2.72 }).cyl(.2, .2, .2, STEEL, { y: 2.12, z: -2.72, rx: Math.PI / 2 }, 8);
    return { side: [1.11, 2.02, -.6], roof: null, hood: [2.44, 1.5], tail: null, ex: [[-.8, 1.55, -2.6], [.8, 1.55, -2.6]] };
  },
  scorcho(P, T, L, s) {
    P.add(slab([[-1.95, 1.55], [-2.05, 2.15], [.35, 2.25], [.4, 1.55]], 1.85, { bevel: .1 }), s.paint).add(slab([[.3, 1.6], [.3, 2.15], [2.2, 2], [2.3, 1.6]], 1.05), s.paint);
    const c = [[-1.85, 2.15], [-1.55, 2.86], [-.15, 2.9], [.2, 2.22]], tp = [2.15, 2.9, .84]; P.add(slab(c, 1.75, { taper: tp, bevel: .1 }), s.paint);
    T.add(slab([[-1.25, 2.3], [-1.15, 2.72], [-.3, 2.74], [-.1, 2.3]], 1.86, { taper: tp, bevel: .02 }), GLASS).add(pane(c[2], c[3], 1.35, tp, .12), GLASS).add(pane(c[0], c[1], 1.1, tp, .12), GLASS);
    T.box(.8, .5, 1.1, STEEL, { y: 2.32, z: 1.1 }).box(.95, .34, .75, CHROME, { y: 2.72, z: 1.1 }); for (const z of [.85, 1.12, 1.39]) for (const x of [-.24, .24]) T.cyl(.13, .09, .34, CHROME, { x, y: 3.04, z }, 9);
    for (const x of [-1, 1]) for (let i = 0; i < 4; i++) T.cyl(.075, .075, .8, CHROME, { x: x * .72, y: 2.2, z: .7 + i * .25, rz: -x * 1.0, ry: x * .3 }, 8);
    T.box(.95, .85, .1, CHROME, { y: 1.98, z: 2.34 }).box(.78, .7, .12, DARK, { y: 1.98, z: 2.36 }); for (const x of [-.72, .72]) { L.add(new THREE.SphereGeometry(.2, 10, 8), '#fff3c4', { x, y: 2.1, z: 2.2 }); T.cyl(.22, .16, .24, CHROME, { x, y: 2.1, z: 2.06, rx: Math.PI / 2 }, 12); }
    // Scorpion tail curling over the roof, claws up front
    let y = 2.35, z = -2.15, a = -.75; for (let i = 0; i < 7; i++) { P.add(new THREE.SphereGeometry(.36 - i * .025, 10, 7), i % 2 ? s.accent : s.paint, { y, z, sx: 1.15 }); y += Math.cos(a) * .46; z += Math.sin(a) * .46; a += .42; }
    T.add(new THREE.ConeGeometry(.16, .75, 8), '#1f1a18', { y: y + .02, z: z + .12, rx: 2.1 });
    for (const x of [-1, 1]) { P.cyl(.1, .13, .9, s.paint, { x: x * .85, y: 1.75, z: 2.5, rx: 1.35, rz: 0 }, 8); for (const q of [-.16, .16]) P.add(new THREE.ConeGeometry(.12, .62, 7), s.accent, { x: x * .85 + q, y: 1.86, z: 3.1, rx: Math.PI / 2, rz: 0 }); }
    return { side: [.95, 1.88, -.85], roof: null, tail: [1.85, -2.14], ex: [[-1.2, 2.35, .4], [1.2, 2.35, .4]] };
  },
  hauler(P, T, L, s) {
    P.add(slab([[.2, 1.55], [.2, 2.62], [2.35, 2.5], [2.6, 2.25], [2.6, 1.55]], 1.6, { bevel: .1 }), s.paint);
    P.add(slab([[-1.2, 1.55], [-1.2, 3.35], [-1, 3.55], [0, 3.55], [.5, 2.68], [.5, 1.55]], 2.05, { bevel: .1 }), s.paint);
    T.add(slab([[-.7, 2.55], [-.7, 3.15], [-.1, 3.15], [.2, 2.55]], 2.11, { bevel: .02 }), GLASS).add(pane([0, 3.5], [.5, 2.68], 1.7, null, .12), GLASS).box(1.3, .5, .05, GLASS, { y: 2.95, z: -1.24 });
    P.box(1.68, .18, 2.2, s.accent, { y: 1.95, z: 1.35 }).box(2.12, .18, 1.6, s.accent, { y: 1.95, z: -.38 }).box(1.7, .2, .5, s.accent, { y: 3.62, z: .12, rx: .2 });
    T.box(1.5, .3, 1.7, DARK, { y: 1.68, z: -1.95 }).cyl(.5, .5, .12, STEEL, { y: 1.9, z: -1.95 }, 14).box(1.9, .3, .14, STEEL, { y: 1.65, z: -2.82 });
    T.box(1.2, .85, .1, CHROME, { y: 2.02, z: 2.66 }); for (let i = 0; i < 7; i++) T.box(.07, .74, .06, DARK, { x: -.45 + i * .15, y: 2.02, z: 2.72 });
    for (const x of [-1.12, 1.12]) { T.cyl(.13, .13, 2.5, CHROME, { x, y: 2.9, z: -1.3 }, 10).cyl(.17, .17, 1, STEEL, { x, y: 2.6, z: -1.3 }, 10).cyl(.13, .14, .4, CHROME, { x, y: 4.25, z: -1.4, rx: -.5 }, 10); L.box(.3, .26, .08, '#fff3c4', { x: x * .74, y: 2.05, z: 2.64 }); T.cyl(.3, .3, 1.1, CHROME, { x: x * .92, y: 1.62, z: -.2, rx: Math.PI / 2 }, 12); }
    for (const x of [-.7, -.35, 0, .35, .7]) L.box(.16, .1, .1, '#ffb43a', { x, y: 3.74, z: .2 });
    // Longhorn skull on the grille
    T.add(new THREE.SphereGeometry(.3, 10, 8), '#fbf4e2', { y: 2.75, z: 2.68 }).box(.3, .5, .2, '#fbf4e2', { y: 2.4, z: 2.8 }); for (const x of [-.12, .12]) T.add(new THREE.SphereGeometry(.08, 6, 5), DARK, { x, y: 2.74, z: 2.94 });
    for (const k of [-1, 1]) T.cyl(.09, .13, .8, '#d9c7a0', { x: k * .6, y: 2.9, z: 2.68, rz: k * 1.35 }, 7).add(new THREE.ConeGeometry(.09, .6, 7), '#8a6f48', { x: k * 1.08, y: 3.2, z: 2.68, rz: -k * .35 });
    return { side: [1.06, 2.3, -.42], roof: [3.68, -.55, .9], tail: null, ex: [[-1.12, 4.45, -1.5], [1.12, 4.45, -1.5]] };
  }
};

function chassis(T, L, s) {
  for (const x of [-.62, .62]) T.box(.16, .22, 4.7, DARK, { x, y: 1.38 });
  T.box(1.3, .3, 1.1, STEEL, { y: 1.28, z: .9 }).box(.7, .45, .7, DARK, { y: 1.15, z: -.2 });
  for (const z of [-BASE_Z, BASE_Z]) {
    T.cyl(.13, .13, TRACK_X * 2 - .5, STEEL, { y: WHEEL_R, z, rz: Math.PI / 2 }, 8).add(new THREE.SphereGeometry(.33, 9, 7), s.rim, { y: WHEEL_R, z });
    for (const x of [-.86, .86]) for (const q of [-.2, .2]) T.cyl(.09, .09, .5, s.accent === '#1f1a18' ? '#e5341d' : s.accent, { x, y: 1.52, z: z + q, rz: x > 0 ? .28 : -.28, rx: q }, 8).cyl(.05, .05, .75, CHROME, { x: x * 1.04, y: 1.2, z: z + q, rz: x > 0 ? .28 : -.28, rx: q }, 6);
    T.cyl(.06, .06, 1.9, STEEL, { x: .45, y: 1.12, z: z * .52, rx: Math.PI / 2 }, 6).cyl(.06, .06, 1.9, STEEL, { x: -.45, y: 1.12, z: z * .52, rx: Math.PI / 2 }, 6);
  }
  T.cyl(.08, .08, 2, STEEL, { y: 1.42, z: 2.62, rz: Math.PI / 2 }, 8).cyl(.08, .08, 1.9, STEEL, { y: 1.42, z: -2.6, rz: Math.PI / 2 }, 8);
}

function wheelGeo() {
  const g = new Parts(), R = WHEEL_R, tyre = new THREE.LatheGeometry([[.42, -.36], [.74, -.42], [R - .1, -.36], [R - .05, -.18], [R - .05, .18], [R - .1, .36], [.74, .42], [.42, .36]].map(p => new THREE.Vector2(p[0], p[1])), 20);
  g.add(tyre, '#4d4540', { rz: Math.PI / 2 });
  for (let i = 0; i < 16; i++) for (const s of [-1, 1]) {
    const a = (i + (s > 0 ? .5 : 0)) / 16 * TAU, b = new THREE.BoxGeometry(.4, .12, .17).rotateY(s * .45).translate(s * .22, R - .03, 0).rotateX(a);
    g.add(b, '#37302c');
  }
  g.cyl(.45, .45, .56, '#ffffff', { rz: Math.PI / 2 }, 14).cyl(.3, .3, .6, '#6a6562', { rz: Math.PI / 2 }, 10).cyl(.14, .1, .74, '#ffffff', { rz: Math.PI / 2 }, 8);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.add(new THREE.BoxGeometry(.64, .32, .1).translate(0, .28, 0).rotateX(a), '#ffffff'); }
  return g.build();
}

/* One shared texture sheet for race numbers and name plates. */
function decalSheet() {
  return canvasTex(1024, 1024, g => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    SPECS.forEach((s, i) => {
      const y = i * 128 + 64;
      g.fillStyle = '#fff1d6'; g.beginPath(); g.arc(64, y, 58, 0, TAU); g.fill(); g.lineWidth = 7; g.strokeStyle = '#1d1310'; g.stroke();
      g.fillStyle = '#1d1310'; g.font = 'italic 900 74px Impact, "Arial Narrow", sans-serif'; g.fillText(s.no, 60, y + 4);
      g.font = 'italic 900 88px Impact, "Arial Narrow", sans-serif'; g.lineWidth = 14; g.lineJoin = 'round'; g.strokeStyle = '#1d1310'; g.strokeText(s.name.toUpperCase(), 384, y + 4, 470);
      g.fillStyle = s.accent === '#1f1a18' ? '#fff1d6' : s.accent; g.fillText(s.name.toUpperCase(), 384, y + 4, 470);
    });
  });
}
function decalGeo(row, an) {
  const P = [], N = [], U = [], I = [], V = (...a) => new THREE.Vector3(...a);
  const quad = (c, right, up, w, h, u0, u1) => {
    const n = right.clone().cross(up), k = P.length / 3, v1 = 1 - row / 8, v0 = v1 - 1 / 8;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(c.x + right.x * a * w / 2 + up.x * b * h / 2, c.y + right.y * a * w / 2 + up.y * b * h / 2, c.z + right.z * a * w / 2 + up.z * b * h / 2); N.push(n.x, n.y, n.z); U.push(a < 0 ? u0 : u1, b < 0 ? v0 : v1); }
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const [sx, sy, sz] = an.side, UP = V(0, 1, 0);
  quad(V(sx + .02, sy, sz), V(0, 0, -1), UP, .62, .62, 0, .125); quad(V(-sx - .02, sy, sz), V(0, 0, 1), UP, .62, .62, 0, .125);
  if (an.roof && an.roof[2] > .1) quad(V(0, an.roof[0] + .03, an.roof[1]), V(-1, 0, 0), V(0, 0, 1), an.roof[2], an.roof[2], 0, .125);
  if (an.hood) quad(V(0, an.hood[0] + .03, an.hood[1]), V(-1, 0, 0), V(0, -.07, 1).normalize(), .9, .9, 0, .125);
  if (an.tail) quad(V(0, an.tail[0], an.tail[1] - .03), V(-1, 0, 0), UP, 1.6, .42, .13, .62);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  return g;
}

/* Meshes shared by every race; only the world around them is rebuilt. */
class Fleet {
  constructor() {
    this.group = new THREE.Group();
    this.paint = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: .95 }); Noise.apply(this.paint, 'paint');
    this.trim = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.1 }); Noise.apply(this.trim, 'trim');
    this.lamp = Bloom.mark(new THREE.MeshBasicMaterial({ vertexColors: true }), 1);
    const decal = new THREE.MeshLambertMaterial({ map: decalSheet(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const flameG = new THREE.ConeGeometry(.22, 1.9, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -.95), flameG2 = new THREE.ConeGeometry(.12, 1.1, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -.55);
    const fm = new THREE.MeshBasicMaterial({ color: '#ff5210', opacity: .75, side: THREE.DoubleSide, fog: false, ...Bloom.light }), fm2 = fm.clone(); fm2.color.set('#ffc08a').multiplyScalar(2); fm.color.set('#ff3a10').multiplyScalar(1.3);
    const wg = wheelGeo(); AO.bind('wheel', [wg]);
    this.wheels = new THREE.InstancedMesh(wg, this.rubber = Noise.apply(new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: .4 }), 'tyre'), 32);
    this.wheels.castShadow = true; this.wheels.frustumCulled = false; this.group.add(this.wheels);
    this.bodies = SPECS.map((s, i) => {
      const P = new Parts(), T = new Parts(), L = new Parts(); chassis(T, L, s); const an = BODIES[s.id](P, T, L, s);
      const tz = an.tail ? an.tail[1] - .02 : -2.6, ty = an.tail ? an.tail[0] : 1.75;
      for (const x of [-.86, .86]) L.box(.2, .2, .08, '#ff2a18', { x: x * (s.id === 'scorcho' ? .8 : 1), y: ty + (s.id === 'bigyella' ? .55 : .06), z: tz });
      const b = new THREE.Group(); b.rotation.order = 'YXZ';
      const geos = [P, T, L].map(q => q.build()), lc = geos[2].attributes.color;
      for (let k = 0; k < lc.count; k++) { const w = lc.getY(k) > .6 ? 3.2 : lc.getY(k) > .3 ? 2 : 1.25; lc.setXYZ(k, lc.getX(k) * w, lc.getY(k) * w, lc.getZ(k) * w); }      // headlights brighter than white, so the film curve can roll them off; red and amber stay coloured
      const inTyre = (x, y, z) => Math.abs(Math.abs(x) - TRACK_X) < .4 && Math.hypot(y - WHEEL_R, Math.abs(z) - BASE_Z) < .92;
      AO.bind(s.id, geos, { floor: 0, solid: inTyre, min: [-1.9, 0, -2.8], max: [1.9, 3.6, 2.8] });
      for (const [q, m] of [[geos[0], this.paint], [geos[1], this.trim], [geos[2], this.lamp]]) { const me = new THREE.Mesh(q, m); me.castShadow = m !== this.lamp; me.receiveShadow = m !== this.lamp; b.add(me); }
      b.add(new THREE.Mesh(decalGeo(i, an), decal));
      b.userData.flames = an.ex.map(e => { const f = new THREE.Group(); f.add(new THREE.Mesh(flameG, fm), new THREE.Mesh(flameG2, fm2)); f.position.set(...e); if (e[1] > 2.5) f.rotation.x = .9; f.visible = false; b.add(f); return f; });
      for (let w = 0; w < 4; w++) this.wheels.setColorAt(i * 4 + w, new THREE.Color(s.rim));
      this.group.add(b); return b;
    });
    this.group.traverse(o => { o.userData.keep = true; });
    this.m = new THREE.Matrix4(); this.w = new THREE.Object3D(); this.w.rotation.order = 'YXZ';
  }
  setEnv(rt) { this.paint.envMap = this.trim.envMap = this.rubber.envMap = rt.texture; this.rubber.needsUpdate = true; this.paint.needsUpdate = this.trim.needsUpdate = true; }
  sync(v, i, show = true) {
    AO.track(i, v, show);
    const b = this.bodies[i]; b.visible = show;
    if (show) { b.position.set(v.x, v.y, v.z); b.rotation.set(v.pitch, v.yaw, v.roll); b.scale.set(1, v.squash, 1); b.updateMatrixWorld(); }
    for (let w = 0; w < 4; w++) {
      const o = this.w;
      if (!show) o.scale.setScalar(0); else {
        o.scale.setScalar(1); o.position.set(w % 2 ? -TRACK_X : TRACK_X, WHEEL_R + v.wh[w], w < 2 ? BASE_Z : -BASE_Z);
        o.rotation.set(v.spin, w < 2 ? v.steerVis : -v.steerVis * .35, 0);
      }
      o.updateMatrix(); this.m.multiplyMatrices(b.matrixWorld, o.matrix); this.wheels.setMatrixAt(i * 4 + w, this.m);
    }
    this.wheels.instanceMatrix.needsUpdate = true;
  }
}

/* ---------------------------------------------------------------- driving */
class Vehicle {
  constructor(i) { this.i = i; this.spec = SPECS[i]; this.loc = { i: 0, s: 0, d: 0 }; this.tmp = { i: 0, s: 0, d: 0 }; this.wh = [0, 0, 0, 0]; this.gp = [0, 0, 0, 0]; this.reset(); }
  reset() {
    Object.assign(this, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, yr: 0, pr: 0, rr: 0, steer: 0, steerVis: 0, thr: 0, brake: 0, nitroOn: false, nitro: .45, spin: 0, squash: 1, speed: 0, slip: 0, air: 0, lastAir: 0, landed: 0, contacts: 4, prog: 0, stuck: 0, pace: 1, finished: 0, off: false, stun: 0, rank: 0, peak: 0 });
  }
  place(track, s, d) {
    const o = track.at(s, d, {}); this.reset(); this.x = o.x; this.y = o.y; this.z = o.z; this.yaw = o.yaw; this.loc.i = o.i;
    track.locate(this.x, this.z, o.i, this.loc); this.prog = s; this.peak = s;
    for (let w = 0; w < 4; w++) this.gp[w] = this.y;
  }
  maxYaw(v) { return 1.55 * Math.min(1, v / 9) / (1 + Math.max(0, v - 12) * .021); }
  respawn(track) { const p = this.prog, n = this.nitro, k = this.peak; const s = ((p - 6) % track.L + track.L) % track.L; this.place(track, s, clamp(this.loc.d, -4, 4)); this.prog = p; this.peak = k; this.nitro = n; this.y += 1.2; }
  step(h, world) {
    const T = world.track, S = this.spec, L = this.loc, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = -fz, rz = fx;
    const s0 = L.s; T.locate(this.x, this.z, L.i, L);
    let ds = L.s - s0; if (ds > T.L / 2) ds -= T.L; else if (ds < -T.L / 2) ds += T.L; this.prog += ds;
    let vf = this.vx * fx + this.vz * fz, vl = this.vx * rx + this.vz * rz;
    const ground = this.contacts / 4, off = this.off = Math.abs(L.d) > ROAD_W + 1.8; this.stun = Math.max(0, this.stun - h);

    // Engine, brakes, nitro
    let a = 0; const nit = this.nitroOn && this.nitro > 0 && this.thr > 0;
    if (nit) this.nitro = Math.max(0, this.nitro - h * .34);
    this.boosting = nit;
    const vmax = S.top * (off ? .68 : 1) * (nit ? 1.27 : 1) * this.pace * (this.stun > 0 ? .6 : 1) * (this.wet ? .94 : 1);
    if (vf < vmax) a = S.acc * this.thr * (1 - (vf / vmax) ** 2) * (off ? .75 : 1) + (nit ? 9 : 0); else a = -(vf - vmax) * 1.3;
    if (this.brake) a = vf > 1 ? -24 * this.brake : (vf > -8 ? -9 : 0);
    else if (!this.thr) a -= clamp(vf, -1, 1) * 5;
    vf += a * h * (ground > 0 ? .35 + .65 * ground : 0);

    // Steering and sideways grip
    const drift = this.brake && Math.abs(this.steer) > .3 && vf > 10, want = -this.steer * this.maxYaw(Math.abs(vf)) * (drift ? 1.4 : 1) * (vf < -.5 ? -1 : 1);
    this.yr += (want - this.yr) * Math.min(1, h * (ground ? 8 : 1.2)) * (ground ? 1 : .5);
    if (ground) vl *= Math.exp(-S.grip * (drift ? .32 : off ? .65 : 1) * ground * h);
    this.slip = vl; this.yaw += this.yr * h;
    this.vx = fx * vf + rx * vl; this.vz = fz * vf + rz * vl;

    // Four springs hold the body up; wheels leave the ground whenever it falls away
    const kS = GRAV / (4 * .28); let F = 0, tp = 0, tr = 0, n = 0, bott = 0, gv = 0;
    const lx = -rx, lz = -rz, sp = Math.sin(this.pitch), sr = Math.sin(this.roll);
    for (let w = 0; w < 4; w++) {
      const ox = w % 2 ? -TRACK_X : TRACK_X, oz = w < 2 ? BASE_Z : -BASE_Z, wx = this.x + lx * ox + fx * oz, wz = this.z + lz * ox + fz * oz;
      this.tmp.i = L.i; T.locate(wx, wz, L.i, this.tmp);
      const g = T.surface(this.tmp.s, this.tmp.d, wx, wz), at = this.y - sp * oz + sr * ox, c = g - at, gr = clamp((g - this.gp[w]) / h, -16, 16); this.gp[w] = g;
      if (c > -.28) {
        n++; const av = this.vy - this.pr * oz + this.rr * ox;
        let f = kS * (c + .28) + (gr - av) * 1.7; if (c > .26) f += (c - .26) * kS * 7 + Math.max(0, gr - av) * 2.5;
        f = Math.max(0, f); F += f; tp -= f * oz; tr += f * ox;
      }
      if (c > .62) bott = Math.max(bott, c - .62); gv += gr / 4;
      this.wh[w] += (clamp(c, -.34, .42) - this.wh[w]) * Math.min(1, h * 28);
    }
    if (bott) { this.y += bott; if (this.vy < gv) this.vy = gv; }
    const was = this.contacts; this.contacts = n;
    this.vy += (F - GRAV) * h; this.pr += tp / 2.7 * h; this.rr += tr / 1.75 * h;
    if (n) {
      this.pr -= a * .42 * h * ground; this.rr += this.yr * vf * .34 * h * ground;
      this.pr *= Math.exp(-1.1 * h); this.rr *= Math.exp(-1.1 * h);
      const slope = (T.lerpArr(T.h, L.s + 3) - T.lerpArr(T.h, L.s - 3)) / 6 * Math.sign(fx * T.tx[L.i] + fz * T.tz[L.i]);
      this.vx -= fx * slope * 7 * h; this.vz -= fz * slope * 7 * h;
      if (this.air > .3) { this.lastAir = this.air; this.landed = Math.max(.01, -this.vy); }
      if (n > 1) this.air = 0;
    } else {
      this.air += h; const aim = -Math.atan2(this.vy, Math.max(8, vf)) * .55;
      this.pr += ((aim - this.pitch) * 9 - this.pr * 2.6) * h; this.rr += (-this.roll * 8 - this.rr * 2.2) * h;
    }
    this.pitch = clamp(this.pitch + this.pr * h, -.95, .95); this.roll = clamp(this.roll + this.rr * h, -.65, .65);
    if (Math.abs(this.pitch) >= .95) this.pr = 0; if (Math.abs(this.roll) >= .65) this.rr = 0;
    this.x += this.vx * h; this.y += this.vy * h; this.z += this.vz * h;

    // Soft walls and hard scenery
    const lim = T.lim[L.i] - 1.4, over = Math.abs(L.d) - lim;
    if (over > 0) {
      const sgn = Math.sign(L.d), nx = -T.tz[L.i] * sgn, nz = T.tx[L.i] * sgn, vn = this.vx * nx + this.vz * nz;
      this.x -= nx * Math.min(over, .4); this.z -= nz * Math.min(over, .4);
      if (vn > 0) { this.vx -= nx * vn * 1.25; this.vz -= nz * vn * 1.25; if (vn > 7) this.bump = vn; }
    }
    for (const o of world.solids) {
      const dx = this.x - o.x, dz = this.z - o.z, r = o.r + 1.7, d2 = dx * dx + dz * dz;
      if (d2 < r * r) { const d = Math.sqrt(d2) || .01, nx = dx / d, nz = dz / d, vn = this.vx * nx + this.vz * nz; this.x += nx * (r - d); this.z += nz * (r - d); if (vn < 0) { this.vx -= nx * vn * 1.4; this.vz -= nz * vn * 1.4; if (vn < -6) this.bump = -vn; } }
    }
    this.speed = vf; this.spin += vf / WHEEL_R * h * (nit && was ? 1.1 : 1);
    this.steerVis += (-this.steer * .5 - this.steerVis) * Math.min(1, h * 12);
    this.squash += (1 - this.squash) * Math.min(1, h * 7);
    this.stuck = Math.abs(vf) < 3 && this.thr > .5 ? this.stuck + h : 0;
  }
}

/* Truck against truck: two discs each, momentum shared by mass. Calls back with the strength of real hits. */
function collidePair(a, b, onHit) {
  const dx0 = b.x - a.x, dz0 = b.z - a.z; if (dx0 * dx0 + dz0 * dz0 > 42) return;
  const dy = a.y - b.y;
  if (Math.abs(dy) > 1.5) {
    if (dx0 * dx0 + dz0 * dz0 > 8) return;
    const up = dy > 0 ? a : b, dn = dy > 0 ? b : a;
    if (Math.abs(dy) < 3.1 && up.vy < dn.vy) { up.vy = dn.vy + 8.5; up.y += .1; dn.squash = .62; dn.stun = .7; dn.vx *= .8; dn.vz *= .8; onHit(up, dn, 12, true); }
    return;
  }
  for (const p of [-1.25, 1.25]) for (const q of [-1.25, 1.25]) {
    const ax = a.x + Math.sin(a.yaw) * p, az = a.z + Math.cos(a.yaw) * p, bx = b.x + Math.sin(b.yaw) * q, bz = b.z + Math.cos(b.yaw) * q;
    const dx = bx - ax, dz = bz - az, d2 = dx * dx + dz * dz, r = 3.05; if (d2 > r * r || d2 < 1e-4) continue;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, ma = a.spec.mass, mb = b.spec.mass, M = ma + mb, pen = (r - d) * .5;
    a.x -= nx * pen * mb / M; a.z -= nz * pen * mb / M; b.x += nx * pen * ma / M; b.z += nz * pen * ma / M;
    const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (vn < 0) {
      const J = -vn * 1.35 / (1 / ma + 1 / mb); a.vx -= nx * J / ma; a.vz -= nz * J / ma; b.vx += nx * J / mb; b.vz += nz * J / mb;
      const side = nx * -Math.cos(a.yaw) + nz * Math.sin(a.yaw), k = Math.min(3, -vn * .22); a.rr += side * k / ma; b.rr -= side * k / mb;
      if (vn < -5) onHit(a, b, -vn, false);
    }
  }
}

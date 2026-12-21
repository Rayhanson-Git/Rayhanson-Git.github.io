// A living web: one black node for each project, joined by strands that sway, reach for the cursor and fire.
// Drawn as a single distance field in a fragment shader, so nodes and strands melt into one body.
(function (root) {
  'use strict';

  // Which two sections the viewport centre sits between, and how far the camera has travelled.
  // The view holds for the first and last 30% of the way, so it is still while its section is read.
  function blendAt(centers, y) {
    const last = centers.length - 1;
    if (last < 1 || y <= centers[0]) return { i: 0, t: 0 };
    if (y >= centers[last]) return { i: last - 1, t: 1 };
    let i = 0;
    while (y >= centers[i + 1]) i++;
    const f = (y - centers[i]) / (centers[i + 1] - centers[i]);
    const s = Math.min(1, Math.max(0, (f - 0.3) / 0.4));
    return { i, t: s * s * (3 - 2 * s) };
  }

  // The middle of the named nodes; the world origin when none are named.
  function centroid(nodes, ids) {
    const picked = nodes.filter((n) => ids.includes(n.id));
    if (!picked.length) return { x: 0, y: 0 };
    return { x: picked.reduce((s, n) => s + n.x, 0) / picked.length, y: picked.reduce((s, n) => s + n.y, 0) / picked.length };
  }

  // World to screen: the camera's focus lands on its anchor, and one world unit is zoom x half the viewport height.
  function project(p, cam, view) {
    const k = (cam.zoom * view.h) / 2;
    return { x: cam.ax * view.w + (p.x - cam.fx) * k, y: cam.ay * view.h + (p.y - cam.fy) * k };
  }

  function mixCam(a, b, t) {
    const m = (key) => a[key] + (b[key] - a[key]) * t;
    return { fx: m('fx'), fy: m('fy'), zoom: m('zoom'), ax: m('ax'), ay: m('ay') };
  }

  // A strand is two tapered pieces that meet at a midpoint pushed sideways, thick at the nodes and thin between.
  function strand(a, b, sway, wEnd, wMid) {
    const mx = (a.x + b.x) / 2 - (b.y - a.y) * sway, my = (a.y + b.y) / 2 + (b.x - a.x) * sway;
    return [[a.x, a.y, mx, my, wEnd, wMid], [mx, my, b.x, b.y, wMid, wEnd]];
  }

  // An upright phone has no open half of the screen for the web. It starts small above the headline; as you scroll on
  // it grows and moves to the middle, where it stays behind the page.
  const NARROW_OVERVIEW = { zoom: 0.38, ax: 0.42, ay: 0.21 }, NARROW_DEEP = { zoom: 0.5, ax: 0.5, ay: 0.5 };
  function narrowCam(cam, overview) {
    const m = (key) => NARROW_DEEP[key] + (NARROW_OVERVIEW[key] - NARROW_DEEP[key]) * overview;
    return { fx: cam.fx, fy: cam.fy, zoom: cam.zoom * m('zoom'), ax: m('ax'), ay: m('ay') };
  }

  // The web enters from the right like the tiles do: it starts a little over one screen away, passes its place by
  // about a tenth of a screen and settles back. The result is how many screen-widths right of its place it sits.
  const ARRIVE_SECONDS = 1.3, ARRIVE_FROM = 1.15, OVERSHOOT = 1.70158;
  function arriveOffset(age) {
    const u = Math.min(1, Math.max(0, age / ARRIVE_SECONDS)) - 1;
    return ARRIVE_FROM * -((OVERSHOOT + 1) * u * u * u + OVERSHOOT * u * u);
  }

  // The hub is a blob of goo HUB_RADIUS of its knot's radius across (other knots' balls are 0.43), kept small: it is a
  // pool under the logo it holds, not a mass around it. A round core HUB_CORE across for its belly, and two slim lobes
  // reaching about to the logo's points, one under its left tip and a horn under its right blade. A lobe is
  // [ax, ay, bx, by, ra, rb]: a cone of goo from a, radius ra, out to b, radius rb. Lengths in blob radii, +y down.
  const HUB_RADIUS = 0.55, HUB_CORE = 0.8, LOBE_JOIN = 0.35;
  const HUB_LOBES = [[-0.3, 0.1, -1.25, 0.3, 0.5, 0.12], [0.3, -0.05, 1.2, -0.45, 0.46, 0.12]];
  // How far the hub's surface flow carries its goo: the broad eddies and the small ones, in blob radii per unit of
  // flow (the flow itself is at most 2.66, see swirl in the shader).
  const HUB_FLOW = 0.07, HUB_FLOW_FINE = 0.025;
  // The whole body's outline crawls by up to half of CRAWL + CRAWL_FINE on each axis, in viewport heights per unit of
  // zoom. Within CALM_FROM blob radii of the hub's centre, where the logo is, it crawls only CALM of that, rising to
  // the full crawl by CALM_TO, so the hub's edge never crawls in over the logo.
  const CRAWL = 0.024, CRAWL_FINE = 0.009, CALM = 0.55, CALM_FROM = 0.7, CALM_TO = 1.3;
  // Its weight: its lower half hangs by up to HUB_SAG of its radius (times 0.6 to 1.4, as a slow noise leans it) and its
  // belly spreads HUB_SPREAD wider than its top (see hubBlob).
  const HUB_SAG = 0.16, HUB_SPREAD = 0.12;
  // Strands end ROOT_INSET of the way out to the rim, deep enough inside the round core that the flow never carries the
  // rim past them, so their thick roots sit in the goo and the rim flows over them.
  const ROOT_INSET = 0.5;
  function hubRoot(centre, radius, toward, inset) {
    const dx = toward.x - centre.x, dy = toward.y - centre.y, len = Math.hypot(dx, dy) || 1;
    return { x: centre.x + (dx / len) * radius * inset, y: centre.y + (dy / len) * radius * inset };
  }

  // The hub's outline at rest, as the shader builds it (hubBlob): the core melted into its lobes, negative inside.
  const smin = (a, b, k) => { const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k)); return b + (a - b) * h - k * h * (1 - h); };
  const lobe = (x, y, [ax, ay, bx, by, ra, rb]) => {
    const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
    const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
    return Math.hypot(pax - bax * h, pay - bay * h) - (ra + (rb - ra) * h);
  };
  const hubShape = (x, y) => HUB_LOBES.reduce((d, l) => smin(d, lobe(x, y, l), LOBE_JOIN), Math.hypot(x, y) - HUB_CORE);

  // Where the hub's four drips hang (+y is down): just inside its lowest outline above each column. The columns sit in
  // the gaps between the strands leaving its underside (they cross the rim near x -0.79, -0.29 and 0.79), so no drip is
  // buried in a strand's root; the two longest rest drips (see DRIPS) hang mid-belly.
  const DRIP_XS = [-0.55, 0, 0.45, 0.22], DRIP_INSET = 0.06;
  const dripRoots = () => DRIP_XS.map((x) => {
    let y = 2;
    while (hubShape(x, y) > 0) y -= 0.005;
    return [x, y - DRIP_INSET];
  });

  const ease = (x) => x * x * (3 - 2 * x);
  // The hub's drips: seconds per cycle and the phase at t = 0. Staggered so they never fall in step, and all hanging
  // at t = 0 at clearly different lengths, each longer than the fillet that joins it, because reduced motion stops
  // the clock there.
  const DRIPS = [[11, 0.37], [14, 0.61], [9.5, 0.45], [16, 0.5]], PINCH = 0.68;
  // Past DRIP_REACH blob radii from the hub's centre no drip or drop can be, so the shader skips them there.
  const DRIP_REACH = 3.2;
  const REACH = 0.62; // how far a full thread stretches past its rest length, so it reads as a drip on a small hub too
  // One drip's life, in blob radii below its root: it fills slowly and necks, pinches off, the drop falls and thins
  // away within a second, and the thread springs back past its rest length before it settles. `join` is how softly
  // the drop melts into its thread; it eases to 0 just before the pinch, so the drop does not pop free.
  function dripPose(time, period, offset) {
    const ph = (((time / period + offset) % 1) + 1) % 1;
    if (ph < PINCH) {
      const fill = ease(ph / PINCH) ** 2, len = 0.08 + REACH * fill; // slow at first, then the weight wins
      const neck = 0.035 - 0.027 * ease(Math.max(0, (ph - 0.45) / (PINCH - 0.45)));
      return { len, neck, dropY: len, dropR: 0.07 * fill, join: Math.min(1, (PINCH - ph) / 0.02) };
    }
    const s = (ph - PINCH) * period; // seconds since it let go
    return {
      len: Math.max(0.04, 0.08 + REACH * Math.exp(-s * 6) * Math.cos(s * 9)), neck: 0.035 - 0.027 * Math.exp(-s * 3),
      dropY: 0.08 + REACH + s * s, dropR: 0.07 * Math.max(0, 1 - s), join: 0,
    };
  }

  // The logo the hub holds is the symbol of the horizontal logo PNG, its left 724 x 410; its ink fills rows 50 to 359.
  // The page's own logo (.mark) shows it, so it stays as sharp as any image on the page; the goo eating it is drawn
  // over it on a small canvas of its own (see start). It is LOGO_HALF blob radii to its half-width, wider than the blob,
  // so it reads at hero size and the blob stays a pool under it; LOGO_Y below the blob's centre. Everything about it is measured in its
  // half-widths from its centre, +y down.
  const SYMBOL_W = 724, SYMBOL_H = 410, LOGO_TALL = SYMBOL_H / SYMBOL_W, LOGO_HALF = 1.9, LOGO_Y = 0.04;
  const INK_TOP = (2 * 50 - SYMBOL_H) / SYMBOL_W, INK_BOTTOM = (2 * 359 - SYMBOL_H) / SYMBOL_W, INK_TALL = INK_BOTTOM - INK_TOP;
  // Its ink spans columns 50 to 679, so past INK_EDGE half-widths from its centre across, or INK_EDGE_Y below it, there
  // is none (a few source pixels' margin for the image's own smoothing).
  const INK_EDGE = 0.9, INK_EDGE_Y = 0.45;
  // The logo's width on screen, in the same units as the hub knot's radius `sr`.
  const markWidth = (sr) => 2 * LOGO_HALF * HUB_RADIUS * sr;
  // Where the logo sits, in CSS px: on the hub knot at (x, y), radius sr, its centre `centre` half-widths below the
  // blob's (see hubPose).
  function markBox(x, y, sr, centre) {
    const width = markWidth(sr), height = width * LOGO_TALL;
    return { left: x - width / 2, top: y + (centre * width) / 2 - height / 2, width, height };
  }
  // The canvas over the logo, `ratio` device px to a CSS px on a page `viewH` CSS px tall: its size, and what the shader
  // needs to place its pixels on the page (uRes, uOrigin), so they land exactly where the page's own canvas draws.
  function coverView(box, viewH, ratio) {
    const width = Math.max(1, Math.round(box.width * ratio)), height = Math.max(1, Math.round(box.height * ratio));
    return { width, height, res: viewH * ratio, origin: [box.left * ratio, box.top * ratio + height] };
  }
  // The goo is eating it. Its grip tightens and eases every SQUEEZE_SECONDS, pulling the logo down by up to BOB and
  // letting it rise as much; at t = 0 (and so under reduced motion) it is mid-grip with the logo at rest.
  const SQUEEZE_SECONDS = 6.5, BOB = 0.04, TIGHTEN = 0.12;
  // The surface it is sunk to lies WATER of the ink's height up from the ink's bottom. It is dragged down DRAG of the way
  // with the logo, is uneven by WAVE_STILL and heaves by WAVE_MOVE every WAVE_SECONDS: together never past 10-20%.
  // WAVES are the two ripples' frequencies across the logo, for the shader.
  const WATER = 0.15, DRAG = 0.7, WAVE_STILL = 0.015, WAVE_MOVE = 0.015, WAVE_SECONDS = 9, WAVES = [2.3, 4.1];
  // That is the surface against the logo's solid parts. Between them it sags by up to MENISCUS half-widths, so it reads
  // as clinging to the logo; the sag only uncovers, it never covers more of the logo.
  const MENISCUS = 0.05;
  // The tendrils wrapped over the logo, each two curves: an arm from its root in the goo (a) bending at b to its grip
  // on an edge of the logo (c), and a hook from there bending at hb over that edge to he. Then the arm's half-width at
  // the root and at the grip. Each has its own shape and thickness, so they read as grown, not drawn: one medium arm
  // over the red blade, a thinner one over the silver blade, a thin one round the left point, and (only on a large hub,
  // the first to draw back into the goo) four hair-thin strands, across the green swoosh, up the left wing, over the
  // middle and round the right tip.
  const GRIPS = [
    [-0.3, 0.56, -0.32, -0.12, 0.12, -0.4, 0.2, -0.52, 0.33, -0.45, 0.13, 0.04],
    [0.7, 0.56, 0.9, 0.18, 0.64, -0.13, 0.58, -0.28, 0.46, -0.18, 0.07, 0.02],
    [-0.74, 0.56, -0.9, 0.24, -0.64, -0.02, -0.56, -0.16, -0.44, -0.08, 0.05, 0.016],
    [0.2, 0.56, 0.3, 0.4, 0.5, 0.21, 0.6, 0.12, 0.62, 0.28, 0.045, 0.014],
    [-0.5, 0.56, -0.66, 0.34, -0.42, 0.18, -0.3, 0.08, -0.32, 0.26, 0.04, 0.012],
    [0.0, 0.56, -0.24, 0.08, -0.1, -0.24, -0.01, -0.36, 0.09, -0.29, 0.032, 0.01],
    [0.8, 0.5, 0.97, -0.1, 0.8, -0.38, 0.7, -0.48, 0.6, -0.39, 0.03, 0.01],
  ];
  // Logo sizes in CSS px of its half-width: under THICK_BELOW the tendrils thicken (by up to a fifth at THICK_FULL and
  // below) and half-widths never go under ROOT_PX at the root, GRIP_PX at the grip or TIP_PX at the hook's end, so a
  // phone sees them without shimmer; between FOURTH_FROM and FOURTH_FULL the strands from the fourth on grow out of the
  // goo.
  const THICK_FULL = 18, THICK_BELOW = 47, FOURTH_FROM = 40, FOURTH_FULL = 58, ROOT_PX = 1.5, GRIP_PX = 0.8, TIP_PX = 0.75;
  // Until grown they sit RISE half-widths lower, all under the surface, and rise into place whole: shrinking them toward
  // their roots instead would leave them nearly straight, which the shader's curve maths cannot draw precisely.
  const RISE = 1.1;
  // How much the bulges travelling down each arm swell it as it sucks the logo in, for the shader.
  const PERI = 0.3;
  const unit = (x) => Math.min(1, Math.max(0, x));
  // The engulfing goo at `time` on a hub `blobPx` CSS px across in blob radius: where the logo's centre sits, the
  // surface (its base height, unevenness and heave, for the shader's ripples), the tendrils (12 numbers each, written
  // into `grips` so a frame allocates no new buffer) and the narrowest a hook's end may taper to.
  function hubPose(time, blobPx, grips = new Float32Array(GRIPS.length * 12)) {
    const squeeze = Math.sin((2 * Math.PI * time) / SQUEEZE_SECONDS), bob = BOB * squeeze, pull = TIGHTEN * squeeze;
    const logoPx = LOGO_HALF * Math.max(blobPx, 1), px = (n) => n / logoPx;
    const thick = 1 + unit((THICK_BELOW - logoPx) / (THICK_BELOW - THICK_FULL)) / 5;
    const fourth = unit((logoPx - FOURTH_FROM) / (FOURTH_FULL - FOURTH_FROM));
    for (let k = 0; k < GRIPS.length; k++) {
      const g = GRIPS[k], out = k < 3 ? 1 : fourth, o = k * 12;
      for (let i = 0; i < 10; i++) {
        // Tightening draws the arm's bend toward its chord and the hook's toward its grip; a tendril not yet grown sits
        // lower, under the surface.
        let v = g[i];
        if (i === 2 || i === 3) v += ((g[i - 2] + g[i + 2]) / 2 - v) * pull;
        else if (i === 6 || i === 7) v += (g[i - 2] - v) * pull;
        grips[o + i] = i % 2 ? v + (1 - out) * RISE : v;
      }
      grips[o + 10] = Math.max(g[10] * thick, px(ROOT_PX));
      grips[o + 11] = Math.max(g[11] * thick, px(GRIP_PX));
    }
    return {
      centre: LOGO_Y / LOGO_HALF + bob,
      water: [INK_BOTTOM - INK_TALL * WATER - (1 - DRAG) * bob, WAVE_STILL, WAVE_MOVE * Math.sin((2 * Math.PI * time) / WAVE_SECONDS)],
      grips, count: fourth > 0 ? GRIPS.length : 3, tip: px(TIP_PX),
    };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      blendAt, centroid, project, mixCam, narrowCam, arriveOffset, strand, HUB_RADIUS, HUB_CORE, HUB_LOBES, LOBE_JOIN, HUB_FLOW,
      HUB_FLOW_FINE, CRAWL, CRAWL_FINE, CALM, CALM_FROM, HUB_SAG, HUB_SPREAD, ROOT_INSET, hubRoot, hubShape, DRIP_XS, dripRoots, DRIPS, PINCH, DRIP_REACH, dripPose, LOGO_TALL, LOGO_HALF, LOGO_Y,
      INK_TOP, INK_BOTTOM, INK_EDGE, INK_EDGE_Y, markWidth, markBox, coverView, BOB, WAVES, MENISCUS, GRIPS, PERI, hubPose,
    };
  }
  if (typeof document === 'undefined') return;

  const MAX_NODES = 18, MAX_SEGS = 40;
  const NARROW_DIM = 0.9; // behind a phone's full-width text the web is dimmed a touch, so the words stay readable
  const SAMPLE_FRAMES = 12, SLOW_FRAME_MS = 22, SLOW_SHARE = 8; // 8 of 12 frames over 22ms counts as slow
  // The logo's shape, for the meniscus: the symbol copied pixel for pixel into a 1024 x 512 canvas at (150, 51), so it
  // can have mipmaps (WebGL1 only gives them to power-of-two sizes). It is never drawn; only its alpha is read, blurred
  // to mipmap level MENISCUS_LEVEL (32 texels, a tenth of a half-width), so the cling is a smooth rise, not a step.
  const TEX_W = 1024, TEX_H = 512, TEX_X = 150, TEX_Y = 51, MENISCUS_LEVEL = 5;
  const COVER_RATIO = 3; // the canvas over the logo is drawn at the screen's own sharpness, up to this many px to a CSS px
  const glf = (v) => v.toFixed(4); // a number as GLSL reads it: always with a decimal point
  const SAG = 0.07; // how far a strand's middle hangs, as a share of its length // on a phone the whole web sits small above the headline
  const VERTEX = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';
  const FRAGMENT = `
#extension GL_OES_standard_derivatives : enable
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;        // the whole page's size in this canvas's pixels
uniform vec2 uOrigin;     // where this canvas's bottom-left pixel sits on the page, in those pixels from its top-left
uniform float uFront;     // 1 on the canvas over the logo: draw only the goo in front of it
uniform vec4 uNode[${MAX_NODES}];  // x, y, radius, flash; lengths in viewport heights
uniform vec4 uSeg[${MAX_SEGS}];    // ax, ay, bx, by
uniform vec3 uTaper[${MAX_SEGS}];  // width at a, width at b, pulse position along the piece
uniform int uNodes, uSegs;
uniform float uSmooth, uDepth, uLift, uTime, uRim;
uniform vec3 uInk, uBone, uSignal, uSheen;
uniform int uHub;         // the knot drawn as the hub blob; -1 for none
uniform vec3 uBlob;       // the hub blob's centre x, y and radius in viewport heights
uniform sampler2D uLogo;  // the logo symbol with mipmaps, for its alpha only (see uploadLogo)
uniform vec4 uMark;       // the logo's centre from the blob's in its half-widths; 1 once uLogo holds it; the meniscus's mipmap bias
uniform vec4 uWater;      // the surface it is sunk to: base height, unevenness, heave; the narrowest a hook ends (see hubPose)
uniform vec4 uGrip[${GRIPS.length * 3}];   // the tendrils, three per tendril: root, bend; grip, hook bend; hook end, half-widths
uniform int uGrips;       // how many tendrils are drawn
uniform vec4 uDrip[4];    // each hub drip: root x, y; thread length; neck radius (blob radii)
uniform vec4 uDrop[4];    // each drip's drop: x, y, radius; how softly it melts into its thread, 0 once it falls
const float HUB_SWELL = 0.35;   // how far its swellings push out: up to 0.19 of its radius
const float HUB_DOME = 0.75;    // its dome rises over this share of its radius, so it reads as a heavy ball, not a disc
const float HUB_JOIN = 1.2;     // how wide the fillet is where the hub meets its strands, in uSmooth

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Value noise and its gradient in one evaluation. The quintic fade keeps the gradient smooth across cells, so a flow
// built on it leaves no seams in the lighting.
vec3 noised(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f - 1.0) * (f - 1.0);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), e = hash(i + vec2(1.0, 1.0)), k = a - b - c + e;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * vec2(b - a + k * u.y, c - a + k * u.x));
}
// The noise's slope turned a quarter: a flow with no sources or sinks, so the goo slides round itself and never piles up.
vec2 swirl(vec2 x) { vec3 n = noised(x); return vec2(n.z, -n.y); }

// A lobe of the hub: a cone of goo from a, radius ra, out to b, radius rb.
float lobe(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

// The hub: a heavy blob of the same goo, in blob radii from its centre (+y down). It sags, its surface flows, and soft
// swellings travel over it and creep down. m returns the point of the goo's own frame under p, so the skin can ride the
// same flow; drips, its drips, kept apart so they melt into it with a fillet of their own size.
float hubBlob(vec2 p, float fine, out vec2 m, out float drips) {
  vec2 l = (p - uBlob.xy) / uBlob.z, v1 = vec2(0.0);
  float r = length(l), near = smoothstep(2.6, 1.7, r); // the flow fades to nothing before its box, so the box leaves no seam
  m = l;
  if (fine > 0.5 && near > 0.0) {
    v1 = swirl(l * 0.9 + vec2(0.0, uTime * 0.035));             // broad slow eddies
    vec2 v2 = swirl(l * 2.2 + v1 * 0.6 + vec2(uTime * 0.03, 5.3)); // smaller ones, carried by the broad
    m += (v1 * ${HUB_FLOW} + v2 * ${HUB_FLOW_FINE}) * near;
  }
  // Its weight: the lower half spreads and hangs, further on one side than the other, and the lean shifts over half a
  // minute. Below the blob the pull is a plain shift, so the drips hanging there are moved, not stretched.
  if (r < 3.5) {
    float w = smoothstep(3.5, 2.5, r);
    m.x *= 1.0 - ${glf(HUB_SPREAD)} * smoothstep(-0.4, 1.1, m.y) * w;
    m.y -= ${glf(HUB_SAG)} * smoothstep(-0.5, 1.3, m.y) * (0.6 + 0.8 * noise(vec2(m.x * 1.3 + 4.0, uTime * 0.03))) * w;
  }
  float d = length(m) - ${glf(HUB_CORE)}; // the core, melted into its lobes (see HUB_LOBES)
${HUB_LOBES.map(([ax, ay, bx, by, ra, rb]) => `  d = smin(d, lobe(m, vec2(${glf(ax)}, ${glf(ay)}), vec2(${glf(bx)}, ${glf(by)}), ${glf(ra)}, ${glf(rb)}), ${glf(LOBE_JOIN)});`).join('\n')}
  if (fine > 0.5 && near > 0.0) {
    // Soft swellings rise through the skin, ride the eddies round and creep down. They only ever push outward.
    vec2 g = m * 1.9 + v1 * 1.2 + vec2(uTime * 0.02, -uTime * 0.045);
    float lump = max(0.6 * noise(g) + 0.4 * noise(g * 2.3 + 7.0) - 0.45, 0.0);
    d -= HUB_SWELL * lump * near * smoothstep(0.3, 0.0, max(d, 0.0));
  }
  drips = 1000.0;
  if (fine > 0.5 && r < ${DRIP_REACH.toFixed(1)}) {
    // Drips: a thread fills and necks under the belly, and its drop lets go and falls. They ride the goo's frame.
    float px = 0.75 / (uBlob.z * uRes.y); // never thinner than 3/4 px
    for (int k = 0; k < 4; k++) {
      vec4 a = uDrip[k], b = uDrop[k];
      vec2 v = m - a.xy;
      float h = clamp(v.y / a.z, 0.0, 1.0);
      float thread = length(v - vec2(0.0, a.z * h)) - mix(0.08, max(a.w, px), h);
      float drop = b.z > 0.0 ? length(m - b.xy) - b.z : 1000.0; // a spent drop leaves nothing behind
      drips = min(drips, smin(thread, drop, 0.06 * b.w + 0.0001));
    }
  }
  return d;
}

// Distance to the whole body. fire collects the red of flashing nodes and travelling pulses.
// fine adds the veins and threads; the shadow pass leaves them out to save work. hubAt is the hub's goo frame (see hubBlob).
// own is how much of the hub a point is, fading out over its fillet: x counts its drips, y only the blob itself.
float body(vec2 p, out float fire, float fine, out vec2 hubAt, out vec2 own) {
  // The outline never holds still: slow noise pushes the whole field about, so every edge crawls.
  vec2 q = p / uLift;
  float calm = uHub >= 0 ? mix(${glf(CALM)}, 1.0, smoothstep(${glf(CALM_FROM)}, ${glf(CALM_TO)}, length(p - uBlob.xy) / max(uBlob.z, 0.0001))) : 1.0;
  p += (vec2(noise(q * 7.0 + uTime * 0.13), noise(q * 7.0 + 19.3 - uTime * 0.11)) - 0.5) * ${glf(CRAWL)} * uLift * calm;
  p += (vec2(noise(q * 19.0 - uTime * 0.2), noise(q * 19.0 + 7.1 + uTime * 0.17)) - 0.5) * ${glf(CRAWL_FINE)} * uLift * calm;
  float d = 1000.0, hubD = 1000.0, drips = 1000.0;
  fire = 0.0;
  hubAt = vec2(0.0);
  own = vec2(0.0);
  if (uHub >= 0) {
    hubD = hubBlob(p, fine, hubAt, drips) * uBlob.z;
    drips *= uBlob.z;
    own = smoothstep(uSmooth * HUB_JOIN, 0.0, vec2(min(hubD, drips), hubD));
  }
  for (int i = 0; i < ${MAX_NODES}; i++) {
    if (i >= uNodes) break;
    vec4 n = uNode[i];
    float seed = float(i) * 1.7;
    vec2 v = p - n.xy;
    float away = length(v), turn = atan(v.y, v.x);
    bool hub = i == uHub; // the blob stands in for this knot's ball
    float core = n.z * 0.43;
    if (!hub) {
      // A node is a small knot, not a disc: lobes swell and travel round its rim.
      float lobes = 0.11 * sin(turn * 3.0 + uTime * 0.6 + seed) + 0.07 * sin(turn * 7.0 - uTime * 0.9 + seed * 2.0) + 0.04 * sin(uTime * 0.8 + seed);
      d = smin(d, away - core * (1.0 + lobes), uSmooth);
    }
    if (!hub) fire += n.w * smoothstep(n.z * 1.0, 0.0, away);
    // Veins, bead and drip reach under four radii from the knot; pixels further off skip them. The hub has its own
    // swellings and drips instead: veins joined through its wide fillet would flare into a spiky star.
    if (!hub && fine > 0.5 && away < n.z * 4.0) {
      // Veins creep out of the knot in nine directions, bending as they go and tapering to nothing.
      // A third are thick, a third thin, and a third are hairs that run furthest and wander most.
      for (int k = 0; k < 9; k++) {
        float fk = float(k);
        float aim = seed * 2.4 + fk * 0.698 + 0.3 * sin(uTime * 0.3 + seed + fk);
        float thin = mod(fk, 3.0) * 0.5;
        float run = n.z * (1.1 + 0.9 * thin + 1.2 * fract(sin(seed * 12.9 + fk * 78.2) * 43758.5));
        float bend = turn - aim - (0.3 + 0.25 * thin) * sin(away / n.z * 1.8 + uTime * 0.5 + fk * 2.0) * max(away / n.z - 0.6, 0.0);
        bend = mod(bend + 3.14159, 6.28318) - 3.14159;
        float along = away * cos(bend);
        float taper = clamp(1.0 - (along - core * 0.6) / run, 0.0, 1.0);
        float vein = (abs(bend) < 1.57 ? away * abs(sin(bend)) : away) - n.z * mix(0.042, 0.011, thin) * taper;
        d = smin(d, max(vein, along - (core * 0.6 + run)), uSmooth * 0.4);
      }
      // A bead of goo circles the knot, pulling away until it necks, then sinking back in.
      float orbit = uTime * (0.35 + 0.1 * sin(seed)) + seed * 2.3;
      vec2 bead = n.xy + vec2(cos(orbit), sin(orbit)) * n.z * (1.0 + 0.4 * sin(uTime * 0.6 + seed * 1.3));
      d = smin(d, length(p - bead) - n.z * 0.047, uSmooth * 0.8);
      // Every other knot drips: a thread hangs under it, stretching and drawing back, with a drop at its tip.
      if (mod(float(i), 2.0) < 1.0) {
        vec2 tip = n.xy + vec2(n.z * 0.2 * sin(uTime * 0.7 + seed), n.z * (1.3 + 0.9 * pow(0.5 + 0.5 * sin(uTime * 0.35 + seed * 3.1), 2.0)));
        vec2 ba = tip - n.xy;
        float h = clamp(dot(v, ba) / max(dot(ba, ba), 0.000001), 0.0, 1.0);
        d = smin(d, length(v - ba * h) - n.z * mix(0.072, 0.016, h), uSmooth * 0.6);
        d = smin(d, length(p - tip) - n.z * 0.043, uSmooth * 0.4);
      }
    }
  }
  for (int i = 0; i < ${MAX_SEGS}; i++) {
    if (i >= uSegs) break;
    vec4 s = uSeg[i];
    vec3 t = uTaper[i];
    vec2 pa = p - s.xy, ba = s.zw - s.xy;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.000001), 0.0, 1.0);
    float away = length(pa - ba * h);
    // Thick liquid beads on a thread: small swellings slide along each tendril.
    float beads = pow(0.5 + 0.5 * sin(h * 11.0 - uTime * 1.3 + float(i) * 2.1), 3.0);
    float w = mix(t.x, t.y, h) * (1.0 + 0.4 * beads);
    float pulse = exp(-(h - t.z) * (h - t.z) / 0.0256); // a pulse is a bulge that travels down the tendril
    d = smin(d, away - w * (1.0 + 2.2 * pulse), uSmooth * 0.6);
    fire += pulse * smoothstep(w * 7.0, 0.0, away);
    float wide = max(t.x, t.y), fi = float(i);
    // The side threads, capillaries and drip stay within twelve widths of the tendril; pixels further off skip them.
    if (fine > 0.5 && away < wide * 12.0) {
      // A tendril is a bundle: two finer threads run beside it, bowing apart and closing again like stretched sinew.
      vec2 across = normalize(vec2(-ba.y, ba.x) + 0.00001);
      float arc = sin(h * 3.14159);
      d = smin(d, length(pa - ba * h - across * arc * (1.0 + 0.5 * sin(uTime * 0.5 + fi)) * wide * 2.6) - wide * 0.34, uSmooth * 0.3);
      d = smin(d, length(pa - ba * h + across * arc * (0.8 + 0.5 * sin(uTime * 0.4 + fi * 1.7 + 2.0)) * wide * 3.8) - wide * 0.22, uSmooth * 0.25);
      // Capillaries: three hair-thin veins leave the tendril on alternate sides, curl as they go and taper to nothing.
      vec2 along = vec2(across.y, -across.x);
      for (int k = 0; k < 3; k++) {
        float fk = float(k);
        vec2 root = s.xy + ba * (0.2 + 0.3 * fk + 0.08 * sin(fi * 3.1 + fk * 5.0));
        vec2 dir = normalize(across * (mod(fk + fi, 2.0) < 1.0 ? 1.0 : -1.0) + along * 0.7 * sin(fi * 1.3 + fk * 2.0));
        float len = wide * (6.0 + 4.0 * fract(sin(fi * 12.9 + fk * 78.2) * 43758.5)) * (0.8 + 0.2 * sin(uTime * 0.3 + fi + fk * 1.7));
        vec2 pr = p - root;
        float hh = clamp(dot(pr, dir) / len, 0.0, 1.0);
        float curl = sin(hh * 3.14159) * len * 0.2 * sin(uTime * 0.4 + fi * 2.0 + fk);
        d = smin(d, length(pr - dir * len * hh - vec2(-dir.y, dir.x) * curl) - wide * mix(0.26, 0.04, hh), uSmooth * 0.2);
      }
      // And a short drip hangs from its middle, lengthening and drawing back.
      vec2 hang = p - (s.xy + ba * 0.5);
      float fall = wide * (2.2 + 1.8 * sin(uTime * 0.4 + fi * 1.9));
      float down = clamp(hang.y / fall, 0.0, 1.0);
      d = smin(d, length(hang - vec2(0.0, fall) * down) - wide * mix(0.36, 0.07, down), uSmooth * 0.4);
      d = smin(d, length(hang - vec2(0.0, fall)) - wide * 0.22, uSmooth * 0.3);
    }
  }
  // The hub joins last, with a wider fillet, so strands leave it thick and it reads as grown into the web. Its drips
  // join with the small fillet they always had, so nothing passing near them webs onto them.
  return smin(smin(d, hubD, uSmooth * HUB_JOIN), drips, uSmooth * 0.5);
}

// Distance from p to the curve from a bending toward b to c, and how far along it (0 to 1) the nearest point lies
// (Inigo Quilez's closed form for a quadratic Bezier). b is never on the line from a to c, so the curve truly bends.
vec2 bezier(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e = b - a, f = a - 2.0 * b + c, g = e * 2.0, h = a - p;
  float kk = 1.0 / dot(f, f), kx = kk * dot(e, f), ky = kk * (2.0 * dot(e, e) + dot(h, f)) / 3.0, kz = kk * dot(h, e);
  float pp = ky - kx * kx, q = kx * (2.0 * kx * kx - 3.0 * ky) + kz, disc = q * q + 4.0 * pp * pp * pp;
  if (disc >= 0.0) {
    vec2 x = (vec2(1.0, -1.0) * sqrt(disc) - q) / 2.0;
    vec2 r = sign(x) * pow(abs(x), vec2(1.0 / 3.0));
    float t = clamp(r.x + r.y - kx, 0.0, 1.0);
    return vec2(length(h + (g + f * t) * t), t);
  }
  float z = sqrt(-pp), v = acos(clamp(q / (pp * z * 2.0), -1.0, 1.0)) / 3.0, m = cos(v), n = sin(v) * 1.732050808;
  vec2 t = clamp(vec2(m + m, -n - m) * z - kx, 0.0, 1.0);
  vec2 da = h + (g + f * t.x) * t.x, db = h + (g + f * t.y) * t.y;
  return dot(da, da) < dot(db, db) ? vec2(length(da), t.x) : vec2(length(db), t.y);
}

// The goo eating the logo, in front of it, at l (logo half-widths from its centre, +y down): everything below the
// surface (surf, its height above l) and the tendrils wrapped over the logo, each melted into the surface at its root.
// Negative inside. It is only worked out on the canvas over the logo, which is the logo's own box.
float engulf(vec2 l, float surf) {
  float f = surf - l.y;
  for (int k = 0; k < ${GRIPS.length}; k++) {
    if (k >= uGrips) break;
    vec4 g = uGrip[k * 3], h = uGrip[k * 3 + 1], e = uGrip[k * 3 + 2];
    vec2 arm = bezier(l, g.xy, g.zw, h.xy), hook = bezier(l, h.xy, h.zw, e.xy);
    // Swellings run down the arm toward its root, one after another, as if it were swallowing.
    float gulp = pow(0.5 + 0.5 * sin(arm.y * 9.0 + uTime * 1.4 + float(k) * 1.9), 3.0);
    float t = min(arm.x - mix(e.z, e.w, arm.y) * (1.0 + ${glf(PERI)} * gulp), hook.x - max(e.w * (1.0 - 0.5 * hook.y), uWater.w)); // the hook tapers
    f = smin(f, t, 0.05);
  }
  return f;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x + uOrigin.x, uOrigin.y - gl_FragCoord.y) / uRes.y;
  float fire, unused;
  vec2 hubAt, own, unusedAt, unusedOwn;
  float d = body(p, fire, 1.0, hubAt, own);
  vec2 slope = vec2(dFdx(d), -dFdy(d));
  float px = max(length(slope), 0.00001);
  float inside = smoothstep(px, -px, d);

  // The goo eating the logo, drawn only on the canvas over the page's own logo, in the logo's frame: on the hub's
  // centre and rigid, so it moves with the logo (see markBox) and neither the crawl nor the flow bends it from it.
  float front = 1.0, lipShows = 1.0, fade = 1.0; // the goo in front of it (viewport heights), how much its edge shows
  if (uFront > 0.5) {
    vec2 l = (p - uBlob.xy) / (uBlob.z * ${glf(LOGO_HALF)}) - uMark.xy;
    float surf = uWater.x + uWater.y * sin(l.x * ${glf(WAVES[0])} + 1.0) + uWater.z * sin(l.x * ${glf(WAVES[1])} + 2.0);
    // The meniscus: the surface clings to the logo's solid parts and sags a little between them. It is judged once per
    // column, just above the surface, so it is smooth up and down and only ever lowers the goo off the logo. This is
    // the only texture read, on a uniform branch, so its mipmap level is well defined.
    vec2 cling = (vec2(${glf(TEX_X + SYMBOL_W / 2)}, ${glf(TEX_Y + SYMBOL_H / 2)}) + vec2(l.x, surf - ${glf(MENISCUS / 2)}) * ${glf(SYMBOL_W / 2)}) / vec2(${glf(TEX_W)}, ${glf(TEX_H)});
    float solid = 1.0;
    if (uMark.z > 0.5) solid = smoothstep(0.15, 0.85, texture2D(uLogo, cling, uMark.w).a);
    surf += ${glf(MENISCUS)} * (1.0 - solid);
    // Where there is no logo behind it the surface's edge is goo on goo: show it less there.
    lipShows = mix(mix(0.35, 1.0, solid), 1.0, smoothstep(${glf(MENISCUS)}, ${glf(4 * MENISCUS)}, abs(l.y - surf)));
    front = engulf(l, surf) * ${glf(LOGO_HALF)} * uBlob.z;
    // Its edge fades out toward the logo's points and under its bottom, so the surface closes into the blob with no seam.
    lipShows *= smoothstep(1.0, 0.85, abs(l.x)) * smoothstep(${glf(LOGO_TALL)}, 0.45, l.y);
    fade = smoothstep(1.0, ${glf(INK_EDGE)}, abs(l.x)) * smoothstep(${glf(LOGO_TALL)}, ${glf(INK_EDGE_Y)}, l.y);
  }
  vec2 slopeFront = vec2(dFdx(front), -dFdy(front));
  float covered = clamp(0.5 - front * uRes.y, 0.0, 1.0); // its edge is anti-aliased over one pixel (uRes.y px to a unit)

  // Fake depth: the body domes up from its edge. The hub is far wider than a strand, so its dome rises over most of
  // its radius and it reads as a heavy ball; the change runs over its fillet, so its strands meet it without a seam.
  // Its thin drips keep the strands' dome, or they would shade flat.
  fire *= 1.0 - own.x; // a pulse fades as it reaches the hub: no red anywhere on the heart of the web, drips included
  float depth = clamp(-d / mix(uDepth, HUB_DOME * uBlob.z, own.y), 0.0, 1.0);
  // The goo in front of the logo rounds over at its own edge, over about a tendril's width, so a tendril is as round
  // as a strand. Deeper in, it is the hub's own surface, so it is seen only as an edge, never as a second layer.
  float depthFront = clamp(-front / (uDepth * 0.4), 0.0, 1.0), domeFront = sqrt(depthFront * (2.0 - depthFront));
  float lip = covered * (1.0 - domeFront) * (1.0 - domeFront) * lipShows;
  float dome = mix(sqrt(depth * (2.0 - depth)), domeFront, lip);
  vec2 edge = mix(slope / px, slopeFront / max(length(slopeFront), 0.00001), lip);
  // Wet skin: fine ripples crawl over the surface and break up the highlights. On the hub they ride its flow, so the
  // surface is seen to slide.
  vec2 q = mix(p, uBlob.xy + hubAt * uBlob.z, own.x) / uLift;
  vec2 flow = q * 15.0 + vec2(noise(q * 5.0 + uTime * 0.05), noise(q * 5.0 + 9.0 - uTime * 0.04)) * 2.4;
  float veins = pow(1.0 - abs(noise(flow) * 2.0 - 1.0), 7.0); // thin ridges that wander and branch like veins
  float hairs = pow(1.0 - abs(noise(flow * 2.6 + 31.0) * 2.0 - 1.0), 9.0); // a finer net between them
  float skin = noise(q * 34.0 + uTime * 0.25) * 0.55 + noise(q * 80.0 - uTime * 0.2) * 0.3 + veins * 1.3 + hairs * 0.7;
  vec2 ripple = vec2(dFdx(skin), -dFdy(skin)) / px * 0.008 * uLift;
  vec3 n = normalize(vec3(edge * (1.0 - dome) - ripple, dome + 0.18));
  vec3 light = normalize(vec3(-0.55, -0.65, 0.55));
  float diff = max(dot(n, light), 0.0);
  float glint = max(reflect(-light, n).z, 0.0);
  float spec = pow(glint, 70.0), sheen = pow(glint, 8.0);
  // A faint red light from below; the hub is left without it, so the heart of the web stays black, not red.
  float under = pow(max(dot(n, normalize(vec3(0.6, 0.55, 0.4))), 0.0), 3.0) * (1.0 - own.x);
  float rim = pow(1.0 - dome, 3.0) * max(dot(edge, vec2(0.6, 0.7)), 0.0);
  rim += pow(1.0 - dome, 7.0) * uRim * 1.7; // a faint line round the whole edge keeps the black body off the dark ground
  // The body stays black. Only the tight glint and the edge are bright; the broad grey wash over the big blobs is kept
  // very low, or it reads as a film lying on the goo instead of light on it.
  vec3 col = uInk + uSheen * (0.07 * diff * dome + 0.03 * sheen) + uBone * (0.015 * diff + 0.95 * spec + 0.03 * sheen + 0.16 * rim) + uSignal * 0.09 * under * dome;
  col += (uSheen * 0.2 + uBone * 0.02) * (veins + hairs * 0.5) * dome; // the veins stand a little proud and paler
  col += uSignal * min(fire, 1.4) * (0.45 + 0.55 * dome);
  // Over the logo only the goo in front of it is drawn, opaque wherever it is, so it is never a hole onto the page.
  // Where no ink can be, past the ink's sides and under its bottom, it fades out over the same goo on the page's
  // canvas, so the canvas over the logo never shows as a box.
  if (uFront > 0.5) {
    gl_FragColor = vec4(col, 1.0) * covered * fade;
    return;
  }

  float shadow = smoothstep(0.03 * uLift, -0.015 * uLift, body(p - vec2(0.008, 0.016) * uLift, unused, 0.0, unusedAt, unusedOwn)) * 0.2 * (1.0 - inside);
  float halo = min(fire, 1.0) * 0.4 * (1.0 - inside) * smoothstep(0.05 * uLift, 0.0, d);
  // Premultiplied: the shadow darkens the page, the halo tints it.
  gl_FragColor = vec4(col * inside + uSignal * halo, min(inside + shadow + halo * 0.8, 1.0));
}`;

  // Colours come from the page's tokens, so the scene follows the palette.
  function tokenRGB(name) {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  }

  // Sets a canvas up to draw with the web's material. Returns null where WebGL cannot do it.
  function painter(canvas) {
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl || !gl.getExtension('OES_standard_derivatives')) return null;

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const loc = {};
    ['uRes', 'uOrigin', 'uFront', 'uNode', 'uSeg', 'uTaper', 'uNodes', 'uSegs', 'uSmooth', 'uDepth', 'uLift', 'uTime', 'uRim', 'uInk', 'uBone', 'uSignal', 'uSheen', 'uHub', 'uBlob', 'uLogo', 'uMark', 'uWater', 'uGrip', 'uGrips', 'uDrip', 'uDrop']
      .forEach((n) => { loc[n] = gl.getUniformLocation(prog, n); });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(loc.uInk, tokenRGB('--color-goo'));
    gl.uniform3fv(loc.uBone, tokenRGB('--color-bone'));
    gl.uniform3fv(loc.uSignal, tokenRGB('--color-signal'));
    gl.uniform3fv(loc.uSheen, tokenRGB('--color-sheen'));
    gl.uniform1f(loc.uRim, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--goo-rim')) || 0);
    gl.uniform1i(loc.uLogo, 0);
    // Unit 0 holds a clear 1 x 1 texture until takeLogo fills it, so the sampler is never left unbound.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.uniform1i(loc.uHub, -1); // no hub blob: every knot stays a knot (grip.js draws with this too)
    gl.uniform1f(loc.uFront, 0);
    gl.clearColor(0, 0, 0, 0);
    return { gl, loc };
  }

  // Puts the logo symbol (the left 724 x 410 of the horizontal logo) into the painter's texture (unit 0), copied pixel
  // for pixel into a power-of-two canvas so it can have mipmaps, for the meniscus. Throws where the browser will not
  // give the image to WebGL (a page opened from a file, say).
  function uploadLogo(gl, img) {
    const c = document.createElement('canvas');
    c.width = TEX_W; c.height = TEX_H;
    c.getContext('2d').drawImage(img, 0, 0, SYMBOL_W, SYMBOL_H, TEX_X, TEX_Y, SYMBOL_W, SYMBOL_H);
    gl.activeTexture(gl.TEXTURE0); // into painter()'s texture, the only one this context binds
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('the logo texture was refused');
  }

  // Draws knots and strands on a painter's canvas. Each knot is [x, y, radius, glow] and each strand is
  // [x0, y0, x1, y1, halfWidth0, halfWidth1, pulse], in that canvas's CSS pixels; a pulse of -9 means none.
  // `detail` is the size of the surface detail (ripples, the dome, how far strands melt together) as a share of
  // `screen`, the page's height: the web itself uses its zoom.
  const knots = new Float32Array(MAX_NODES * 4), strands = new Float32Array(MAX_SEGS * 4), tapers = new Float32Array(MAX_SEGS * 3);
  function draw(brush, canvas, nodes, segs, time, detail, screen) {
    const gl = brush.gl, loc = brush.loc, h = canvas.clientHeight || 1, size = (detail * screen) / h;
    nodes = nodes.slice(0, MAX_NODES); segs = segs.slice(0, MAX_SEGS);
    nodes.forEach((n, i) => knots.set([n[0] / h, n[1] / h, n[2] / h, n[3]], i * 4));
    segs.forEach((g, i) => { strands.set([g[0] / h, g[1] / h, g[2] / h, g[3] / h], i * 4); tapers.set([g[4] / h, g[5] / h, g[6]], i * 3); });
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.uRes, canvas.width, canvas.height);
    gl.uniform2f(loc.uOrigin, 0, canvas.height);
    gl.uniform4fv(loc.uNode, knots);
    gl.uniform4fv(loc.uSeg, strands);
    gl.uniform3fv(loc.uTaper, tapers);
    gl.uniform1i(loc.uNodes, nodes.length);
    gl.uniform1i(loc.uSegs, segs.length);
    gl.uniform1f(loc.uSmooth, 0.03 * size);
    gl.uniform1f(loc.uTime, time);
    gl.uniform1f(loc.uDepth, 0.022 * size);
    gl.uniform1f(loc.uLift, size);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function start(canvas, web) {
    const brush = painter(canvas);
    if (!brush) return false;
    const gl = brush.gl, loc = brush.loc;

    // Nodes and their links are read from the project links in the page, so the web and the markup cannot drift apart.
    const nodes = [...web.querySelectorAll('[data-node]')].slice(0, MAX_NODES - 1).map((el, i) => ({
      el, id: el.dataset.node, x: parseFloat(el.dataset.x), y: parseFloat(el.dataset.y), r: parseFloat(el.dataset.r),
      phase: i * 2.4, wants: 0, hover: 0, flash: 0, focus: 0, sx: 0, sy: 0, sr: 0,
    }));
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    // The hub is a blob of the goo, eating the logo. The page's own logo (.mark) rides on it, and the goo in front of
    // the logo is drawn over it on a canvas of its own (`cover`) at the screen's full sharpness, with the same shader.
    // Without that canvas the logo still rides on the hub, uneaten; without the logo's pixels there is no meniscus.
    const mark = document.querySelector('.mark'), logoImg = mark && mark.querySelector('img');
    const hubIndex = byId.hub ? nodes.indexOf(byId.hub) : -1, roots = dripRoots();
    const dripData = new Float32Array(16), dropData = new Float32Array(16), gripData = new Float32Array(GRIPS.length * 12);
    let cover = null, front = null, logoOn = false;
    if (mark && hubIndex >= 0) {
      cover = document.createElement('canvas');
      cover.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%;';
      try { front = painter(cover); } catch (err) { console.warn('scene: the goo over the logo could not be set up; the logo stays uneaten.', err); }
      if (front) {
        mark.append(cover);
        front.gl.uniform1f(front.loc.uFront, 1);
        front.gl.uniform1i(front.loc.uHub, hubIndex);
        cover.addEventListener('webglcontextlost', (e) => { e.preventDefault(); front = null; cover.remove(); });
      }
    }
    const takeLogo = () => {
      if (!front || logoOn || !logoImg.naturalWidth) return;
      try { uploadLogo(front.gl, logoImg); } catch (err) { console.warn('scene: the logo\'s shape could not be read, so the goo over it has no meniscus.', err); return; }
      logoOn = true;
      dirty = true;
    };
    const links = [];
    nodes.forEach((n) => (n.el.dataset.links || '').split(' ').filter((id) => byId[id]).forEach((id) => {
      links.push({ a: n, b: byId[id], pulse: -1, back: false, phase: links.length * 1.7 });
    }));
    const sections = [...document.querySelectorAll('[data-zoom]')].map((el) => {
      const ids = (el.dataset.focus || '').split(' ').filter(Boolean), at = (el.dataset.at || '0.5,0.5').split(',').map(Number);
      const f = centroid(nodes, ids);
      return { el, ids, cam: { fx: f.x, fy: f.y, zoom: parseFloat(el.dataset.zoom), ax: at[0], ay: at[1] } };
    });
    if (nodes.length < 2 || sections.length < 2) return false;
    gl.uniform1i(loc.uHub, hubIndex);

    nodes.forEach((n) => {
      const on = () => { n.wants = 1; }, off = () => { n.wants = 0; };
      n.el.addEventListener('pointerenter', on);
      n.el.addEventListener('focus', on);
      n.el.addEventListener('pointerleave', off);
      n.el.addEventListener('blur', off);
    });

    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const nearestNode = (x, y) => nodes.reduce((best, n) => (Math.hypot(n.sx - x, n.sy - y) < Math.hypot(best.sx - x, best.sy - y) ? n : best));
    // `hold` is set by grip.js: the point on a held button or tile that the tendril should reach for.
    // `reach` is the tendril as last drawn, so grip.js can carry the very same strand on over the edge.
    const state = root.RayScene = {
      level: 0, paused: false, hold: null, pulse: -1, reach: null, time: 0, height: 1, sharp: 1,
      // Which knot a hold on `box` should come from: the closest one that is not hidden behind the box itself.
      // It is chosen once per hold and named in `hold.from`, so the tendril does not jump between knots.
      from: (box) => {
        const gap = (n) => Math.hypot(Math.max(box.left - n.sx, 0, n.sx - box.right), Math.max(box.top - n.sy, 0, n.sy - box.bottom));
        const outside = nodes.filter((n) => gap(n) > 0);
        return nodes.indexOf((outside.length ? outside : nodes).reduce((best, n) => (gap(n) < gap(best) ? n : best)));
      },
      where: (i) => ({ x: nodes[i].sx, y: nodes[i].sy }),
      painter, draw,
    };
    let centers = [], W = 1, H = 1, sharp = Math.min(devicePixelRatio || 1, 1.1), dirty = true;
    if (logoImg && hubIndex >= 0) {
      if (logoImg.complete) takeLogo();
      else logoImg.addEventListener('load', takeLogo, { once: true });
    }

    function measure() {
      W = canvas.clientWidth; H = canvas.clientHeight;
      if (!W || !H) return; // still hidden; the observer calls back once the canvas is shown
      const w = Math.round(W * sharp), h = Math.round(H * sharp);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      centers = sections.map((s) => { const r = s.el.getBoundingClientRect(); return r.top + scrollY + r.height / 2; });
      dirty = true;
    }
    const sized = new ResizeObserver(measure);
    sized.observe(document.body);
    sized.observe(canvas);
    addEventListener('resize', measure);
    measure();

    let mouseX = 0, mouseY = 0, mouseOn = false, tipX = 0, tipY = 0, reach = 0;
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      mouseX = e.clientX; mouseY = e.clientY;
      if (!mouseOn) { tipX = mouseX; tipY = mouseY; }
      mouseOn = true;
    }, { passive: true });
    document.addEventListener('pointerleave', () => { mouseOn = false; });

    const toggle = document.querySelector('[data-motion-toggle]');
    if (toggle) toggle.addEventListener('click', () => {
      state.paused = !state.paused;
      const name = state.paused ? 'Play motion' : 'Pause motion';
      toggle.setAttribute('aria-label', name);
      toggle.dataset.state = state.paused ? 'paused' : 'playing';
      const label = toggle.querySelector('[data-label]');
      if (label) label.textContent = name;
    });

    let alive = true;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; document.documentElement.classList.remove('webgl'); });

    const nodeData = new Float32Array(MAX_NODES * 4), segData = new Float32Array(MAX_SEGS * 4), taperData = new Float32Array(MAX_SEGS * 3);
    let time = 0, camZoom = 1, level = 0, last = performance.now(), eye = scrollY + innerHeight / 2, seen = -1, slowFrames = 0, frames = 0, warmup = 45, age = 0;

    function frame(now) {
      if (!alive) return;
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      // A shader this heavy can outrun a GPU: when most of a dozen frames run slow, draw fewer pixels.
      // One stutter is not counted as slowness, and neither are the first frames while the page loads.
      if (warmup > 0) warmup--;
      else {
        if (now - last > SLOW_FRAME_MS) slowFrames++;
        if (++frames === SAMPLE_FRAMES) {
          if (slowFrames >= SLOW_SHARE && sharp > 0.55) { sharp *= 0.8; measure(); }
          frames = 0;
          slowFrames = 0;
        }
      }
      last = now;
      age += dt;
      const arriving = !reduce.matches && age < ARRIVE_SECONDS; // the entrance always finishes, even if motion is paused meanwhile
      const still = reduce.matches || (state.paused && !arriving);
      const held = still ? null : state.hold;
      const aim = scrollY + innerHeight / 2;
      eye = still ? aim : eye + (aim - eye) * Math.min(1, dt * 8);
      if (still && eye === seen && !dirty) return;
      seen = eye;
      dirty = false;
      if (!still) {
        time += dt;
        level += (state.level - level) * Math.min(1, dt * 10);
        // The tendril's tip follows the pointer, or goes to the edge of whatever is being held.
        tipX += ((held ? held.x : mouseX) - tipX) * Math.min(1, dt * 7);
        tipY += ((held ? held.y : mouseY) - tipY) * Math.min(1, dt * 7);
      }

      const b = blendAt(centers, eye), from = sections[b.i], to = sections[b.i + 1];
      const t = reduce.matches ? Math.round(b.t) : b.t;
      const narrow = W / H <= 0.9;
      const overview = b.i === 0 ? 1 - t : 0;
      let cam = mixCam(from.cam, to.cam, t);
      if (narrow) cam = narrowCam(cam, overview);
      if (arriving) {
        cam = { fx: cam.fx, fy: cam.fy, zoom: cam.zoom, ax: cam.ax + arriveOffset(age), ay: cam.ay };
        dirty = true; // so one more frame is drawn after the entrance ends, exactly in place, even if motion is paused
      }
      canvas.style.opacity = narrow ? NARROW_DIM + (1 - NARROW_DIM) * overview : 1;
      web.style.setProperty('--overview', overview.toFixed(3));
      web.classList.toggle('is-map', overview > 0.6);
      const view = { w: W, h: H }, k = (cam.zoom * H) / 2;
      const worldX = cam.fx + (tipX - cam.ax * W) / k, worldY = cam.fy + (tipY - cam.ay * H) / k;
      const live = mouseOn && !still;

      let nearest = null, nearestGap = 0.7;
      nodes.forEach((n, i) => {
        n.hover += (n.wants - n.hover) * Math.min(1, dt * 8);
        n.flash *= Math.exp(-dt * 3);
        n.focus = (from.ids.includes(n.id) ? 1 - t : 0) + (to.ids.includes(n.id) ? t : 0);
        const drift = still ? 0 : 0.03;
        let x = n.x + drift * Math.sin(time * 0.5 + n.phase), y = n.y + drift * Math.cos(time * 0.42 + n.phase * 1.3);
        if (live) {
          const dx = worldX - x, dy = worldY - y, gap = Math.hypot(dx, dy) - n.r, pull = 0.14 * Math.max(0, 1 - Math.hypot(dx, dy) / 0.9);
          x += dx * pull; y += dy * pull;
          if (gap < nearestGap) { nearestGap = gap; nearest = n; }
        }
        const s = project({ x, y }, cam, view);
        n.sx = s.x; n.sy = s.y;
        n.sr = n.r * k * (1 + 0.16 * n.hover + (n.id === 'hub' ? 0 : 0.06 * n.flash) + (n.id === 'sound' ? level * 0.7 : 0)); // the hub does not pump
        nodeData.set([n.sx / H, n.sy / H, n.sr / H, n.flash], i * 4);
        n.el.style.transform = `translate(${(n.sx - n.sr).toFixed(1)}px, ${(n.sy - n.sr).toFixed(1)}px)`;
        n.el.style.width = n.el.style.height = `${(2 * n.sr).toFixed(1)}px`;
      });

      const hub = byId.hub, blobR = hub ? hub.sr * HUB_RADIUS : 0;
      // The goo eating the logo, posed once a frame (see hubPose), and the page's own logo moved with its bob.
      const pose = hub ? hubPose(time, blobR, gripData) : null, box = pose && markBox(hub.sx, hub.sy, hub.sr, pose.centre);
      if (mark && box) {
        mark.style.width = `${box.width.toFixed(2)}px`;
        mark.style.transform = `translate(${box.left.toFixed(2)}px, ${box.top.toFixed(2)}px)`;
        mark.style.opacity = canvas.style.opacity;
      }
      // A strand to the hub is rooted inside its rim, facing the other end, so it grows out of the blob's edge.
      const at = (n, tx, ty) => (n === hub ? hubRoot({ x: hub.sx, y: hub.sy }, blobR, { x: tx, y: ty }, ROOT_INSET) : { x: n.sx, y: n.sy });

      let segs = 0;
      const addStrand = (a, b, wEnd, sway, pulse) => {
        if (segs + 2 > MAX_SEGS) return;
        const sag = Math.hypot(b.x - a.x, b.y - a.y) * SAG;
        const pieces = strand(a, b, sway, wEnd, wEnd * 0.42);
        pieces.forEach((piece, half) => {
          piece[half ? 1 : 3] += sag; // the shared midpoint hangs lower
          segData.set([piece[0] / H, piece[1] / H, piece[2] / H, piece[3] / H], segs * 4);
          taperData.set([piece[4] / H, piece[5] / H, pulse < 0 ? -9 : pulse * 2 - half], segs * 3);
          segs++;
        });
        return pieces;
      };
      links.forEach((l) => {
        if (!still) {
          if (l.pulse < 0) {
            const heatA = l.a.focus + 1.5 * l.a.hover, heatB = l.b.focus + 1.5 * l.b.hover;
            if (Math.random() < (0.1 + 0.9 * Math.max(heatA, heatB)) * dt) {
              l.pulse = 0;
              l.back = heatA === heatB ? Math.random() < 0.5 : heatA > heatB; // pulses run toward the node in focus
            }
          } else if ((l.pulse += dt * 1.2) > 1) {
            (l.back ? l.a : l.b).flash = 1;
            l.pulse = -1;
          }
        }
        const along = l.pulse < 0 ? -1 : l.back ? 1 - l.pulse : l.pulse;
        addStrand(at(l.a, l.b.sx, l.b.sy), at(l.b, l.a.sx, l.a.sy), Math.min(l.a.sr, l.b.sr) * 0.11, still ? 0.05 : 0.05 + 0.05 * Math.sin(time * 0.8 + l.phase), along);
      });

      // A tendril reaches from the nearest node to the cursor. When something is held it comes from the node nearest
      // that thing, however far, and ends on its edge, where grip.js takes over above the page.
      const source = held ? nodes[held.from] || nearestNode(held.x, held.y) : nearest;
      reach += ((held || (live && nearest) ? 1 : 0) - reach) * Math.min(1, dt * 6);
      let count = nodes.length;
      state.reach = null;
      if (reach > 0.02 && source) {
        nodeData.set([tipX / H, tipY / H, (0.015 * k * reach) / H, 0], count * 4);
        count++;
        // `pulse` is set by grip.js: one red pulse runs down the tendril as it takes hold.
        const pieces = addStrand(at(source, tipX, tipY), { x: tipX, y: tipY }, source.sr * 0.085 * reach, 0.12 * Math.sin(time * 1.3), held ? state.pulse : -1);
        if (pieces) state.reach = { pieces, tip: { x: tipX, y: tipY }, knot: 0.015 * k * reach };
      }
      state.time = time; state.height = H; state.sharp = sharp;
      camZoom = cam.zoom;
      // Each drip's life is worked out here, once a frame, so the shader draws it with no trig per pixel.
      if (hub) DRIPS.forEach(([period, offset], i) => {
        const [x, y] = roots[i], s = dripPose(time, period, offset);
        dripData.set([x, y, s.len, s.neck], i * 4);
        dropData.set([x, y + s.dropY, s.dropR, s.join], i * 4);
      });

      // The web on the page's canvas, then the goo in front of the logo on the canvas over it, with the same uniforms
      // but placed by its own size, so its pixels land exactly on the page's.
      paint(brush, canvas.width, canvas.height, [canvas.width, canvas.height], [0, canvas.height], pose, count, segs, 0);
      if (front && box && box.left < W && box.top < H && box.left + box.width > 0 && box.top + box.height > 0) {
        const v = coverView(box, H, Math.min(devicePixelRatio || 1, COVER_RATIO));
        if (cover.width !== v.width || cover.height !== v.height) { cover.width = v.width; cover.height = v.height; }
        // The meniscus reads the logo blurred by the same share of its width at every size: the bias undoes the mipmap
        // level that the logo's size on this canvas picks.
        paint(front, v.width, v.height, [(v.res * W) / H, v.res], v.origin, pose, count, segs, MENISCUS_LEVEL - Math.log2(SYMBOL_W / v.width));
      }
    }
    function paint(b, width, height, res, origin, pose, count, segs, bias) {
      const g = b.gl, u = b.loc, hub = byId.hub;
      g.viewport(0, 0, width, height);
      g.clear(g.COLOR_BUFFER_BIT);
      g.uniform2f(u.uRes, res[0], res[1]);
      g.uniform2f(u.uOrigin, origin[0], origin[1]);
      g.uniform4fv(u.uNode, nodeData);
      g.uniform4fv(u.uSeg, segData);
      g.uniform3fv(u.uTaper, taperData);
      g.uniform1i(u.uNodes, count);
      g.uniform1i(u.uSegs, segs);
      g.uniform1f(u.uSmooth, 0.03 * camZoom);
      g.uniform1f(u.uTime, time);
      g.uniform1f(u.uDepth, 0.022 * camZoom);
      g.uniform1f(u.uLift, camZoom);
      if (pose) {
        const blobR = hub.sr * HUB_RADIUS;
        g.uniform3f(u.uBlob, hub.sx / H, hub.sy / H, blobR / H);
        g.uniform4fv(u.uDrip, dripData);
        g.uniform4fv(u.uDrop, dropData);
        g.uniform4f(u.uMark, 0, pose.centre, logoOn ? 1 : 0, bias);
        g.uniform4f(u.uWater, pose.water[0], pose.water[1], pose.water[2], pose.tip);
        g.uniform4fv(u.uGrip, pose.grips);
        g.uniform1i(u.uGrips, pose.count);
      }
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    }
    requestAnimationFrame(frame);
    return true;
  }

  const canvas = document.querySelector('.scene'), web = document.querySelector('.web');
  if (!canvas || !web) return;
  try {
    if (start(canvas, web)) document.documentElement.classList.add('webgl');
  } catch (err) {
    // The page reads the same without the scene: the project links stay as a plain list.
    console.warn('scene: WebGL unavailable, showing the plain project list instead.', err);
  }
})(typeof window === 'undefined' ? globalThis : window);

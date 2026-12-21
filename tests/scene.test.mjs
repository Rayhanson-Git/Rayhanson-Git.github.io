// Run with: node --test tests/scene.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const {
  blendAt, centroid, project, mixCam, narrowCam, arriveOffset, strand, HUB_RADIUS, HUB_CORE, HUB_LOBES, HUB_FLOW,
  HUB_FLOW_FINE, CRAWL, CRAWL_FINE, CALM, CALM_FROM, HUB_SAG, HUB_SPREAD, ROOT_INSET, hubRoot, hubShape, DRIP_XS, dripRoots, DRIPS, PINCH, DRIP_REACH, dripPose, LOGO_TALL, LOGO_HALF, LOGO_Y,
  INK_TOP, INK_BOTTOM, INK_EDGE, INK_EDGE_Y, markWidth, markBox, coverView, BOB, WAVES, MENISCUS, GRIPS, PERI, hubPose,
} = createRequire(import.meta.url)('../scene.js');

// The web's knots as the page declares them, so these tests follow index.html instead of copies of its numbers.
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const knots = [...page.matchAll(/<a [^>]*data-node="[^"]*"[^>]*>/g)].map(([tag]) => {
  const attr = (name) => (tag.match(new RegExp(`data-${name}="([^"]*)"`)) || [])[1];
  return { id: attr('node'), x: +attr('x'), y: +attr('y'), r: +attr('r'), links: (attr('links') || '').split(' ').filter(Boolean) };
});
const knot = (id) => knots.find((k) => k.id === id);
// The largest a swirl of the shader's flow can be: each of its two components is at most 30/16 (value noise's
// quintic-fade slope), so its length is at most 1.875 x sqrt 2.
const FLOW_MAX = 1.875 * Math.SQRT2;
// The logo's ink outline: the corners of its convex hull, measured from the PNG's alpha, in the logo's half-widths
// from its centre, +y down.
const INK_HULL = [[-0.023, 0.413], [-0.855, 0.178], [-0.767, 0.09], [-0.656, -0.001], [-0.526, -0.098], [-0.405, -0.181],
  [-0.283, -0.256], [-0.104, -0.349], [0.026, -0.399], [0.164, -0.427], [0.305, -0.413], [0.874, -0.267], [0.805, -0.137],
  [0.714, 0.007], [0.628, 0.117], [0.482, 0.28], [0.369, 0.355], [0.236, 0.407], [0.068, 0.427]];
// The waterline under x, as the shader works it out from a pose's water (main: surf), in half-widths, +y down.
const surface = (x, [base, still, heave]) => base + still * Math.sin(x * WAVES[0] + 1) + heave * Math.sin(x * WAVES[1] + 2);
// A tendril's two curves from its twelve numbers: the arm (a, bend, grip) and the hook (grip, bend, end).
const curves = (g) => [[g[0], g[1], g[2], g[3], g[4], g[5]], [g[4], g[5], g[6], g[7], g[8], g[9]]];
const along = ([ax, ay, bx, by, cx, cy], t) => [(1 - t) ** 2 * ax + 2 * (1 - t) * t * bx + t * t * cx, (1 - t) ** 2 * ay + 2 * (1 - t) * t * by + t * t * cy];
// Sample times over a minute: several squeezes and heaves, and the moments where each peaks.
const TIMES = Array.from({ length: 1201 }, (_, i) => i * 0.05);

test('the view holds still while its own section is centred', () => {
  const centers = [500, 1500, 2500];

  assert.deepEqual(blendAt(centers, 0), { i: 0, t: 0 });
  assert.deepEqual(blendAt(centers, 700), { i: 0, t: 0 });
  assert.deepEqual(blendAt(centers, 1400), { i: 0, t: 1 });
  assert.deepEqual(blendAt(centers, 1600), { i: 1, t: 0 });
});

test('the camera is halfway when the viewport is halfway between two sections', () => {
  assert.deepEqual(blendAt([500, 1500, 2500], 1000), { i: 0, t: 0.5 });
});

test('scrolling past the last section keeps the last view', () => {
  assert.deepEqual(blendAt([500, 1500, 2500], 9000), { i: 1, t: 1 });
});

test('a page with one section never reads past its end', () => {
  assert.deepEqual(blendAt([500], 9000), { i: 0, t: 0 });
});

test('a section focuses on the middle of the nodes it names', () => {
  const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 2, y: 4 }, { id: 'c', x: 9, y: 9 }];

  assert.deepEqual(centroid(nodes, ['a', 'b']), { x: 1, y: 2 });
});

test('a section that names no node, or an unknown one, looks at the origin', () => {
  const nodes = [{ id: 'a', x: 3, y: 3 }];

  assert.deepEqual(centroid(nodes, []), { x: 0, y: 0 });
  assert.deepEqual(centroid(nodes, ['missing']), { x: 0, y: 0 });
});

test('the focus point lands on the camera anchor, and zoom scales distance from it', () => {
  // Arrange: an 800 x 600 view, focus (1, 1) pinned three quarters across and halfway down, zoom 2
  const cam = { fx: 1, fy: 1, zoom: 2, ax: 0.75, ay: 0.5 }, view = { w: 800, h: 600 };

  // Act and assert: one world unit is zoom x half the height = 600px
  assert.deepEqual(project({ x: 1, y: 1 }, cam, view), { x: 600, y: 300 });
  assert.deepEqual(project({ x: 1.5, y: 0.5 }, cam, view), { x: 900, y: 0 });
});

test('the camera blends every setting between two sections', () => {
  const a = { fx: 0, fy: 0, zoom: 1, ax: 0.5, ay: 0.5 }, b = { fx: 2, fy: -2, zoom: 3, ax: 0.7, ay: 0.3 };

  assert.deepEqual(mixCam(a, b, 0), a);
  assert.deepEqual(mixCam(a, b, 0.5), { fx: 1, fy: -1, zoom: 2, ax: 0.6, ay: 0.4 });
});

test('a strand is two pieces that share a midpoint and its thin width', () => {
  // Act: a horizontal strand, 10 long, swayed by a fifth of its length
  const [first, second] = strand({ x: 0, y: 0 }, { x: 10, y: 0 }, 0.2, 4, 1);

  // Assert: the midpoint is pushed sideways, both pieces meet there, thick at the ends and thin in the middle
  assert.deepEqual(first, [0, 0, 5, 2, 4, 1]);
  assert.deepEqual(second, [5, 2, 10, 0, 1, 4]);
});

test('on an upright phone the web starts small above the headline, then grows and settles mid-screen', () => {
  // Arrange: a section camera focused on (1, -1) at zoom 2
  const cam = { fx: 1, fy: -1, zoom: 2, ax: 0.74, ay: 0.5 };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

  // Act: the first screen (overview 1) and any later section (overview 0)
  const first = narrowCam(cam, 1), later = narrowCam(cam, 0);

  // Assert: the focus is kept; only the zoom and the anchor change, and the web is never dropped from the screen
  assert.deepEqual([first.fx, first.fy, later.fx, later.fy], [1, -1, 1, -1]);
  near(first.zoom, 0.76); near(first.ax, 0.42); near(first.ay, 0.21);
  near(later.zoom, 1); near(later.ax, 0.5); near(later.ay, 0.5);
});

test('the web enters from beyond the right edge, passes its place a little and settles on it', () => {
  // Act: sample the entrance from before it starts to after it ends
  const ages = Array.from({ length: 27 }, (_, i) => i * 0.05), offsets = ages.map(arriveOffset);

  // Assert: it starts more than a full screen to the right, and ends exactly in place and stays there
  assert.ok(offsets[0] > 1, `starts at ${offsets[0]}`);
  assert.ok(Math.abs(arriveOffset(1.3)) < 1e-9 && Math.abs(arriveOffset(5)) < 1e-9);
  // It overshoots: at some moment it is left of its place, but by no more than an eighth of a screen
  const furthestLeft = Math.min(...offsets);
  assert.ok(furthestLeft < -0.05 && furthestLeft > -0.125, `overshoot ${furthestLeft}`);
  // And a negative age (before the first frame) is treated as the start, not as somewhere further away
  assert.equal(arriveOffset(-1), arriveOffset(0));
});

test('the hub is clearly larger than any knot ball, even a hovered knot at the crest of its lobes', () => {
  const hub = knot('hub'), others = knots.filter((k) => k.id !== 'hub');
  assert.ok(hub && others.length > 5, 'the page declares the hub and its knots');

  // A knot ball is 0.43 of its radius, its lobes swell it by up to 0.22 and hovering by 0.16
  const blob = HUB_RADIUS * hub.r;
  others.forEach((k) => assert.ok(blob > 0.43 * k.r * 1.22 * 1.16, `${k.id} outgrows the hub`));
});

test('a strand to the hub is rooted inside its rim, on the line to the node it joins', () => {
  const centre = { x: 100, y: 50 }, root = hubRoot(centre, 40, { x: 100, y: 250 }, ROOT_INSET);

  assert.deepEqual(root, { x: 100, y: 50 + 40 * ROOT_INSET });
  const slanted = hubRoot(centre, 40, { x: 400, y: 450 }, ROOT_INSET);
  assert.ok(Math.abs(Math.hypot(slanted.x - 100, slanted.y - 50) - 40 * ROOT_INSET) < 1e-9);
  assert.ok(Math.abs((slanted.y - 50) / (slanted.x - 100) - 4 / 3) < 1e-9, 'it faces the other node');
  // A node sitting on the centre leaves the root there instead of failing
  assert.deepEqual(hubRoot(centre, 40, centre, ROOT_INSET), centre);
});

test('a strand root stays inside the hub however far its surface flows', () => {
  // The flow moves the goo by at most this much; the sag pushes the upper half out by under 0.03 more
  const drift = FLOW_MAX * (HUB_FLOW + HUB_FLOW_FINE) + 0.03;

  // The round core under the lobes still covers the root
  assert.ok(ROOT_INSET + drift < HUB_CORE, `a root at ${ROOT_INSET} can drift to ${(ROOT_INSET + drift).toFixed(3)}`);
});

test('every drip hangs in a gap between the strands leaving the underside of the hub', () => {
  const hub = knot('hub');
  const linked = knots.filter((k) => hub.links.includes(k.id) || k.links.includes('hub'));
  // Where each strand crosses the rim, in blob radii across the hub; only those leaving its lower half (+y is down)
  const crossings = linked.map((k) => [k.x - hub.x, k.y - hub.y]).filter(([, dy]) => dy > 0).map(([dx, dy]) => dx / Math.hypot(dx, dy));
  assert.ok(crossings.length >= 2, 'strands leave the underside');

  DRIP_XS.forEach((x) => crossings.forEach((c) => assert.ok(Math.abs(x - c) >= 0.2, `the drip at ${x} sits in the strand at ${c.toFixed(2)}`)));
});

test('no drip or drop reaches past the distance where the shader stops drawing them', () => {
  // The lowest root is on the round core's belly; the sag shifts the drips down by up to 0.16 x 1.4 more
  const lowest = Math.max(...dripRoots().map(([, y]) => y)), drift = 0.16 * 1.4 + FLOW_MAX * (HUB_FLOW + HUB_FLOW_FINE);

  DRIPS.forEach(([period, offset]) => {
    for (let t = 0; t < period; t += period / 400) {
      const s = dripPose(t, period, offset);
      const reach = lowest + Math.max(s.len, s.dropR > 0 ? s.dropY + s.dropR : 0) + drift;
      assert.ok(reach < DRIP_REACH, `reaches ${reach.toFixed(2)} at ${t.toFixed(2)}s`);
    }
  });
});

test('the hub drips hang from just inside the underside above each column', () => {
  const roots = dripRoots();

  assert.deepEqual(roots.map(([x]) => x), DRIP_XS);
  roots.forEach(([x, y]) => {
    // inside the goo by about the inset, with nothing but ground below the outline it hangs from
    assert.ok(y > 0.5 && hubShape(x, y) < -0.04 && hubShape(x, y) > -0.08, `root ${x}, ${y} is not just inside the belly`);
    for (let below = y + 0.08; below < 2; below += 0.01) assert.ok(hubShape(x, below) > 0, `goo hangs below the drip at ${x}`);
  });
  // Drips far enough apart that their drops never merge
  const xs = [...DRIP_XS].sort((a, b) => a - b);
  xs.slice(1).forEach((x, k) => assert.ok(x - xs[k] >= 0.2, `drips at ${xs[k]} and ${x} are too close`));
});

test('at t = 0 every drip hangs, none in mid-air, at clearly different lengths', () => {
  const poses = DRIPS.map(([period, offset]) => dripPose(0, period, offset));

  // Each drop still sits on its thread's tip
  assert.ok(poses.every((s) => s.join > 0 && s.dropY === s.len));
  const lens = poses.map((s) => s.len).sort((a, b) => a - b);
  const closest = Math.min(...lens.slice(1).map((v, i) => v - lens[i]));
  assert.ok(closest >= 0.08, `two drips are only ${closest.toFixed(3)} apart`);
  // The shortest still hangs clear of the fillet that joins it (0.015 / 0.062 blob radii), so all four show
  assert.ok(lens[0] > 0.015 / 0.062, `the shortest drip, ${lens[0].toFixed(3)}, is lost in its fillet`);
});

test('a drip necks before it lets go, and its drop falls and is gone within a second', () => {
  const [period] = DRIPS[0], pinch = PINCH * period, at = (s) => dripPose(pinch + s, period, 0);

  assert.ok(dripPose((PINCH - 0.01) * period, period, 0).neck < dripPose(0.3 * period, period, 0).neck);
  assert.ok(at(0.001).join === 0 && at(0.001).dropY > at(0.001).len, 'the drop has let go of its thread');
  for (let s = 0.1; s < 1; s += 0.1) assert.ok(at(s).dropY > at(s - 0.1).dropY, `the drop stops falling at ${s}`);
  assert.equal(at(1).dropR, 0);
  assert.ok(at(0.5).len < at(0.001).len, 'the thread springs back');
});

test('a drip never jumps: not across the pinch, and not where the cycle starts again', () => {
  const [period, offset] = DRIPS[1], e = 1e-6, near = (a, b, key) => assert.ok(Math.abs(a[key] - b[key]) < 0.01, `${key} jumps`);
  const pinch = (PINCH - offset + 1) % 1 * period, wrap = (1 - offset) * period;
  const before = dripPose(pinch - e, period, offset), after = dripPose(pinch + e, period, offset);
  ['len', 'neck', 'dropY', 'dropR', 'join'].forEach((key) => near(before, after, key));

  // Where the cycle starts again the old drop is long gone and the new one has not formed, so only the thread is compared
  const end = dripPose(wrap - e, period, offset), start = dripPose(wrap + e, period, offset);
  ['len', 'neck'].forEach((key) => near(end, start, key));
  assert.ok(end.dropR === 0 && start.dropR < 1e-6);
});

test('the logo is drawn large enough to read on the hero, and the blob stays a pool under it, not a mass around it', () => {
  // About 2 knot radii wide, so about 150 px on a 1280 x 800 hero
  const width = markWidth(1);
  assert.ok(width >= 1.9 && width <= 2.3, `the logo is ${width.toFixed(3)} of the knot's radius wide`);
  assert.equal(markWidth(100), 100 * width);
  // The core is narrower than the logo, and no lobe reaches past the logo's ink at either side
  assert.ok(HUB_CORE < LOGO_HALF);
  HUB_LOBES.forEach(([, , bx, , , rb]) => assert.ok(Math.abs(bx) + rb <= INK_EDGE * LOGO_HALF, `a lobe reaches ${Math.abs(bx) + rb}`));
});

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

test('the logo\'s middle sits in the goo however its edge crawls and flows, even when every motion peaks at once', () => {
  // The body's crawl is two noises, one per axis, each up to half of CRAWL + CRAWL_FINE viewport heights per unit of
  // zoom; a blob radius is HUB_RADIUS x the knot's radius x zoom / 2 of them. Over the logo it is calmed to CALM. The
  // surface flows by up to FLOW_MAX of the flow. Both move the point the hub's shape is read at before its weight
  // (sag and spread) bends it, so every push of the summed size, in every direction, is taken through that bend at
  // either end of its lean: the worst case, not a typical one.
  const axis = (CRAWL + CRAWL_FINE) / 2 / ((HUB_RADIUS * knot('hub').r) / 2);
  const drift = CALM * axis * Math.SQRT2 + FLOW_MAX * (HUB_FLOW + HUB_FLOW_FINE);
  const weigh = ([x, y], lean) => [x * (1 - HUB_SPREAD * smooth(-0.4, 1.1, y)), y - HUB_SAG * smooth(-0.5, 1.3, y) * lean];
  // The logo's centre, with the logo pulled to either end of its bob. The blob is narrower than the logo, so only its
  // middle is held; the goo drawn over the logo's lower part covers the rest
  const points = [[0, 0]];
  [-BOB, BOB].forEach((bob) => points.forEach(([x, y]) => {
    const at = [x * LOGO_HALF, LOGO_Y + (y + bob) * LOGO_HALF];
    // The crawl is weighed where it is applied, at the ink itself, and the ink is all where it is fully calmed
    assert.ok(Math.hypot(...at) <= CALM_FROM, `the logo at ${x}, ${y} is outside the calm`);
    for (let a = 0; a < 32; a++) [0.6, 1, 1.4].forEach((lean) => {
      const d = hubShape(...weigh([at[0] + drift * Math.cos(a * Math.PI / 16), at[1] + drift * Math.sin(a * Math.PI / 16)], lean));
      assert.ok(d < 0, `the logo at ${x}, ${y} can come out of the goo (${d.toFixed(3)})`);
    });
  }));
});

test('the canvas over the logo fades out only where there is no ink, so no part of the logo shows through the goo', () => {
  // The symbol's ink spans columns 50 to 679 and rows 50 to 359 of its 724 x 410
  assert.ok(Math.max(Math.abs((2 * 50 - 724) / 724), (2 * 680 - 724) / 724) < INK_EDGE);
  assert.ok(INK_BOTTOM < INK_EDGE_Y && INK_EDGE_Y < LOGO_TALL && INK_EDGE < 1);
  INK_HULL.forEach(([x, y]) => assert.ok(Math.abs(x) < INK_EDGE && y < INK_EDGE_Y));
});

test('the goo covers 10 to 20% of the logo\'s height, all the way across and however the logo bobs', () => {
  const tall = INK_BOTTOM - INK_TOP;
  TIMES.forEach((t) => {
    const pose = hubPose(t, 100);
    for (let x = -0.86; x <= 0.88; x += 0.01) {
      // Against the logo's solid parts; between them the meniscus only lowers the surface, and never off the logo
      const share = (INK_BOTTOM - surface(x, pose.water)) / tall;
      assert.ok(share >= 0.1 && share <= 0.2, `at ${t.toFixed(2)}s the goo covers ${(share * 100).toFixed(1)}% at ${x.toFixed(2)}`);
      assert.ok(surface(x, pose.water) + MENISCUS < INK_BOTTOM);
    }
  });
});

test('at t = 0 the grip is half closed: the logo at rest, the surface at its mean, the tendrils on their rest paths', () => {
  const pose = hubPose(0, 100);

  assert.equal(pose.centre, LOGO_Y / LOGO_HALF);
  assert.equal(pose.water[2], 0, 'the surface is not heaving');
  GRIPS.forEach((g, k) => g.slice(0, 10).forEach((v, i) => assert.ok(Math.abs(pose.grips[k * 12 + i] - v) < 1e-6)));
  // and they do move later
  assert.notEqual(hubPose(1.6, 100).centre, pose.centre);
});

// Hub sizes from a small phone to the closest zoom, in CSS px of blob radius, with the sections' resting sizes at H 900
const SIZES = [...Array.from({ length: 24 }, (_, i) => 15 + i * 5), 13, 25, 43, 69];

test('every tendril stays on the logo\'s box, rises out of the goo and crosses the logo\'s face', () => {
  SIZES.forEach((size) => TIMES.filter((_, i) => i % 4 === 0).forEach((t) => {
    const pose = hubPose(t, size);
    for (let k = 0; k < pose.count; k++) {
      const g = pose.grips.slice(k * 12, k * 12 + 12), [arm, hook] = curves(g), grown = k < 3 || hubPose(t, 1000).grips[k * 12 + 5] === g[5];
      // Each curve truly bends: the shader's closed form divides by how far its bend is off the straight line, so on a
      // mediump GPU a nearly straight curve loses its shape
      [arm, hook].forEach(([ax, ay, bx, by, cx, cy]) => {
        const bend = Math.hypot(ax - 2 * bx + cx, ay - 2 * by + cy);
        assert.ok(bend > 0.03 && bend / Math.hypot(cx - ax, cy - ay) > 0.1, `tendril ${k} on a ${size}px hub is straight`);
      });
      // Inside the logo's box, the canvas they are drawn on, and clear of its top and sides by the tendril's width at
      // its fullest swallow, so none is cut by its edge; below the box a tendril (a root, or a strand still rising) is
      // under the surface, so the cut there is unseen
      for (let s = 0; s <= 1; s += 0.05) [arm, hook].forEach((c, i) => {
        const [x, y] = along(c, s), w = i ? Math.max(g[11] * (1 - 0.5 * s), pose.tip) : (g[10] + (g[11] - g[10]) * s) * (1 + PERI);
        const inBox = y - w > surface(x, pose.water) || (Math.abs(x) + w <= 1 && Math.abs(y) <= LOGO_TALL && y - w >= -LOGO_TALL);
        assert.ok(inBox, `tendril ${k} on a ${size}px hub leaves the box at ${x}, ${y}`);
      });
      // Its root is under the surface, and once grown its grip is well above it, on the logo
      assert.ok(g[1] > surface(g[0], pose.water) + g[10], `tendril ${k} is not rooted in the goo`);
      if (grown) assert.ok(g[5] < surface(g[4], pose.water) - 0.05 && Math.abs(g[4]) < 0.9, `tendril ${k} does not reach over the logo`);
    }
  }));
});

test('a small hub gets three thicker tendrils, never thinner than the pixel floors; the hero and larger get all seven', () => {
  const small = hubPose(0, 15), hero = hubPose(0, 43), large = hubPose(0, 100);
  assert.equal(small.count, 3);
  assert.equal(hero.count, GRIPS.length);
  assert.equal(large.count, GRIPS.length);
  // A small hub's tendrils are thicker in its own terms, and on screen their half-widths are never under 1.5 px at the
  // root, 0.8 px at the grip or 0.75 px at the hook's end (the shader tapers the hook to half the grip, floored at tip)
  assert.ok(small.grips[10] > large.grips[10] && small.grips[11] > large.grips[11]);
  [[small, 15], [hero, 43], [large, 100]].forEach(([pose, size]) => {
    const css = (w) => w * LOGO_HALF * size;
    for (let k = 0; k < pose.count; k++) {
      const g = pose.grips.slice(k * 12, k * 12 + 12);
      assert.ok(css(g[10]) >= 1.5 - 1e-6 && css(g[11]) >= 0.8 - 1e-6, `tendril ${k} on a ${size}px hub is too thin`);
      assert.ok(css(Math.max(0.5 * g[11], pose.tip)) >= 0.75 - 1e-6, `tendril ${k}'s hook end on a ${size}px hub is too thin`);
    }
  });
  // The strands from the fourth on rise into place as the hub grows, instead of popping in
  const rising = hubPose(0, 25).grips, grown = hubPose(0, 100).grips;
  for (let k = 3; k < GRIPS.length; k++) {
    const o = k * 12;
    assert.ok(rising[o + 9] > grown[o + 9] + 0.2 && rising[o + 8] === grown[o + 8], `strand ${k} pops in`);
  }
});

test('the strands from the fourth on first show wholly under the surface, so they rise out of the goo instead of popping in', () => {
  let size = 15;
  while (hubPose(0, size).count < GRIPS.length) size += 0.25;
  const lowest = Math.max(...TIMES.flatMap((t) => Array.from({ length: 41 }, (_, i) => surface(i / 20 - 1, hubPose(t, size).water)))); // +y is down
  TIMES.filter((_, i) => i % 20 === 0).forEach((t) => {
    for (let k = 3; k < GRIPS.length; k++) {
      const g = hubPose(t, size).grips.slice(k * 12, k * 12 + 12);
      curves(g).forEach((c) => {
        for (let s = 0; s <= 1; s += 0.05) assert.ok(along(c, s)[1] - g[10] > lowest, `strand ${k} shows above the surface on a ${size}px hub`);
      });
    }
  });
});

test('a frame poses the goo into the buffer it is given, the same as a fresh pose', () => {
  const buffer = new Float32Array(GRIPS.length * 12), pose = hubPose(2.3, 49, buffer);

  assert.equal(pose.grips, buffer);
  assert.deepEqual([...buffer], [...hubPose(2.3, 49).grips]);
});

test('the logo is placed on the hub at its size, and moves with its bob', () => {
  // A hub knot of radius 80 CSS px at (400, 300): the logo is centred across it and `centre` half-widths below it
  const width = markWidth(80), rest = markBox(400, 300, 80, LOGO_Y / LOGO_HALF), pulled = markBox(400, 300, 80, LOGO_Y / LOGO_HALF + BOB);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

  near(rest.width, width);
  near(rest.height, width * LOGO_TALL);
  near(rest.left + rest.width / 2, 400);
  near(rest.top + rest.height / 2, 300 + LOGO_Y * HUB_RADIUS * 80);
  near(pulled.top - rest.top, BOB * (width / 2));
  near(pulled.left, rest.left);
});

test('the canvas over the logo puts its pixels on the page exactly where the logo is', () => {
  const box = { left: 312.4, top: 187.25, width: 70.5, height: 70.5 * LOGO_TALL }, viewH = 900;
  [1, 1.5, 2, 3].forEach((ratio) => {
    const v = coverView(box, viewH, ratio);
    // The shader's page point for a pixel: p = (x + origin.x, origin.y - y) / res, in viewport heights (+y down)
    const page = (x, y) => [((x + v.origin[0]) / v.res) * viewH, ((v.origin[1] - y) / v.res) * viewH];
    const [left, top] = page(0, v.height), [right, bottom] = page(v.width, 0);
    // Its corners land on the logo's to within the half pixel its size is rounded by
    const slack = 0.5 / ratio + 1e-9;
    assert.ok(Math.abs(left - box.left) < 1e-9 && Math.abs(top - box.top) < 1e-9, `top left at ${ratio}x`);
    assert.ok(Math.abs(right - (box.left + box.width)) <= slack && Math.abs(bottom - (box.top + box.height)) <= slack, `bottom right at ${ratio}x`);
    assert.ok(v.width >= 1 && v.height >= 1);
  });
});

// Run with: node --test tests/pages.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const home = read('index.html');
const slugs = readdirSync(new URL('../projects/', import.meta.url)).filter((s) => existsSync(new URL(`../projects/${s}/index.html`, import.meta.url)));
const page = (slug) => read(`projects/${slug}/index.html`);

test('following Next from any case page visits every case page once and comes back', () => {
  const next = Object.fromEntries(slugs.map((s) => {
    const m = page(s).match(/class="btn btn--sm btn--next" href="\.\.\/([a-z0-9-]+)\/"/);
    assert.ok(m, `${s} has no Next link`);
    assert.equal(page(s).split('btn--next"').length - 1, 1, `${s} has more than one Next link`);
    return [s, m[1]];
  }));
  const seen = [];
  for (let s = slugs[0]; !seen.includes(s); s = next[s]) seen.push(s);
  assert.equal(seen.length, slugs.length, `the loop skips: ${slugs.filter((s) => !seen.includes(s)).join(', ')}`);
  assert.equal(next[seen.at(-1)], seen[0]);
});

test('each case page goes back to its own card on the homepage', () => {
  for (const s of slugs) {
    const m = page(s).match(/<header class="container top">.*?class="btn btn--quiet btn--sm btn--back" href="\.\.\/\.\.\/#([a-z0-9-]+)"/);
    assert.ok(m, `${s} has no back button in its header`);
    assert.equal(m[1], s);
    assert.ok(home.includes(`id="${s}"`), `the homepage has no id="${s}"`);
  }
});

test('the homepage web fits the slots scene.js gives it, with room for the cursor tendril', () => {
  const scene = read('scene.js');
  const [, maxNodes, maxSegs] = scene.match(/MAX_NODES = (\d+), MAX_SEGS = (\d+)/).map(Number);
  const nodes = [...home.matchAll(/<[^>]*\bdata-node="([^"]+)"[^>]*>/g)].map((m) => ({ id: m[1], links: (m[0].match(/data-links="([^"]*)"/)?.[1] || '').split(' ').filter(Boolean) }));
  const ids = new Set(nodes.map((n) => n.id));
  const links = nodes.flatMap((n) => n.links.filter((id) => ids.has(id)));
  assert.ok(nodes.length <= maxNodes - 1, `${nodes.length} nodes, room for ${maxNodes - 1}: raise MAX_NODES in scene.js`);
  assert.ok(links.length * 2 + 2 <= maxSegs, `${links.length} links need ${links.length * 2 + 2} pieces, room for ${maxSegs}: raise MAX_SEGS in scene.js`);
});

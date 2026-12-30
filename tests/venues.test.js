import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAcceptedList, parseTmlrList, parseMechInterpWorkshop } from '../src/venues.js';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name) => readFileSync(join(here, 'fixtures', name), 'utf8');

test('point 1: no source file sends a browser User-Agent (never pretend to be a browser)', () => {
  const srcDir = join(here, '..', 'src');
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.js')) files.push(p);
    }
  };
  walk(srcDir);
  const offenders = files.filter((f) => /Mozilla/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, [], `these files carry a browser User-Agent: ${offenders.join(', ')}`);
});

test('parseAcceptedList reads COLM (colm.cc) papers: title, OpenReview id, authors', () => {
  const works = parseAcceptedList(fx('venue-colm-accepted.html'), { year: 2026, venueLabel: 'COLM 2026' });
  assert.ok(works.length >= 3, `${works.length} works`);
  const first = works[0];
  assert.equal(first.title, 'Message Passing Enables Efficient Reasoning');
  assert.equal(first.openreview_id, 'X5TrciQRnV');
  assert.ok(first.authors.length >= 2);
  assert.equal(first.published, '2026-01-01');
});

test('parseAcceptedList reads colmweb.org 2025 (<br/> before <em>)', () => {
  const works = parseAcceptedList(fx('venue-colmweb-accepted.html'), { year: 2025, venueLabel: 'COLM 2025' });
  assert.ok(works.length >= 3);
  assert.equal(works[0].openreview_id, 'qQb1JLrwol');
  assert.ok(/Hidden in plain sight/.test(works[0].title));
});

test('parseTmlrList reads title, OpenReview id and the month/year, keeping from a year on', () => {
  const all = parseTmlrList(fx('venue-tmlr.html'), { fromYear: 2000 });
  assert.ok(all.length >= 3, `${all.length} works`);
  assert.ok(all.every((w) => w.title && w.title.length > 4));
  assert.ok(all.some((w) => w.openreview_id));
  assert.ok(all.some((w) => /^\d{4}-\d{2}-01$/.test(w.published || '')));
  // The fromYear cutoff drops older papers.
  const recent = parseTmlrList(fx('venue-tmlr.html'), { fromYear: 2100 });
  assert.equal(recent.length, 0);
});

test('parseMechInterpWorkshop reads title, authors and the inline abstract, all on topic', () => {
  const works = parseMechInterpWorkshop(fx('venue-mechinterp-workshop.html'), { venueLabel: 'NeurIPS 2025 MI Workshop' });
  assert.ok(works.length >= 2, `${works.length} works`);
  assert.equal(works[0].openreview_id, 'QrImAlagCG');
  assert.ok(/Same Task, Different Circuits/.test(works[0].title));
  assert.ok(works[0].abstract && works[0].abstract.length > 40, 'abstract is read from the page');
  assert.ok(works.every((w) => w.from_interp_workshop === true));
});

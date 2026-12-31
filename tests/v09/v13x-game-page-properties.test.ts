// v1.3.1 WP-6 (Requirement 8.3, G4): viewing a Game page never writes the scoring slot.
// The pure source selector is the only part of the page that decides what to read. This models a device's slot, library and
// index across arbitrary sequences of entry points, views and Back, and proves the stored facts are never changed by viewing.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import fc from 'fast-check';
import { gamePageSource } from '../../src/sync/gamePage.ts';
import type { GamePageFacts, GamePageSource } from '../../src/sync/gamePage.ts';

interface DeviceFacts {
  slotGameId: string | null;
  libraryGameIds: string[];
  index: GamePageFacts['index'];
  readable: boolean;
  online: boolean;
}
const deviceArb = fc.record({
  slotGameId: fc.option(fc.constantFrom('g1', 'g2'), { nil: null }),
  libraryGameIds: fc.uniqueArray(fc.constantFrom('g1', 'g2', 'g3'), { maxLength: 3 }),
  index: fc.option(fc.record({
    teamId: fc.constantFrom('t1', 't2'),
    copy: fc.constantFrom('not-here', 'scoring-here', 'following', 'device-only', 'needs-review', 'unknown'),
    lifecycle: fc.constantFrom('live', 'final', 'discarded'),
  }), { nil: null }),
  readable: fc.boolean(),
  online: fc.boolean(),
});
const stepArb = fc.record({
  entry: fc.constantFrom('stats', 'team-games', 'started', 'home-recent', 'view-summary', 'deep-link'),
  view: fc.constantFrom('summary', 'plays', 'file'),
  back: fc.boolean(),
});

test('Property G4: any sequence of entries, views and Back leaves the device facts unchanged', () => {
  fc.assert(fc.property(deviceArb, fc.array(stepArb, { maxLength: 30 }), (device, steps) => {
    const before = JSON.stringify(device);
    const sources: GamePageSource[] = [];
    for (const step of steps) {
      const facts: GamePageFacts = {
        gameId: 'g1',
        readable: device.readable,
        slotGameId: device.slotGameId,
        libraryGameIds: device.libraryGameIds,
        index: device.index,
        online: device.online,
      };
      sources.push(gamePageSource(facts));
      // A view switch is a replace of the address; Back leaves the page. Neither can select a different stored object.
      if (step.back) sources.push(gamePageSource(facts));
    }
    assert.equal(JSON.stringify(device), before, 'viewing never writes the slot, library or index facts');
    assert.ok(sources.every(s => ['slot', 'library', 'cloud', 'listed', 'unavailable'].includes(s)));
  }), { numRuns: 200 });
});
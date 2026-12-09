// Workflow 11: Coed walks. A walk to a man ahead of a woman gives him two bases; she then takes first base (scored as a walk, no at-bat) or bats.
// Lineups come from the real engine (coed on, M/F by slot); expectations read bases, score, statistics and the saved game.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture } from './fixtures.ts';
import { gameTab, halfStat, openGame, savedBar, score, statsRow, storedEventCount, storedGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
const base = (page: Page, n: 1 | 2 | 3) => page.locator(`.base-${n} strong`);
const prompt = (page: Page) => page.getByRole('region', { name: 'Coed walk choice' });
const ON_1B = 0b001, LOADED = 0b111;
// Slots: 1 Mike M, 2 Giovanni M, 3 Chris F, ...  → Giovanni's walk is the "man ahead of a woman" case.
const MMF = ['M', 'M', 'F'] as const;
// Slots 1-4 men, slot 5 Taylor F.
const MMMMF = ['M', 'M', 'M', 'M', 'F'] as const;
const walk = (page: Page) => page.getByRole('button', { name: /^BB/ }).click();
test.describe('Coed · walk before a woman', () => {
  test('a man’s walk ahead of a woman is a two-base award and opens her choice; the choice survives a reload', async ({ page }) => {
    await openGame(page, fixture({ coed: true, categories: ['M', 'F'] }));
    await walk(page);
    await expect(savedBar(page)).toContainText('Mike — two-base walk (coed BB2).');
    await expect(base(page, 2)).toHaveText('Mike');
    await expect(base(page, 1)).toHaveText('Empty');
    await expect(prompt(page)).toContainText('Coed walk · Giovanni: take first base or bat?');
    await expect(prompt(page)).toContainText('Giovanni chooses now.');
    expect((await storedGame(page)).view.entitlement).toMatchObject({ playerId: 'p1', status: 'pending', outs: 0 });
    await page.reload();
    await expect(prompt(page)).toContainText('Coed walk · Giovanni: take first base or bat?');
    await expect(prompt(page).getByRole('button', { name: 'Giovanni takes first base' })).toBeVisible();
  });
  test('she takes first base: the runner stays on 2B, she is on 1B, and it is a walk (PA, BB; no AB), saved and counted as a coed walk', async ({ page }) => {
    await openGame(page, fixture({ coed: true, categories: ['M', 'F'] }));
    await walk(page);
    await tap(page, 'Giovanni takes first base');
    await expect(prompt(page)).toHaveCount(0);
    await expect(savedBar(page)).toContainText('Giovanni — coed walk (chose first base).');
    await expect(base(page, 1)).toHaveText('Giovanni');
    await expect(base(page, 2)).toHaveText('Mike');
    await expect(base(page, 3)).toHaveText('Empty');
    expect(await halfStat(page, 0)).toBe('0/3');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(page.locator('.upcoming li.now .who')).toContainText('Chris');
    const mike = await statsRow(page, 'Mike'), giovanni = await statsRow(page, 'Giovanni');
    expect([mike.PA, mike.AB, mike.BB, mike.BB2]).toEqual(['1', '0', '1', '1']);
    expect([giovanni.PA, giovanni.AB, giovanni.H, giovanni.BB, giovanni.BB2]).toEqual(['1', '0', '0', '1', '0']);
    const saved = await storedGame(page);
    expect(saved.view.bases[1]?.playerId).toBe('p1');
    expect(saved.view.bases[2]?.playerId).toBe('p0');
    expect(saved.view.entitlement).toBeUndefined();
    expect(saved.view.activity.p1).toMatchObject({ electedBB: 1, BB2: 0 });
    expect(saved.view.activity.p0).toMatchObject({ electedBB: 0, BB2: 1 });
    expect(saved.view.stats.p1).toMatchObject({ PA: 1, AB: 0, BB: 1 });
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Giovanni — coed walk (chose first base). 0 outs, 0 runs this half.')).toBeVisible();
  });
  test('with a runner on 1B, the man’s two-base walk pushes him to 3B; her first-base walk then forces nobody and nobody scores', async ({ page }) => {
    await openGame(page, withBases(fixture({ coed: true, categories: [...MMF] }), ON_1B));
    await walk(page);
    await expect(base(page, 2)).toHaveText('Giovanni');
    await expect(base(page, 3)).toHaveText('Mike');
    await tap(page, 'Chris takes first base');
    await expect(base(page, 1)).toHaveText('Chris');
    await expect(base(page, 2)).toHaveText('Giovanni');
    await expect(base(page, 3)).toHaveText('Mike');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    const chris = await statsRow(page, 'Chris');
    expect([chris.PA, chris.AB, chris.BB, chris.RBI, chris.R]).toEqual(['1', '0', '1', '0', '0']);
    const saved = await storedGame(page);
    expect(saved.view.score.us).toBe(0);
    expect(saved.view.outs).toBe(0);
  });
  test('bases loaded: the man’s walk forces in two runs (RBI to him); her first-base walk forces no one and adds no run', async ({ page }) => {
    await openGame(page, withBases(fixture({ coed: true, categories: [...MMMMF] }), LOADED));
    await walk(page);
    expect(await score(page)).toEqual({ us: '2', them: '0' });
    await expect(base(page, 1)).toHaveText('Empty');
    await expect(base(page, 2)).toHaveText('Alex');
    await expect(base(page, 3)).toHaveText('Chris');
    await expect(prompt(page)).toContainText('Taylor');
    await tap(page, 'Taylor takes first base');
    expect(await score(page)).toEqual({ us: '2', them: '0' });
    await expect(base(page, 1)).toHaveText('Taylor');
    await expect(base(page, 2)).toHaveText('Alex');
    await expect(base(page, 3)).toHaveText('Chris');
    expect(await halfStat(page, 0)).toBe('0/3');
    const alex = await statsRow(page, 'Alex'), taylor = await statsRow(page, 'Taylor');
    expect([alex.PA, alex.AB, alex.BB, alex.BB2, alex.RBI]).toEqual(['1', '0', '1', '1', '2']);
    expect([taylor.PA, taylor.AB, taylor.BB, taylor.RBI]).toEqual(['1', '0', '1', '0']);
    expect((await statsRow(page, 'Mike')).R).toBe('1');
    expect((await statsRow(page, 'Giovanni')).R).toBe('1');
    const saved = await storedGame(page);
    expect(saved.view.score).toEqual({ us: 2, opponent: 0 });
    expect(saved.view.halfRuns).toBe(2);
    expect(saved.view.stats.p4).toMatchObject({ PA: 1, AB: 0, BB: 1, RBI: 0 });
  });
  test('she bats instead: no plate appearance yet, the prompt closes, and she is still due', async ({ page }) => {
    await openGame(page, fixture({ coed: true, categories: ['M', 'F'] }));
    await walk(page);
    await tap(page, 'Giovanni bats');
    await expect(prompt(page)).toHaveCount(0);
    await expect(savedBar(page)).toContainText('Giovanni chose to bat (coed option recorded; no plate appearance yet).');
    await expect(page.locator('.upcoming li.now .who')).toContainText('Giovanni');
    expect((await statsRow(page, 'Giovanni')).PA).toBe('0');
    await expect(base(page, 2)).toHaveText('Mike');
    expect((await storedGame(page)).view.entitlement).toBeUndefined();
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Giovanni chose to bat (coed option recorded; no plate appearance yet).')).toBeVisible();
  });
  test('Undo of the first-base walk restores her choice and removes the walk from statistics and the saved game', async ({ page }) => {
    await openGame(page, fixture({ coed: true, categories: ['M', 'F'] }));
    await walk(page);
    await expect.poll(() => storedEventCount(page)).toBe(1);
    await tap(page, 'Giovanni takes first base');
    await expect.poll(() => storedEventCount(page)).toBe(2);
    await tap(page, '↶ Undo');
    await expect(prompt(page)).toContainText('Giovanni: take first base or bat?');
    await expect(base(page, 1)).toHaveText('Empty');
    await expect(base(page, 2)).toHaveText('Mike');
    expect((await statsRow(page, 'Giovanni')).PA).toBe('0');
    const saved = await storedGame(page);
    expect(saved.view.stats.p1.BB).toBe(0);
    expect(saved.view.entitlement).toMatchObject({ playerId: 'p1', status: 'pending' });
    expect(saved.view.activity.p1.electedBB).toBe(0);
  });
  test('no choice is offered when the walked man is not directly ahead of a woman, or when a woman walks', async ({ page }) => {
    await openGame(page, fixture({ coed: true, categories: [...MMF] }));
    await walk(page); // Mike (slot 1) walks; the next batter Giovanni is a man: ordinary one-base walk
    await expect(savedBar(page)).toContainText('Mike — walk.');
    await expect(prompt(page)).toHaveCount(0);
    await expect(base(page, 1)).toHaveText('Mike');
    await walk(page); // Giovanni (a man) is ahead of Chris (F): two bases
    await expect(prompt(page)).toContainText('Chris');
    await tap(page, 'Chris bats');
    await walk(page); // Chris (F) walks: ordinary one-base walk, no prompt for the next batter
    await expect(prompt(page)).toHaveCount(0);
    await expect(savedBar(page)).toContainText('Chris — walk.');
  });
});

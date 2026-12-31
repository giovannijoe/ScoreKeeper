// v1.3.2 WP-4 (#68, #121, #122, D-79, D-87): a cloud team's season is the team's cloud record by team ID, never a same-name copy.
// The index is built by the real selector (src/sync/gameIndex.ts) from cloud rows and this device's copies, as the engine does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameIndex } from '../../src/sync/gameIndex.ts';
import type { GameIndexInput, LocalCopy } from '../../src/sync/gameIndex.ts';
import type { CloudGameRow } from '../../src/sync/gateway.ts';
import { countsForSeason, coverageNote, statsChoices, teamSeasonGames, teamSeasonYears } from '../../src/sync/teamSeason.ts';

const T = 'team-qa', OTHER = 'team-other';
const row = (id: string, over: Partial<CloudGameRow> = {}): CloudGameRow => ({
  id, team_id: T, config_hash: 'c', version: 10, head_hash: 'h', status: 'complete', us: 5, them: 3, result: 'W', game_date: '2026-06-01',
  opponent: 'Owls', side: 'away', scorer_user_id: null, scorer_device_id: null, authority_epoch: 1, discarded_at: null, updated_at: '2026-06-01T20:00:00Z', ...over,
});
const copy = (gameId: string, over: Partial<LocalCopy> = {}): LocalCopy => ({ gameId, plays: 10, final: true, open: false, unsent: 0, team: { teamId: T, uploads: false }, ...over });
const index = (rows: CloudGameRow[], local: LocalCopy[], extra: Partial<GameIndexInput> = {}) =>
  gameIndex({ rows, local, conflicts: new Set(), plans: [], device: { userId: 'u1', deviceId: 'd1' }, ...extra });
const dates = (map: Record<string, string>) => (gameId: string) => map[gameId] ?? null;
const DATE = dates({ f1: '2026-06-01', f2: '2026-06-08', f3: '2026-06-15', old: '2025-08-01', live: '2026-06-20', gone: '2026-06-22', reopened: '2026-06-25', behind: '2026-06-26', unproven: '2026-06-27', dev: '2026-06-02', theirs: '2026-06-03' });

test('D-79: the season counts only Final, not discarded games of the team whose complete log is accepted and on this device', () => {
  const ix = index([
    row('f1'), row('f2'), row('f3'), row('old'),
    row('live', { status: 'active', result: null }),
    row('gone', { discarded_at: '2026-06-23T00:00:00Z' }),
    row('reopened', { status: 'active', reopened_at: '2026-06-26T00:00:00Z' }),
    row('behind', { version: 12 }),
    row('unproven'),
    row('theirs', { team_id: OTHER }),
  ], [
    copy('f1'), copy('f2'), copy('old'), copy('live', { final: false, plays: 10 }), copy('gone'),
    copy('reopened'), // the copy's plays still end the game; the row says the team reopened it (D-104)
    copy('behind'), // 10 of the 12 accepted plays: not proven until the next download
    copy('unproven', { unsent: null }),
    copy('dev', { team: undefined, deviceTeamId: 'device-team' }),
    copy('theirs', { team: { teamId: OTHER, uploads: false } }),
  ]);
  const season = teamSeasonGames(ix, T, '2026', DATE);
  assert.deepEqual(season.counted, ['f1', 'f2']);
  assert.equal(season.listed, 5, 'f1, f2, f3 (not here), behind and unproven are the Final games of the record in 2026');
  assert.equal(season.missing, 1, 'f3 is listed but not on this device');
  assert.deepEqual(teamSeasonGames(ix, T, '2025', DATE).counted, ['old']);
  assert.deepEqual(teamSeasonGames(ix, OTHER, '2026', DATE).counted, ['theirs']);
  assert.deepEqual(teamSeasonGames(ix, 'device-team', '2026', DATE), { counted: [], listed: 0, missing: 0 }, 'a device team has no season');
  assert.deepEqual(teamSeasonYears(ix, T, DATE), ['2026', '2025']);
  assert.equal(coverageNote(season), '2 of 5 games are on this device.');
  assert.equal(coverageNote({ counted: ['a'], listed: 1 }), null);
});

test('D-79: plays the team has not accepted, a Conflict or an unsent tail keep a game out of the season until they are accepted', () => {
  const rows = [row('f1'), row('f2')];
  const unsent = index(rows, [copy('f1', { plays: 11, unsent: 1, team: { teamId: T, uploads: true } }), copy('f2')]);
  assert.deepEqual(teamSeasonGames(unsent, T, '2026', DATE).counted, ['f2'], 'unsent plays show on the game, never in the season');
  const conflict = index(rows, [copy('f1'), copy('f2')], { conflicts: new Set(['f2']) });
  const entry = conflict.get('f2')!;
  assert.equal(entry.copy, 'needs-review');
  assert.equal(countsForSeason(entry), true, 'the accepted log is what counts: a Conflict copy with no unsent play equals the record');
  // Once accepted (the next sync), the same game counts.
  const accepted = index([row('f1', { version: 11 }), row('f2')], [copy('f1', { plays: 11 }), copy('f2')]);
  assert.deepEqual(teamSeasonGames(accepted, T, '2026', DATE).counted, ['f1', 'f2']);
});

test('D-87 (1): two devices with the same team record count the same games, even when one holds a same-name device game', () => {
  const rows = [row('f1'), row('f2'), row('f3')];
  const phoneA = index(rows, [copy('f1'), copy('f2'), copy('f3')]);
  const phoneB = index(rows, [copy('f1'), copy('f2'), copy('f3'),
    // A game scored signed out, or for a device team, under the cloud team's name.
    copy('dummy', { team: undefined, plays: 30 }), copy('dev', { team: undefined, deviceTeamId: 'device-team' })]);
  const dateOf = dates({ f1: '2026-06-01', f2: '2026-06-08', f3: '2026-06-15', dummy: '2026-06-09', dev: '2026-06-10' });
  assert.deepEqual(teamSeasonGames(phoneB, T, '2026', dateOf), teamSeasonGames(phoneA, T, '2026', dateOf));
  assert.deepEqual(teamSeasonGames(phoneB, T, '2026', dateOf).counted, ['f1', 'f2', 'f3']);
});

test('#122: offline, the season is what the last sync recorded (the cached rows); back online it follows the cloud', () => {
  // The engine builds the index from the team cache while offline. The same rows give the same season.
  const cached = [row('f1'), row('f2')];
  const offline = index(cached, [copy('f1'), copy('f2'), copy('f3', { team: { teamId: T, uploads: true }, unsent: 10 })]);
  assert.deepEqual(teamSeasonGames(offline, T, '2026', DATE).counted, ['f1', 'f2'], 'a game scored offline is not in the season yet');
  const online = index([...cached, row('f3', { scorer_user_id: 'u1', scorer_device_id: 'd1' })], [copy('f1'), copy('f2'), copy('f3', { team: { teamId: T, uploads: true } })]);
  assert.deepEqual(teamSeasonGames(online, T, '2026', DATE).counted, ['f1', 'f2', 'f3']);
  assert.deepEqual(teamSeasonGames(null, T, '2026', DATE), { counted: [], listed: 0, missing: 0 }, 'no index yet: nothing counted');
});

test('D-87 (2): Stats offers a season only for cloud teams; device and guest games are grouped by name and year without one', () => {
  const ix = index([row('f1'), row('f2'), row('theirs', { team_id: OTHER })], [copy('f1'), copy('f2'), copy('theirs', { team: { teamId: OTHER, uploads: false } }),
    copy('dummy', { team: undefined }), copy('dev', { team: undefined, deviceTeamId: 'device-team' })]);
  const teamOf = (id: string) => ix.get(id)?.acceptedVersion != null ? ix.get(id)!.teamId : null;
  const games = [
    { gameId: 'f1', teamName: 'QA Team', date: '2026-06-01' }, { gameId: 'f2', teamName: 'Renamed later', date: '2026-06-08' },
    { gameId: 'theirs', teamName: 'Others', date: '2026-06-03' },
    { gameId: 'dummy', teamName: ' qa  team ', date: '2026-06-09' }, { gameId: 'dev', teamName: 'Garage', date: '2025-06-10' },
  ];
  const choices = statsChoices({ games, index: ix, cloudTeams: [{ teamId: T, name: 'QA Team' }, { teamId: OTHER, name: 'Others' }], cloudTeamOf: teamOf, dateOf: dates({ f1: '2026-06-01', f2: '2026-06-08', theirs: '2026-06-03' }) });
  assert.deepEqual(choices.map(c => [c.kind, c.teamName, c.year, c.gameIds]), [
    ['cloud', 'Others', '2026', ['theirs']],
    ['cloud', 'QA Team', '2026', ['f2', 'f1']],
    ['device', 'qa  team', '2026', ['dummy']],
    ['device', 'Garage', '2025', ['dev']],
  ]);
  const qa = choices[1];
  assert.ok(qa.kind === 'cloud');
  assert.deepEqual(qa.season.counted, ['f1', 'f2'], 'by team ID: a game whose copy carries another name still counts');
  assert.ok(choices[2].kind === 'device', 'D-100: a same-name device game stays a device game, never part of the cloud season');
  // Signed out: no cloud team and no index, so every game is grouped without a season (#121).
  const guest = statsChoices({ games, index: null, cloudTeams: [], cloudTeamOf: () => null, dateOf: () => null });
  assert.ok(guest.every(c => c.kind === 'device'));
  assert.deepEqual(guest.map(c => c.gameIds), [['dummy', 'f1'], ['f2'], ['theirs'], ['dev']], 'by name and year, as before D-87');
});

test('D-87: a cloud team with Final games none of which are on this device still has a season entry, with its coverage', () => {
  const ix = index([row('f1'), row('f2')], []);
  const [choice] = statsChoices({ games: [], index: ix, cloudTeams: [{ teamId: T, name: 'QA Team' }], cloudTeamOf: () => null, dateOf: DATE });
  assert.ok(choice.kind === 'cloud');
  assert.deepEqual([choice.season.counted, choice.season.listed, choice.season.missing, choice.gameIds], [[], 2, 2, []]);
  assert.equal(coverageNote(choice.season), '0 of 2 games are on this device.');
});

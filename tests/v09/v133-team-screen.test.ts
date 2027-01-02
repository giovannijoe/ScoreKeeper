// v1.3.3 independent audit (WP-7): regression tests for the findings that a pure function or a static render can prove.
// B1 new-team cloud intent, M1 the View Game Summary target, m1 the Started card's Follow label.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { latestFinal, primaryTeamAction } from '../../src/domain/teamActions.ts';
import type { LibrarySummary } from '../../src/domain/library.ts';
import type { ScheduledPlan, Team } from '../../src/domain/teams.ts';
import { newTeamInCloud, teamCapabilities } from '../../src/sync/permissions.ts';

const game = (gameId: string, date: string, status: 'active' | 'complete'): LibrarySummary => ({
  gameId, teamName: 'Mavs', opponent: `Owls ${gameId}`, date, side: 'home', status, us: 2, them: 1,
  result: status === 'complete' ? 'W' : 'live', detail: status === 'complete' ? 'Final' : 'In progress', statLabel: 'strict',
});

test('audit B1: a Standard User\'s new team is a Device_Team; with no answer (offline) it keeps its cloud intent', () => {
  assert.equal(newTeamInCloud(true), true, 'a confirmed League Admin');
  assert.equal(newTeamInCloud(false), false, 'a Standard User makes a Device_Team, never a request the Server refuses');
  // The App asks the Server when the answer has not loaded (engine.canCreateTeamsNow); only offline is there no answer. A League
  // Admin's team made offline then uploads on reconnect (cloud.spec.ts "an offline signed-in team ... upload on reconnect").
  assert.equal(newTeamInCloud(null), true, 'offline, no answer');
  assert.equal(newTeamInCloud(undefined), true, 'no cloud engine yet');
});

test('audit M1: View Game Summary opens the latest Final, never an older open Final or a reopened game', () => {
  const older = game('g-old', '2026-06-01', 'complete'), latest = game('g-new', '2026-06-08', 'complete');
  const reopened = game('g-reopened', '2026-06-15', 'complete');
  // The open game used to win; the D-99 order decides now, whatever order the caller passes.
  assert.equal(latestFinal([older, latest])?.gameId, 'g-new');
  assert.equal(latestFinal([latest, older])?.gameId, 'g-new');
  // D-104: a reopened team game is shown in progress, so it is not a summary.
  const shown = (s: LibrarySummary): LibrarySummary => s.gameId === 'g-reopened' ? { ...s, status: 'active', result: 'live' } : s;
  assert.equal(latestFinal([reopened, older, latest], shown)?.gameId, 'g-new');
  assert.equal(latestFinal([reopened], shown), null);
  // With only a reopened game, the main action is not View Game Summary.
  const viewer = teamCapabilities({ role: 'viewer' });
  assert.equal(primaryTeamAction({ games: [reopened], hasFinalGame: !!latestFinal([reopened], shown) }, viewer), null);
  assert.equal(primaryTeamAction({ games: [older], hasFinalGame: !!latestFinal([older], shown) }, viewer), 'summary');
});

test('audit m1 (D-104 (3)): the Started card reads Follow for a game this device does not control, Open game for one it does', async () => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: 'automatic' },
  });
  try {
    const { TeamGames } = (await vite.ssrLoadModule('/src/components/Teams.tsx')) as unknown as typeof import('../../src/components/Teams.tsx');
    const plan: ScheduledPlan = {
      id: 'plan', status: 'started', startedGameId: 'g-live', opponent: 'Card Owls', date: '2026-06-01', side: 'home', time: '',
      profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [],
    };
    const team: Team = { teamId: 't', name: 'Mavs', createdAt: '2026-05-01', updatedAt: '2026-05-01', players: [], scheduledGames: [plan] };
    const card = (controls: boolean) => renderToStaticMarkup(createElement(TeamGames, {
      team, games: [], onOpenGame: () => {}, canResumeGame: () => controls,
      linkedGame: () => ({ teamId: 't', lifecycle: 'live' as const }),
    }));
    assert.match(card(false), /Started scheduled games[\s\S]*>Follow<\/button>/u);
    assert.doesNotMatch(card(false), />Open game<\/button>/u);
    assert.match(card(true), /Started scheduled games[\s\S]*>Open game<\/button>/u);
  } finally {
    await vite.close();
  }
});

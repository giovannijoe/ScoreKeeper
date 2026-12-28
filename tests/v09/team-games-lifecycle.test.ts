import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createGame } from '../../src/domain/engine.ts';
import { summarize } from '../../src/domain/library.ts';
import type { ScheduledPlan, Team } from '../../src/domain/teams.ts';
import { exec, makeConfig, play } from '../v05/helpers.ts';

test('#100: a scheduled Final still shows its result after a team rename', async () => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: 'automatic' },
  });
  try {
    const { TeamDashboard } = (await vite.ssrLoadModule('/src/components/TeamDashboard.tsx')) as unknown as typeof import('../../src/components/TeamDashboard.tsx');
    const created = createGame(makeConfig());
    assert.ok(created.ok);
    const state = exec(play(created.state, '1B'), { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Time' });
    const summary = summarize(state);
    const plan: ScheduledPlan = {
      id: 'plan', status: 'started', startedGameId: summary.gameId,
      opponent: summary.opponent, date: summary.date, side: summary.side, time: '',
      profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [],
    };
    const team: Team = { teamId: 't', name: 'Renamed team', createdAt: summary.date, updatedAt: summary.date, players: [], scheduledGames: [plan] };
    const html = renderToStaticMarkup(createElement(TeamDashboard, {
      team, section: 'games', role: 'viewer',
      games: [{ summary, state, current: false, savedAt: summary.date }],
      linkedGame: () => ({
        teamId: team.teamId, lifecycle: 'final' as const,
      }),
    }));
    assert.doesNotMatch(html, /Started scheduled games/u);
    assert.doesNotMatch(html, /No saved games/u);
    assert.match(html, /(?:Win|Loss|Tie) \d+–\d+/u);
  } finally {
    await vite.close();
  }
});

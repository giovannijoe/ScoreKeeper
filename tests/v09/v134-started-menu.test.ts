// v1.3.4 Task 6 (#125, D-110): the Started card's ⋯ menu comes from manageStartedSchedule.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import type { ScheduledPlan, Team } from '../../src/domain/teams.ts';

const plan: ScheduledPlan = {
  id: 'plan-started', status: 'started', startedGameId: 'g-started', opponent: 'Card Owls', date: '2026-06-01', side: 'home', time: '',
  profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [],
};
const team: Team = { teamId: 't', name: 'Mavs', createdAt: '2026-05-01', updatedAt: '2026-05-01', players: [], scheduledGames: [plan] };
const OFFLINE = 'The cloud cannot be reached. Removing or linking a started scheduled game needs the team cloud, so try again when you are online.';

async function withDashboard(run: (html: (props: Record<string, unknown>) => string) => void) {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: 'automatic' },
  });
  try {
    const { TeamDashboard } = (await vite.ssrLoadModule('/src/components/TeamDashboard.tsx')) as typeof import('../../src/components/TeamDashboard.tsx');
    const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(TeamDashboard, {
      team, section: 'games', linkedGame: () => ({ teamId: 't', lifecycle: 'live' as const }), ...props,
    } as never));
    run(html);
  } finally {
    await vite.close();
  }
}

test('#125: the Started ⋯ menu is offered only by manageStartedSchedule, never to a Scorer or Device_Team', () => withDashboard(html => {
  const coCaptain = html({ role: 'co_captain' });
  assert.match(coCaptain, /aria-label="Manage started game against Card Owls"/u);
  assert.match(coCaptain, />⋯<\/span>/u);
  assert.match(coCaptain, />Remove from schedule<\/button>/u);
  assert.match(coCaptain, />Link to a different game<\/button>/u);
  for (const role of ['owner', 'scorer', 'viewer'] as const) {
    const rendered = html({ role });
    assert.equal(/Manage started game against Card Owls/u.test(rendered), role === 'owner', `${role} menu follows the capability`);
  }
  assert.doesNotMatch(html({ role: 'owner', deviceOnly: true }), /Manage started game against Card Owls/u, 'a Device_Team has no Server-audited scheduled row');
}));

test('#125: offline disables both Started actions and describes them with the plain cloud reason', () => withDashboard(html => {
  const rendered = html({ role: 'co_captain', online: false });
  assert.match(rendered, /Manage started game against Card Owls/u);
  assert.match(rendered, /<button[^>]*disabled=""[^>]*>Remove from schedule<\/button>/u);
  assert.match(rendered, /<button[^>]*disabled=""[^>]*>Link to a different game<\/button>/u);
  assert.match(rendered, new RegExp(OFFLINE.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
  const described = /<button[^>]*aria-describedby="([^"]+)"[^>]*>Remove from schedule<\/button>/u.exec(rendered);
  assert.ok(described, 'the disabled action points to its reason');
  assert.ok(rendered.includes(`id="${described[1]}"`), 'the reason is rendered in the menu');
}));

test('#125: link targets exclude invalid games and put the scheduled date first without reordering the rest', async () => {
  const { startedGameLinkTargets } = await import('../../src/domain/teams.ts');
  const games = [
    { id: 'other-date', game_date: '2026-06-02', discarded_at: null },
    { id: 'same-b', game_date: '2026-06-01', discarded_at: null },
    { id: 'deleted-plan-game', game_date: '2026-06-03', discarded_at: null },
    { id: 'discarded', game_date: '2026-06-01', discarded_at: '2026-06-01T12:00:00Z' },
    { id: 'g-started', game_date: '2026-06-01', discarded_at: null },
    { id: 'used', game_date: '2026-06-01', discarded_at: null },
    { id: 'same-a', game_date: '2026-06-01', discarded_at: null },
  ];
  const plans = [
    plan,
    { id: 'another-started', status: 'started' as const, startedGameId: 'used' },
    { id: 'deleted-started', status: 'started' as const, startedGameId: 'deleted-plan-game', deletedAt: '2026-06-01T12:00:00Z' },
    { id: 'not-started', status: 'scheduled' as const },
  ];
  assert.deepEqual(
    startedGameLinkTargets(games, { id: plan.id, date: plan.date }, plans).map(g => g.id),
    ['same-b', 'same-a', 'other-date', 'deleted-plan-game'],
  );
});
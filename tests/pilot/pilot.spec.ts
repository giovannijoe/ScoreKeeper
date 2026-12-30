import { appendFileSync, mkdirSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { games, makePhone, signIn, sync, teamSection, verifyBuild, type Phone } from './app.ts';
import { gmailMailbox } from './mailbox.ts';
import { selectScenarios } from './plan.ts';
import { diagnosticDetail } from './diagnostics.ts';

const evidenceDir = 'test-results/pilot-evidence';
const report = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const build = () => {
  // The workflow resolves PILOT_BUILD from its Build input (auto: the test ref's BUILD label and commit). There is no default build.
  const value = process.env.PILOT_BUILD ?? '';
  if (!/^v\d+\.\d+\.\d+ \([a-f0-9]{7,40}\)$/u.test(value)) throw new Error('Use the exact version and commit shown in About.');
  return value;
};

test('deployed pilot About is reachable and matches the requested build', { tag: '@preflight' }, async ({ browser }) => {
  const scenarios = selectScenarios(process.env.PILOT_PLAN ?? 'regression', process.env.PILOT_CHECKS ?? 'all');
  report(`Selected for ${build()} (preflight only verifies the build)\n`);
  for (const scenario of scenarios) report(`- Check ${scenario.check} — ${scenario.title}`);
  const phone = await makePhone(browser);
  try { await verifyBuild(phone.page, build()); }
  finally { await phone.context.close(); }
});

function settings(needsThird: boolean) {
  const team = (process.env.PILOT_TEAM || 'QA-TEAM').trim();
  if (!/^QA-[A-Z0-9-]+$/iu.test(team)) throw new Error('PILOT_TEAM must name a disposable QA team (prefix QA-).');
  const captain = process.env.PILOT_CAPTAIN_EMAIL?.trim().toLowerCase() ?? '';
  const scorer = process.env.PILOT_SCORER_EMAIL?.trim().toLowerCase() ?? '';
  const third = process.env.PILOT_THIRD_EMAIL?.trim().toLowerCase() ?? '';
  const addresses = needsThird ? [captain, scorer, third] : [captain, scorer];
  if (addresses.some(email => !/^[\w.+-]+@[\w.-]+$/u.test(email)) || new Set(addresses).size !== addresses.length) {
    throw new Error('Configure distinct QA addresses for the selected scenarios.');
  }
  return { team, captain, scorer, third };
}

async function screenshot(page: Page, file: string, label: string) {
  // Mask account, invitation and unrelated team/game information before
  // putting screenshots on a public Actions run.
  const emails = page.getByText(/[^\s@]+@[^\s@]+\.[^\s@]+/u);
  const masks = [
    emails, page.locator('input[type=email], input[autocomplete="one-time-code"]'),
    page.getByLabel('Code to send'), page.getByLabel('Invitation code'),
    page.locator('.team-access'), page.getByRole('list', { name: 'My Teams' }),
    page.getByRole('region', { name: 'Teams in the cloud' }),
    games(page).getByRole('listitem').filter({ hasNotText: label }),
  ];
  await page.screenshot({ path: `${evidenceDir}/${file}.png`, mask: masks, animations: 'disabled', timeout: 5000 });
}

test('live pilot scenarios', { tag: '@live' }, async ({ browser }) => {
  const plan = process.env.PILOT_PLAN ?? 'regression';
  const selection = process.env.PILOT_CHECKS ?? 'all';
  const scenarios = selectScenarios(plan, selection);
  const { team, captain, scorer, third } = settings(scenarios.some(scenario => scenario.check === 6));
  const phones: Phone[] = [];
  let checking = 'Gmail authorization';
  try {
    const mailbox = await gmailMailbox();
    checking = 'pilot build on both phones';
    const a = await makePhone(browser);
    phones.push(a);
    const b = await makePhone(browser);
    phones.push(b);
    await verifyBuild(a.page, build());
    await verifyBuild(b.page, build());
    checking = 'Captain sign-in';
    await signIn(a.page, captain, mailbox);
    checking = 'Scorer sign-in';
    await signIn(b.page, scorer, mailbox);
    checking = 'Captain cloud sync';
    await sync(a.page);
    checking = 'Scorer cloud sync';
    await sync(b.page);
    checking = 'opening the QA team Access screen as Captain';
    await teamSection(a.page, team, 'Access');
    checking = 'confirming the Scorer role on the QA team';
    await expect(a.page.getByLabel(`Role of ${scorer}`, { exact: true })).toHaveValue('scorer');
    checking = 'checking QA team membership';
    if (third) await expect(a.page.locator('.team-access').getByRole('listitem').filter({ hasText: third })).toHaveCount(0);
    const teamPath = new URL(a.page.url()).hash.match(/^#\/teams\/([^/]+)\/access$/u);
    if (!teamPath) throw new Error('Could not resolve the exact QA team.');
    const teamId = decodeURIComponent(teamPath[1]);
    if (!/^[a-z0-9_-]+$/iu.test(teamId)) throw new Error('Invalid QA team ID.');
    checking = 'opening the same QA team as Scorer';
    await teamSection(b.page, team, 'Games');
    expect(new URL(b.page.url()).hash).toBe(`#/teams/${encodeURIComponent(teamId)}/games`);

    checking = 'scenario execution';
    const failures: number[] = [];
    const run = (process.env.GITHUB_RUN_ID ?? String(Date.now())).replace(/\D/gu, '');
    const attempt = (process.env.GITHUB_RUN_ATTEMPT ?? '1').replace(/\D/gu, '');
    mkdirSync(evidenceDir, { recursive: true });
    for (const scenario of scenarios) {
      const label = `QA ${run}-${attempt} check ${scenario.check}`;
      let game = '';
      await test.step(`Check ${scenario.check} — ${scenario.title}`, async () => {
        try {
          await scenario.run({
            a, b, team, teamId, scorer, third, mailbox,
            opponent: suffix => suffix ? `${label} ${suffix}` : label,
            track: id => { game = /^[a-z0-9_-]{8,}$/iu.test(id) ? id.slice(0, 8) : ''; },
          });
          report(`Check ${scenario.check} — PASS`);
        } catch (error) {
          failures.push(scenario.check);
          const location = error instanceof Error ? error.stack?.match(/tests\/pilot\/[\w/-]+\.ts:\d+:\d+/u)?.[0] : undefined;
          report(`Check ${scenario.check} — FAIL · Game ID ${game || 'unavailable (no game ID captured)'}${location ? ` · ${location}` : ''}${diagnosticDetail(error)}`);
          await Promise.allSettled([
            screenshot(a.page, `check-${scenario.check}-captain`, label),
            screenshot(b.page, `check-${scenario.check}-scorer`, label),
          ]);
        } finally {
          await Promise.all(phones.map(phone => phone.context.setOffline(false)));
        }
      });
    }
    if (failures.length) {
      const ids = failures.sort((a, b) => a - b).join(',');
      report(`For a focused follow-up, start a new live run with Checks set to \`${ids}\`. A partial pass cannot approve a release.`);
      throw new Error(`Failed checks ${ids}. See screenshots and the run summary.`);
    }
    if (plan === 'v1.2.3' && build() === 'v1.2.3 (df2ea3e)' && scenarios.length === 9) report('Merge v1.2.3');
  } catch (error) {
    if (checking === 'scenario execution') throw error;
    // Signed-in assertion logs can include addresses, and Playwright action
    // errors can include a filled OTP. Keep those details out of public logs.
    const message = `Pilot setup failed during ${checking}.${diagnosticDetail(error)}`;
    report(message);
    throw new Error(message);
  } finally {
    await Promise.allSettled(phones.map(phone => phone.context.close()));
  }
});

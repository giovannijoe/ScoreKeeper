# v0.9.5 · Structural visual checks (option C)

Status: **implemented in the functional Playwright suite** (`tests/browser/v095-structural.spec.ts`, helpers in
`tests/browser/structural.ts`). No pixel baseline was added for these screens, preserving the option-B baseline budget.

## What each check proves

For every screen below, at **360 and 390 px** in normal text and at **200% text**, and at **820 px** (iPad):

- no word is split across two rendered lines;
- the document has no horizontal overflow (tables inside `.table-scroll` are excluded, as in the existing layout suites);
- the named region, controls and accessible labels exist;
- open row menus stay inside the viewport at 820 px.

| Screen | Structural assertions |
|---|---|
| Scheduled game / three-list lineup | `Scheduled game`, `Edit lineup`, Batting order, Bench, Not attending, open row menu |
| Season stats | `Team OPS`, OPS column, OBP is the pressed leader measure |
| Captain-account request | `Captain account` region, `Request a Captain account` |
| App Admin | `App Admin`, `Grant Captain account` |
| Captain rule review | 15 rule checkboxes, `Confirm all`, `Confirm selected` |

The existing `setup-layout.spec.ts` and `scoring-layout.spec.ts` remain unchanged and continue to cover the older screens.

## Option C: a future blocking structural CI job

The checks already run in the `validate` job through `npx playwright test --project=functional`, so no workflow change is
needed for this release. If a separate structural gate is wanted later, the exact job is:

```yaml
structural:
  runs-on: ubuntu-latest
  needs: validate
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
      with:
        node-version: '22'
    - run: npm ci
    - run: npx playwright install --with-deps chromium
    - run: npx playwright test --project=functional tests/browser/v095-structural.spec.ts
      env:
        CI: 'true'
    - uses: actions/upload-artifact@v4
      if: failure()
      with:
        name: structural-diagnostics
        path: |
          test-results/
          playwright-report/
        retention-days: 14
```

Adding that job is a CI change and needs explicit approval. The current recommendation is to keep the checks in `validate`
until the redesign settles, then promote them with the same screen list and required-check setting.

## Limits

- Chromium-only, like the existing functional suite. Touch drag on iPad Safari and S24 Chrome remains a manual dev-site check.
- Structural checks do not judge colour, typography or spacing aesthetics; those belong to the v0.9.6 redesign and the
  reviewed pixel baselines.
- No baseline is updated by this suite.

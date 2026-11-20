# Evaluate Diamond Ledger v0.5: step by step

v0.5 fixes the nine items from your v0.4 field feedback (19 Nov 2026). The full script takes about 25–30 minutes. Each scenario lists what to tap and what you should see. If something looks wrong, note it with the scenario number (for example *“S3: SF not shown”*). That makes the next pass quick.

## 0 · Protect your current games (2 min)

1. In **v0.4** (and v0.3 if you still use it), tap **Raw JSON backup** and keep the file.
2. Do **not** clear browser or site data. v0.5 keeps its games in its own database (`diamond-ledger-v4`). It only *reads* the v0.4 (`diamond-ledger-v3`) and v0.3 (`diamond-ledger`) databases and never writes to them.
3. Unzip `slowpitch-scorekeeper-v0.5.zip` into its **own folder** next to the older ones.

## 1 · Install and run (Node 22.13+, 5 min)

```sh
cd slowpitch-scorekeeper-v0.5
npm install
npm test             # expect: 183 pass (85 frozen v0.3 + 40 frozen v0.4 + 58 v0.5)
npm run typecheck    # expect: no output, exit 0
npm run build        # expect: dist/ with sw.js
npm run dev          # for the scenarios below (or: npm run preview for the offline build)
```

- **Use the same address to see your v0.4 game.** Browsers keep storage per scheme + host + port. If v0.4 ran at `http://localhost:5173`, stop it and run v0.5 there. The setup screen then says *“Previous-version game found (v0.4, schema 3)”* and opens it **read-only**. On a different port, use **Restore / open JSON backup** with your v0.4 file instead; it also opens read-only.
- **v0.4 games are read-only in v0.5.** They are replayed by a frozen copy of the v0.4 engine, so their scoring never changes after the fact. For example, a v0.4 LDP is not re-scored as a sacrifice fly. Finish an in-progress v0.4 game in the v0.4 build.
- Typecheck and build were run here with the tool versions available in the build environment (TypeScript 5.8.3, Vite 7.3.5, React 19 typings). `package.json` keeps your pinned versions, so your `npm install` + `npm test` / `typecheck` / `build` is the confirming run.

## 2 · Scenarios: one per feedback item

### S1 · Coed is one switch; M/F on the lineup card (feedback 3)
1. On **Set up your game**, enter an opponent and tick **Coed game**. An **M | F** toggle appears on every lineup and bench row (dashed until chosen).
2. Tap **Next** without marking everyone. Expect *“Coed game: tap M or F for …”* and no progress. Mark them: Mike M, Giovanni F, Chris M, Alex F, and so on.
3. On **Confirm game rules**, pick **MLS Scarb Sat**. The coed field is a single **Coed / Not coed** choice, already set to **Coed**. Under it are three rulebook presets for the woman batting after a walked man:
   - **She chooses: take first base or bat** (NSA, USSSA): the default.
   - **She bats, except with two out she may choose** (USA Softball).
   - **She must bat** (SPN).
4. Tap **ROE OFF**, then **Start game**. The NOW / ON DECK / IN HOLE strip shows an **M** or **F** tag.

### S2 · Walks and strikeouts never ask for confirmation (feedback 5 and 3)
1. Mike (M) is up and Giovanni (F) is on deck. Tap **BB**. Expect **no confirm screen**. The green bar reads *“Mike — two-base walk (coed BB2)”* and Mike is on **2B**.
2. A card asks **“Giovanni: take first base or bat?”**. Tap **Giovanni bats** (or *takes first base*: she goes to 1B, scored BB with no at-bat).
3. Giovanni: tap **1B**. Review opens because a runner is on. Mike's row shows **On hit** already selected. Tap **Save single** (one tap). You now have runners on 1st and 3rd.
4. Chris: tap **K**. Expect **no confirm screen**; runners stay put.

### S3 · Line out, run scores, runner thrown out → sacrifice fly (feedback 1 and 5)
1. Alex: tap **Line out**. Review shows **Fly / Line / Pop** and **Outfielder / Infielder caught it**. The note explains that a run scoring after an outfield catch is a sacrifice fly.
2. There is **no LDP button** anywhere. Each runner row has **Thrown out advancing**, **Doubled off** and **Left early · appeal** under the base buttons.
3. Mike (from 3B): tap **Home**. Giovanni (from 1B): tap **Thrown out advancing**.
4. With one out before the play, this is the third out, so Review asks whether *“Mike crossed… Before out / After out”*. Tap **Before out**.
5. The footer reads **SACRIFICE FLY (no AB) · RBI 1** and the button says **Save sacrifice fly**. Save.
6. **Stats**: Alex PA 1, AB 0, **SF 1**, RBI 1. **Scorebook**: *“Alex — line out — sacrifice fly. Mike scores on tag-up; Giovanni thrown out advancing to 2B.”*
7. Variation: with 0 out the same play is 2 outs and needs no timing question. **After out** gives no run, so it is an AB, not an SF. **Infielder caught it** gives an AB with an RBI, not an SF. **Pop out** defaults to an infielder.

### S4 · Opponent half: live by default, scoring on top (feedback 6)
1. Confirm End Half. Expect **LIVE · Northside Owls batting** with **+1 Run / + OUT / Fence HR…** at the top of the panel. Below are **+2 / +3 / +4 runs**.
2. Our lineup is now only a one-line **“Due up for us: …”** *below* the opponent panel; the bases and strip are gone.
3. **Quick Score instead** is a small link, available only before anything is recorded in the half.

### S5 · Opponent fence HRs add runs and obey the limit (feedback 2 and 8)
1. Tap **Fence HR… → Solo**. Expect +1 run. Tap **Fence HR… → 2-run**. Expect 3 runs this half and the fence row *Us 0 / Northside Owls 2*.
2. Tap **Fence HR…** again. The HR choices are gone: *“… both teams must reach 2 …”*. You get **Over-limit HR → batter OUT** (one tap: +1 out, no run). **Umpire allowed it anyway** needs a note.
3. Finish the half. In our next half hit **HR(F)** twice (each saves at once): **2–2**.
4. Opponent half: **Fence HR… → Solo** is allowed (**3–2**, one ahead). Tap **Fence HR…** again. Expect it **blocked**: *“… would make 4–2: more than 1 ahead”*. This is the exact v0.4 bug, now closed.
5. Quick Score also refuses more fence HRs than the limit allows.

### S6 · Call the last inning from the score screen (feedback 9)
1. Under the inning label, tap **Call last inning**. Tap **This inning (n) is the last** or **Next inning (n+1) is the last**. One tap; the reason is optional. *Open (no run cap)* follows the league setting.
2. Called for *this* inning: the header reads **LAST INNING · … · CALLED**. Called for the *next* inning: it reads **… of n+1 · … · CALLED** and the button becomes **Last: inning n+1 · change**. Undo removes the call.

### S7 · Stats sheet: doubles and triples (feedback 4)
1. Hit a **2B** and a **3B**. **Stats** columns read **PA AB R H 2B 3B HR(F) HR(I) RBI BB BB2 SF GIDP TB** + AVG/OBP/SLG. **LDP is gone.** The CSV export uses the same columns.

### S8 · Speed checks and Edit (feedback 5)
1. With the bases empty, tap **Ground out**. It saves at once; the green bar offers **Edit** and **Undo**.
2. Tap **Edit**: Review opens (*“Editing the play you just saved”*). **Cancel** keeps the play as saved. **Save** replaces it; you never get two outs.
3. Compare with [docs/v0.5-confirm-audit.md](docs/v0.5-confirm-audit.md): every action, v0.4 vs v0.5, with tap counts and reasons.

### S9 · Older games and storage
1. On the address where you ran v0.4, the setup screen offers **View read-only** for the v0.4 game. Its scores and stats are unchanged, and it has its own JSON / stats / innings downloads.
2. Reload mid-game: the game comes back. **Game ⋯** still has fence reconciliation, timer, End Game and the full last-inning form.

## 3 · What the rulebooks say (researched 20 Nov 2026)

Full report with rule numbers and links: [docs/research/rules-research-2026-11-20.md](docs/research/rules-research-2026-11-20.md).

| Question | Finding | What v0.5 does |
| --- | --- | --- |
| Coed walk: the woman after a walked man | **SPN Rule 10 Sec. 3**: she must bat. **NSA Rule 7** and **USSSA Rule 14 Sec. 4**: she chooses (NSA: declared right after ball four). **USA Softball Rule 8 Sec. 1**: she bats, except with two out she may choose. In all of them the man takes 1st + 2nd and other runners move only if forced. | Three presets (default “she chooses”). The man's two-base award moves other runners only as forced. |
| Her stats if she takes first base | **Not defined in any rulebook or stats tool found.** | Scored as a walk: PA 1, **AB 0, BB 1**. Also counted separately in the Activity CSV as a coed walk, so it can be reclassified. **Your league's call.** |
| SF when another runner is out on the play | MLB 9.08(d) / 9.04: still a sacrifice fly + RBI if the run counts. MLB requires an outfielder (or an infielder running into the outfield). SPN and USSSA show no fielder requirement. | SF is derived: fewer than 2 out, **outfield** catch, run counts. Fly and line default to outfield; pop defaults to infield. |
| Third out on the same play | Thrown out advancing, doubled off and left early on a caught fly are all **time plays** (MLB, USA Softball, NSA, SPN, USSSA). The no-run exception is leaving early *on a pitch*. | Review asks whether the run crossed before the out. |
| Strikeout / walk with runners on | The ball is dead; no stealing; on a walk runners move only if forced. | No confirm screen. |
| HR limits | **SPN**: fixed cap (5 in competitive coed), no one-up. **NSA**: “5 and one up” (one-up starts once both teams reach 5). An over-limit HR is a dead-ball out. | Fixed and Match (N, K) modes cover both. MLS draft = Match 2 + 1 (as you supplied). |

## 4 · Decisions for you (answer any, and v0.6 locks them in)

1. **Coed preset** for each of your leagues: SPN *must bat* or NSA *she chooses*?
2. **Her stat** when she takes first base: keep **BB / 0 AB**?
3. **Sacrifice fly fielder rule**: keep MLB's *outfielder only*, or follow SPN/USSSA (*any caught fly*)?
4. **End-of-half tap**: keep the one-tap **Confirm End Half** checkpoint (it stops a mis-tapped third out from starting the other team's half), or auto-advance with Undo?
5. Still open from v0.4: MLS fence count basis and scope, SNL basics, the “match-and (=)” definition, and the MLS over-limit penalty (v0.5 uses *dead-ball out* for the opponent button).

## 5 · Known gaps (honest list)

- Live opponent mode doesn't track the opponent's base runners, so you choose the fence-HR runs (Solo … Grand slam).
- Quick Score cannot record an umpire-allowed over-limit opponent HR; use live mode with **Umpire allowed it anyway**.
- SPN's “wrong batter on deck → the man gets first only” is not modelled.
- v0.4 games cannot be continued in v0.5 (read-only by design).
- Not yet tested on real phones or with screen readers. Measured here: no horizontal overflow at 360 px with 200 % text on setup, scoring, Review and the opponent half.
- The production bundle is ~500 kB (154 kB gzipped) because it carries the frozen v0.3 and v0.4 engines for read-only games.

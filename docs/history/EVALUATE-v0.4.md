# Evaluate Diamond Ledger v0.4 — step by step

About 30–40 minutes for the full script. Each scenario lists what to tap and what you should see. Note anything that looks wrong with the scenario letter (e.g. “C3: HR(F) not gray”) — that makes the v0.5 pass fast.

## 0 · Protect your v0.3 game first (2 min)

1. Open the **v0.3** app where you normally use it and tap **JSON backup** (and Stats CSV if you want). Keep the file.
2. Do **not** clear browser/site data. v0.4 never writes the v0.3 storage, but a backup is still the safety net.
3. Unzip `slowpitch-scorekeeper-v0.4.zip` into its **own folder** next to the v0.3 folder. Don’t copy it over v0.3 or into an existing Git working tree.

## 1 · Install and run (Node 22.13+, 5 min)

```sh
cd slowpitch-scorekeeper-v0.4
npm install
npm test             # expect: 125 pass (85 frozen v0.3 + 40 v0.4)
npm run typecheck    # expect: no output, exit 0
npm run build        # expect: dist/ with sw.js
npm run dev          # for scenarios A–L
```

- **Same origin = see your old game.** Browsers keep storage per scheme + host + port. If you ran v0.3 with `npm run dev` at `http://localhost:5173`, stop the v0.3 server and run v0.4 on that same address; v0.4 will show *“Previous-version game found”*. On another port it won’t see it — that is not data loss; use **Restore / open JSON backup** with your v0.3 file instead (it opens read‑only).
- Here the typecheck and build were run with the tool versions available in the build environment (TypeScript 5.8.3, Vite 7.3.5, React 19 typings). `package.json` keeps your pinned versions (React 18.3.1, TypeScript 5.9.3, Vite 7.2.2), so your `npm install` + `npm test` / `typecheck` / `build` is the confirming run. Commit the `package-lock.json` npm generates.

## 2 · Scripted scenarios

### A · Confirm Game (league profile → immutable snapshot)
1. Enter an opponent, set a few batters’ **Category** to M‑rule / F‑rule (only used if coed is on), tap **Next · confirm league rules**.
2. Pick **MLS Scarb Sat**. Each rule shows a status chip (confirmed / proposed / unconfirmed) you can change.
3. Expect **Start game** disabled with *“Choose whether ROE is enabled…”*. Tap **ROE OFF**. Start enables.
4. Read the fence preview (“Each team may hit 2 credited fence HRs… at most 1 above…”). Expect the snapshot box to show two fingerprints and **CUSTOM** stats (global “allow errors for RBI” is ON). Tap **Start game**.

### B · Scoring screen and inline causes
1. Expect: neutral slate/white screen, **OUTS 0/3**, **RUNS THIS HALF**, **RUN CAP**, a Fence HR row (*Us 0 / Opp 0 · INITIAL ALLOWANCE*), the diamond beside **NOW / ON DECK / IN HOLE**.
2. **ROE** is gray with 🔒 *“Not enabled this game”*; **More → Why unavailable?** explains.
3. Tap **1B → Save single**. Then **2B**: the runner row shows **Cause: On hit · proposed** (dashed) / On throw / On error, and Save is blocked with *“Choose cause: …”*.
4. Tap **Confirm proposed causes** (or tap a chip). Change the runner to **Home** and pick **On throw** → an **RBI YES** chip appears with *“Custom policy: extra throw/error run RBI‑eligible”*. Save.
5. Footer always reads *Crossed · Credited · +outs · RBI* from the real engine.

### C · Fence budget (MLS 2+1)
1. Hit **HR(F)** twice (Save each). Expect HR(F) gray, row amber **WAIT FOR OPPONENT**; **Why?** explains both teams must reach 2.
2. Expect **HR(I)**, hits, outs, BB all still enabled.
3. **More → Over‑limit fence ball / umpire ruling**: Save stays blocked until you type the umpire’s decision and pick a count effect. Pick *Unresolved*, set real destinations, Save. Expect Stats to show the batter’s AB/H/TB with “…” (pending) and AVG “pend.”, and the fence row **NEEDS REVIEW**.

### D · End of half
1. Record outs until 3. Expect a large **Half complete — 3 outs** panel over a gray, untappable grid, with **Confirm End Half** and **Undo latest action unit**. Nothing advances until you confirm.

### E · Opponent half, unknown fence count, reconciliation
1. Quick Score: enter runs. Expect **Record final half** disabled until you choose a fence count: **0 (confirmed none)**, a number (≤ runs), or **Not recorded**. Choose **Not recorded**, save → overlay shows **OUTS UNTRACKED**. Confirm End Half.
2. Expect HR(F) **NEEDS REVIEW** (unknown is not zero) while other buttons work.
3. **Game ⋯ → Fence counts**: enter the count and a source → **Reconcile count**. HR(F) status recomputes. Undo it from the Scorebook to see it return to unknown.
4. Optional: next opponent half tap **Track live instead** → **+Fence HR** adds no run; End Half refuses if fence HRs exceed runs.

### F · LDP
1. With runners on (e.g. 1B and 3B) and < 2 outs, tap **LDP**. Expect a chooser: *runner: retouch appeal at source base* / *tagged advancing*. Pick one, Save → exactly two outs.
2. With one out: R3 tags and goes Home, choose R1’s appeal as the third out → you must answer timing; *Before out* credits the run and RBI (LDP is not a blanket no‑RBI).

### G · Lineup: substitutes and absences
1. **Manage lineup / substitutes** → **Replace** a future slot with a bench player. Expect runners on base unchanged and earlier stats untouched; a player on base can’t be put into a slot.
2. **Unavailable** on the NOW slot (reason “late”). Expect **no out added**; the strip shows **ABSENT**; a yellow card asks for the umpire’s ruling (MLS absence policy is unconfirmed). Record the skip → cursor moves, no PA/AB/out.
3. To try auto‑out: start a game with absence *Auto‑out* (once or each turn) → **Confirm absent‑slot auto‑out (+1 OUT)**; player PA/AB shows pending unless you chose team‑only.

### H · Coed walks
1. New game (Generic profile), alternate M‑rule / F‑rule categories, tick **Coed walk rule enabled** (trigger *M before next F*, outs 0/1/2).
2. Walk the M batter: Review shows **Dead‑ball award: two bases (BB2)** and three saves: **BB2 + [F] takes walk**, **BB2 + [F] bats**, **BB2 only · decides later**.
3. **BB2 + takes walk** saves both plate appearances as one unit (cursor moves twice) and one Undo removes both. **BB2 + bats** records her choice with no PA for her yet.
4. Undo, then try **BB2 only · decides later**: a **Coed option pending** card stays (it survives reload) until she takes the walk, bats, or the option expires (her turn starts, the half ends, or her slot is substituted / marked unavailable).

### I · Game control
1. **Game ⋯ → Umpire called last inning** → next/current, open or capped, reason → the header says FINAL INNING / UMPIRE‑CALLED LAST, walk‑off logic follows it.
2. Timer: only if you set minutes at Confirm Game. Start/pause/adjust (reason required). At zero you get *“Time reached — umpire decision required”*; nothing ends by itself.
3. Mercy (MLS 12 after 5): a home team trailing by 12 after the top of 5 still gets its bottom; the **End Game — mercy** offer appears only when eligible.
4. **End Game** (time/umpire): choose **Keep actual** or **Revert to last completed inning** (official score and official stats both revert). Reopen from the Final card or Scorebook.

### J · Scorebook, undo, exports
1. **Scorebook**: plain sentences grouped by half; only the newest entry has **Undo** (End Game says **Reopen**); older say **Undo later first**. Undone entries stay, struck through.
2. Pending credit cards here: enter AB/H/TB with a basis → **Resolve credit** (bases/outs/score unchanged; undoable).
3. Exports: **Strict stats CSV** is refused with a named reason while credit is pending; **Provisional** downloads marked *INCOMPLETE* with blank pending cells; Activity, Play‑by‑play, Innings, Raw JSON.

### K · SNL and “=” leagues
1. New game with **Sunday Nigh Lights (SNL)**: Fence row *No fence (N/A)*, HR(F) gray *No fence · N/A* (never “0 allowed”), HR(I) available, Quick Score has no fence count.
2. **Other league “match‑and (=)”**: HR(F) gray *unconfirmed*; use the umpire ruling or **Umpire‑confirmed legal fence HR** (needs the umpire’s words).

### L · Old game safety
1. On the same origin as v0.3: Setup shows **Previous‑version game found** → **View read‑only** (original stats, original CSV/JSON downloads).
2. Start the **v0.3** build again at its address: it still opens its game (its database was never upgraded).

### M · Offline / PWA (production build)
```sh
npm run build && npm run preview     # http://localhost:4173
```
Wait for **✓ Offline shell cached**, turn on airplane mode / DevTools Offline, reload: the saved game renders. HTTPS or localhost only.

## 3 · Optional automated browser run

```sh
npm install --no-save playwright && npx playwright install chromium
npm run build && npm run preview &          # keep it running on :4173
LEGACY_JSON=tests/fixtures/legacy-v03-schema2.json SHOTS=browser-evidence npm run test:browser
```
Expect `29/29 browser checks passed` and screenshots in `browser-evidence/`. Use a fresh browser profile (the script seeds a fake v0.3 game into that profile’s storage).

## 4 · League decisions still needed (nothing is guessed)

| League | Please confirm |
| --- | --- |
| MLS Scarb Sat | Over‑limit fence penalty (dead‑ball out? AB?), what counts toward the 2+1 (credited HRs vs contacts; deflections), scope (game vs inning), whether a legal HR counts all runs at the half cap / on a walk‑off, ROE on/off, extra error‑RBI on/off, absent batter (skip / auto‑out, once or each turn, AB/PA attribution), re‑entry, coed specifics (if any), innings & cap, time limit & expiry, mercy home‑turn details, called‑game score (actual vs revert). |
| SNL | Innings & cap, ROE, extra error‑RBI, absence, re‑entry, coed, time, mercy, called‑game score. |
| “match‑and (=)” | Expected answers at 0/0, 1/0, N/(N−1), N/N, (N+1)/N; initial allowance?; who may start the next pair?; penalty. |
| Coed (your local rule) | Trigger (M right before next F vs any M), outs at which F may take the walk, intentional‑walk applicability, whether an intervening absent turn cancels the option, whether a substitute inherits it. |

Mark confirmed answers on Confirm Game and use **Save these rules as a profile version** — new games then start from them; existing games keep their own snapshot.

## 5 · Known limits in this build

No combined “runs + fence HR” opponent form (use +Run and +Fence HR); no category‑order / minimum‑player enforcement for substitutions; coed option expires (never transfers) after a substitution; “open” last inning applies to both teams; LDP can’t be scored as SF; timer clock‑jump detection is within a session only. Interference, obstruction, missed‑base appeals, courtesy runners, redo, extras and cloud sync remain out of scope. Not tested on a real phone, iOS Safari or with a screen reader.

## 6 · Roll back

Export v0.4 JSON first, close all scorekeeper tabs, and run the v0.3 build at its original address — its game is untouched. Never clear site data or a whole database to switch versions.

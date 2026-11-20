# Field test plan — PLANNED / NOT RUN

No phone/browser engine was available in this build environment. This checklist is acceptance work for the recipient, not claimed evidence. Use fictional data. Install dependencies and pass typecheck/tests/build first. Test on a narrow phone viewport, touch device, and desktop; production offline checks require HTTPS or localhost.

## Batting / proposal safety

- Start default 7/5/3 away with opponent Owls and the ten fictional demo players. Empty-base Mike 1B should take one tap, put Mike on first and advance batting order.
- Giovanni 1B must open confirmation for Giovanni **and Mike**. Cancel: score, stats, bases, log length and batter remain unchanged.
- Reopen and change Mike from proposed second to third. Confirm: identity Mike #12 is on third and Giovanni #24 on first. Try sending both to first; reject without mutation.
- Exercise FC and ground ROE. Both count AB, not H. FC on empty bases is gray; with only R2, confirm a non-force tag at third or a failed attempt with all safe. The proposed FC explanation can be confirmed without mandatory typing.
- Routine R3 SF: SF button then Confirm, no RBI-toggle trip; SF=1, AB=0, RBI=1 and OBP includes SF. Repeat rare legal R2/R1 tag-up scores and optional outfield line catch; SF is gray with empty bases / two outs. No credited run means no SF.
- HR, including bases empty, must confirm. Check proposed fixed eligible RBIs, leading-first crossing order and cap credits. At four half-runs, a four-crossing HR must credit only one R/RBI, never all four.
- Lead-off double, next FC: non-force tag valid; FORCE gray. R1 plus triple: FORCE gray, initial TAG out at home also prevents triple credit; lower hit credit and attribute safe extra advance to throw. Double tagged trying third remains double on the batted ball.
- BB on all base occupancies: exact forced one-base awards, unforced runners hold, no existing-runner outs/extra scoring. HR has no arbitrary out or RBI exclusion.
- GIDP with R1 and 0/1 outs: two-tap conventional runner-force then batter out, no RBI. Reverse out order requires TAG. Generic loaded Ground out, batter first then R2 tag at3 is also reverse GIDP/no RBI. R2 without R1 tag DP is OTHER DP. Generic FC/Ground out force-DP RBI boxes must automatically clear and gray; a non-force tag DP retains the scorer RBI option.
- Catch second, R3 score before R2 tag-up appeal third: allow earlier R3. Catch second, R2 score before R3 appeal third: following R2 is nullified, timing option gray. With two starting outs, Caught out is one tap with no postcatch advances.
- Two outs with a batter-before-first third out and a home crossing: no R/RBI. A forced third out is also zero runs. A tag third out must require the scorer to identify the out and expressly select prior crossings. Unresolved timing must block confirmation.
- A between-play tag out removes only that runner and does not advance the batting index.
- In a deliberately shortened four-player lineup, A/B/C walk and D flies out with all runners held. A is still on third; the next PA must reject unchanged, not score/duplicate A. Resolve only by a legitimately recorded runner out or ending the half with a reason; substitutions/skips are deferred.
- Begin a large JSON import and immediately try scoring while its asynchronous file read is pending. The import owns the operation lock before the read, so scoring cannot enter. If another tab saves during the read, import must recheck stale authority and not replace the current game. A rejected/cancelled import must never unlock another operation.
- Rapidly double-tap an empty-base outcome, Confirm Play and End Half. Only one event per accepted action. With a pending modal, a changed local version must reject stale confirmation.

## Opponent / inning flow

- QuickScore default: record two final runs; outs display UNTRACKED, not 3. Half stays open until Confirm End. Zero final runs is valid. Negative or six runs at the default cap is rejected. Duplicate final score/end is not accepted.
- Fresh opponent half: select Live, record +Run/+Out. Third out and fifth run stop new entries, but do not advance. Fourth out and sixth run remain impossible. Ending before stop requires a reason.
- Complete seven innings as away and as home. Home leading after top seven has no final bottom. Bottom seven home-leading crossing stops at a walk-off pending confirmation. A tied final bottom ends a tie, without extra innings.
- Repeat with open last: scoring beyond five is allowed only in the last inning, three outs still stop it. Verify QuickScore and Live separately.

## Undo / persistence / multiple tabs

- Undo a hit: restore bases, batter and stats. Original history remains, undo adds an event, version rises. Reusing an undone ID or old version is rejected.
- Undo End Half, then QuickScore: restore the prior half and then untracked zero-run state.
- Load a genuine v0.1 schema1 backup: read-only legacy banner, unchanged AB and original CSV/JSON exports. Backup before starting a new strict game; confirm the same stored slot can then save schema2. Unknown/mismatched schemas must reject without overwrite.
- Refresh after Saved: complete frozen setup/log replay resumes exactly. Close/reopen the same origin/profile.
- Two tabs load the same revision. Score in both: exactly one saved write wins; losing tab visibly read-only, no overwrite. Backup unsaved state before reloading the loser. Repeat starting a new game in one tab while the other has an active game.
- Simulate a quota/save failure. NOT SAVED must appear; in-memory score can be exported; no false saved badge. Retry after recovery. Corrupt stored backup must not be silently overwritten.

## Production offline / updates

- First online production visit: wait for **Offline shell cached**. Only then disable network and reload. UI, icons, scoring and saved game must resume. A first-ever offline visit is not supported.
- Interrupt install / omit an asset: app must not falsely claim offline-ready.
- Deploy/build a changed shell while scoring in an open tab. Existing worker must not be forcibly replaced and the page must not auto-reload. Update notice should advise backup and closing all scorer tabs.
- Close all tabs and reopen online between games, then recheck offline readiness and saved game replay.

## Export / ergonomics

- Export CSV and JSON before new game. Parse CSV with names containing commas, quotes, line breaks and leading formula characters; cells must remain text, not formulas. Team R must equal our credited score. Undo must reconcile exports.
- Import valid JSON to a fresh browser slot; corrupt/duplicate/negative/invalid history must reject without changing current game.
- Check 320/375/390px widths, sunlight readability, minimum touch targets, keyboard focus trap in dialogs, no unreachable confirmation controls, horizontal score/stats scrolling, screen-reader labels, and display under home-screen install.

Record browser/OS/device, build commit, scenario and actual outcome before marking any item passed.

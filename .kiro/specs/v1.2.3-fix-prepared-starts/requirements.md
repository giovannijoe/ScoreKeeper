# Prepared game starts in v1.2.3

| Issue | Scope of this fix |
| --- | --- |
| [#94](https://github.com/giovannijoe/ScoreKeeper/issues/94) | One saved game per prepared start, including Retry save, reconnect and refusal. |
| [#96](https://github.com/giovannijoe/ScoreKeeper/issues/96) | Preserve a provisional start until the team accepts it or the scorer resolves it. Qualify start controls by sign-in and keep role changes recoverable. |
| [#60](https://github.com/giovannijoe/ScoreKeeper/issues/60) | Restore a selected draft only for an account that can open its scheduled game. Keep the notice free of private details. |
| [#95](https://github.com/giovannijoe/ScoreKeeper/issues/95) | Keep Quick Game unpinned after reload and each abandoned draft reachable from the schedule. |
| [#89](https://github.com/giovannijoe/ScoreKeeper/issues/89) | Keep the selected conflict history when a game is downloaded or published again. |
| [#48](https://github.com/giovannijoe/ScoreKeeper/issues/48), NEW-4 | Check discard status on cloud open and record device removal before deleting the copy. |

The WP2 audit reproduced an independent upload when a scheduled start was delayed, refused or missing its team marker. A server constraint on the plan alone cannot prevent an unrelated game creation.

## Acceptance

1. **Save together** (#94, D-78, D-81). Save the game and its account, team and plan IDs together before sync. A failed first save leaves no uploadable game. Retry uses the original ID. A stale tab cannot create a second local start for the same plan.
2. **Link before upload** (#94, #96, D-78, D-81). After restart, a lost response or a failed team write, an unchanged plan has exactly one cloud game with the original ID and all its plays. A changed or cancelled plan has no new cloud game. A late response after another device wins leaves only the winner in the cloud and the local history in C6.
3. **Keep recovery available** (#94, #96, D-26, D-81). A refusal survives restart and removal of the card. An authorized scorer can retry the link or confirm sharing the game separately. Pending or refused games never show Cloud Saved. Existing device-only and guest starts stay local.
4. **Restore the selected setup** (#60, #95, D-82). Reload with two saved drafts and recover the one selected with its lineup. Reload after Quick Game and show an empty opponent and no pinned game. Both drafts remain reachable through their schedule entries.
5. **Keep setup private** (#60, D-76, D-82). On team removal, hide prepared fields and show a generic notice for the originating account. Clear the notice and fields on sign-out or a switch to another account, including on the same mounted page.
6. **Preserve the selected conflict** (#89, D-36, D-78). Download and Keep my game use the same full history after a take-over. Identical IDs with changed configuration, timestamps or play actions fail the continuation check. Verify the published history before changing old copies or resolving that conflict. A failure leaves the selection available for retry and other saved histories remain available.
7. **Honor discard and device removal** (#48, NEW-4, D-25, D-78). A team discard blocks ordinary open and re-download before the next poll, including during a download. An interruption after deleting a local copy leaves its hide mark. Failed deletion keeps the local bytes. An in-flight download checks the mark before installing anything.
8. **Qualify starts by sign-in** (#96, D-81). A cached Scorer role from another sign-in cannot open prepared Setup or start a cloud game. One live role check enables starts after a reload or prolonged outage in the same sign-in. A removed role or a Viewer cannot start.
9. **Recover after role changes** (#96, D-76, D-81). A Viewer keeps the full device copy and can download it, with no team writes. A former member cannot read or export it, and its bytes stay on the device. When the server confirms scoring access again, retry a start paused by the Viewer role with the original plan and game IDs.

## D-84 compliance

| Principle | Acceptance | Design | Verification |
| --- | --- | --- | --- |
| Cloud-first, offline resilient | 1, 2, 6–9 | [Storage and sync](design.md#storage-and-sync), [conflict recovery](design.md#conflict-recovery), [disposition](design.md#discard-and-device-removal) and [start access](design.md#sign-in-and-role-recovery) | [1, 2, 5–7](tasks.md#implementation) |
| One entity, one consistent experience | 1–9 | [The same game across screens](design.md#interaction), [selection](design.md#setup-restoration), [conflict recovery](design.md#conflict-recovery), [disposition](design.md#discard-and-device-removal) and [start access](design.md#sign-in-and-role-recovery) | [2–7](tasks.md#implementation) |
| Minimum user intervention | 2–9 | [Automatic retry and explicit sharing](design.md#interaction), [restoration](design.md#setup-restoration), [conflict recovery](design.md#conflict-recovery), [device removal](design.md#discard-and-device-removal) and [role recovery](design.md#sign-in-and-role-recovery) | [2–7](tasks.md#implementation) |

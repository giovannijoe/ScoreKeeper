# Slowpitch Rules & Official Scoring for a Canadian Coed Scorekeeping App (SPN, NSA, USA Softball, USSSA, MLB 9.x)

Research date: 2026-11-20. Rulebook editions read: SPN 2025, NSA Canada 2023 (the newest NSA PDF I could reach), USA Softball 2025, USSSA 2025, MLB Official Baseball Rules 2025. Each quote is one short phrase per source. Everything else is paraphrased. **[inference]** marks my own reasoning where no rule says it outright.

## Executive Summary

- **The coed walk rule differs by rulebook, so the app needs a setting for it.** In all four codes the walked male goes to second.
  - SPN: the female must always bat.
  - USA Softball: the female must bat unless there are two outs.
  - NSA and USSSA: the female can always choose to bat or walk.
- **Scoring the female's elected walk: NOT FOUND.** No rulebook or stats vendor I could reach addresses it.
- **Sacrifice fly with another runner out:** MLB 9.08(d) and 9.04 still credit a sacrifice fly and an RBI, as long as the run counts.
- **Third-out timing:** every code treats both a runner tagged out advancing and a runner doubled off or appealed for leaving early on a caught fly as a *time play*. The run counts if it scored first.
  - The softball-only exception is a runner out for leaving early **on a pitch**. If that is the third out, no runs score.
- **Strikeouts and walks:** in SPN, NSA, USSSA and USA Softball coed, the ball is dead after every ball or strike that isn't hit, and there is no stealing. A strikeout never moves runners.
- **Home run limits:** SPN uses a hard cap. NSA uses "5 and one up." Over-limit over-the-fence home runs are outs.

Overall confidence: **HIGH** for the playing rules, which are quoted from the primary rulebooks. **LOW / NOT FOUND** for how to score the female's elected walk.

---

## Q1. Coed walk rule

**Short answer**

| Code | Male's award | Female's choice | Exceptions |
|---|---|---|---|
| **SPN** | 1st and 2nd if a female follows him | **None: she must bat** | If the wrong batter is on deck, the male gets 1st only |
| **NSA** (5&5, 6&4, 7&3) | 1st and 2nd | Bat or walk; she must declare it right after ball four and can't change it | None tied to outs |
| **USA Softball** | Two bases | She bats | **With two outs** she may choose to walk or bat |
| **USSSA** (Mixed) | 1st and 2nd | Bat or walk | Her walk is not treated as an intentional walk when timing appeals |

**Evidence**

- **SPN Rule 10 Sec. 3.** A walked male gets 1st; if a female follows him he gets 1st and 2nd, and "The female MUST bat." If an incorrect batter is standing on deck, the male goes to first only. Rule 3 Sec. 54 (intentional walk) points coed users to Rule 10 Sec. 3. [SPN 2025](https://www.missionslopitch.com/downloads/2025_SPN_RULEBOOK%20for%20web.pdf). Confidence: **HIGH**.
- **NSA Rule 7 Sec. 1 (5&5 coed), Rule 7 Sec. 2 (6&4), Rule 7 Sec. 2(b) (7&3).** On any walk, intentional or not, the male is awarded first and second. The following female may bat or walk, must tell the plate umpire right after ball four, and can't change her choice. [NSA 2023](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf). An NSA league in Alberta confirms the 7&3 wording. [Langdon Softball, secondary](https://www.langdondiamonds.ca/page/show/8932018-adult-langdon-softball). Confidence: **HIGH**.
- **USA Softball Rule 8 Sec. 1 (batter awarded first on four balls), Coed effect.**
  - A walk to a male is a two-base award, and the next batter, a female, bats.
  - The ball is dead.
  - A male who goes to second without touching first is out on a proper appeal.
  - **Exception:** with two outs the female may walk or bat. If she walks and passes the male while advancing, no out is called.
  - [USA Softball 2025](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf). Confidence: **HIGH** on the content; **MEDIUM** on the sub-article letter, because the PDF text is garbled. A 2010 umpire-forum post cites it as "Rule 8, section 1, c-3".
- **USSSA Rule 14 Sec. 4 (Mixed).** A male who gets a base on balls or an intentional walk is awarded first and second, and the next female may walk or bat. Her walk is "not considered an intentional walk" for appeal purposes. [USSSA 2025](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf). Confidence: **HIGH**.
  - **App-relevant note:** USSSA 2025 starts every batter at 0-0. Three balls is a walk and two strikes is an out (Rule 3 "Batter"; Rule 7 Sec. 3).

**(a) How other runners move: forced only**

- **NSA Rule 8 Sec. 1(j):** on a walk, runners advance only if forced. [NSA](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf)
- **USA Softball Rule 8 Sec. 1 (slow pitch effect):** the ball is dead and runners may not advance unless forced. [USA Softball](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf)
- A league rule sheet (secondary) states the same "advance only if forced" rule for the coed walk. [Co-Ed Slow Pitch Rules](https://d2jqoimos5um40.cloudfront.net/site_1172/10be0e.pdf)
- **[inference]** None of the codes spells out how forces chain on the two-base award. The consistent reading is that the male takes 1st and then 2nd, and any runner who would share a base with him moves up one base. Examples:
  - Runner on 1st only: that runner goes to 3rd.
  - Runner on 2nd only: goes to 3rd.
  - Runner on 3rd only: stays.
  - Bases loaded: two runs score.

  Confidence: **MEDIUM**.

**(b) Does she have the option?** See the table above. Confidence: **HIGH**.

**(c) Exceptions**

- **Two outs:** this matters only under USA Softball, where it creates the option. A US league sheet copies the same two-out-only option. [CCSA 2025, secondary](https://media.hometeamsonline.com/photos/softball/CONNECTEDCITIESSOFTB/Rule_Book_2025_CCSA.pdf)
- **Different two-out NSA rule:** NSA Rule 4 Sec. 4 is about a vacant lineup spot, not the coed walk. With two outs, the defence can't walk the batter before the vacant spot to reach the "automatic out." If they do, the automatic out is waived. [NSA](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf)
- **"Male is the last batter of the half": NOT FOUND.** No code has a special case. **[inference]** A walk can't itself end a half-inning, so the next female always comes up in the same half.
- **Local leagues vary.**
  - Peterborough (Ontario) says the female must bat. [PSPA, secondary](https://sites.google.com/view/slopitchptbo/about/coed-rules)
  - Some 7/3 leagues give the male second base only when a woman follows him. [CoRec 7/3 rules, secondary](https://cdn2.sportngin.com/attachments/document/47c4-1827019/CoRec_Rules.pdf)

**(d) How to score the female's elected walk: NOT FOUND (no official guidance)**

Where I looked:
- NSA: has no official-scoring chapter.
- SPN: has no statistics rules.
- USA Softball Rule 11: says a base on balls is not a time at bat, but doesn't cover a walk taken by option. [USA Softball](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf)
- USSSA Rule 14 Sec. 4: covers only appeal timing.
- GameChanger help and scorekeeping course: lists sac fly, "Runner Left Early" and similar topics, but nothing on coed walks. [GameChanger](https://help.gc.com/hc/en-us/categories/31516317090829-Scorekeeping)
- Web searches for iScore or league stats guidance: nothing found.

Closest official analogy:
- **MLB 9.14(a)** scores a base on balls when first base is awarded for four balls.
- **MLB 9.14(d)** scores an intentional base on balls when the defensive manager declares the walk.
- The female's walk is neither: it is chosen by the offence with no pitches thrown. [MLB OBR 2025](https://cbsaumpires.com/wp-content/uploads/2025/04/2025-MLB-Rule-Book.pdf)

**[inference]** Recommendation:
- Record it as a plate appearance with **0 AB**.
- Store it as a walk-type result: BB credited to the batter and charged to the pitcher, with a separate tag such as "coed option walk."
- Leagues can then include or exclude it from BB and OBP.
- Charging an AB would be wrong: every code treats an awarded walk as no time at bat.

Confidence: **LOW**, because no source covers it.

**If she chooses to bat, is the male's award still two bases?** Yes.
- NSA and USSSA give him first and second *before* she makes her choice.
- USA Softball's two-base award stands whether she bats or not.

[NSA](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf), [USSSA](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf). Confidence: **HIGH**.

**Scoring the male's extra base: NOT FOUND.** **[inference]** Record a BB for him plus an "awarded base (coed rule)" advance. It is not a stolen base or a hit.

---

## Q2. Sacrifice fly when another runner is put out on the same play

**Short answer:** Yes, under MLB rules. In all three cases (runner tagged out advancing, doubled off at first, or out on an appeal for leaving early), the batter gets a sacrifice fly (no AB) and an RBI. Two conditions:
- There were fewer than two outs before the pitch.
- The run actually counts (see Q3).

**Evidence**

- **MLB 9.08(d):** score a sacrifice fly when, before two are out, a fly ball handled by an **outfielder, or an infielder running in the outfield**, is caught and a runner scores after the catch. The rule has no exclusion for another runner being put out. [MLB OBR 2025](https://cbsaumpires.com/wp-content/uploads/2025/04/2025-MLB-Rule-Book.pdf). Confidence: **HIGH**.
- **Corroboration:** Wikipedia says the sacrifice fly is "credited even if another runner is put out", so long as the run scores. [Wikipedia: Sacrifice fly](https://en.wikipedia.org/wiki/Sacrifice_fly). Another wiki says the same for a runner put out on appeal for failing to tag up, as long as the run scores before the third out. [Baseball Wiki](https://baseball.fandom.com/wiki/Sacrifice_fly) (tertiary). Confidence: **HIGH**.
- **MLB 9.04(a)(1)** credits an RBI for runs scoring on a sacrifice fly. **MLB 9.04(b)** removes the RBI only on a force or reverse-force double play. A fly-out double play is neither. [MLB OBR 2025](https://cbsaumpires.com/wp-content/uploads/2025/04/2025-MLB-Rule-Book.pdf). Confidence: **HIGH**.
- **USA Softball Rule 11 Sec. 1:** no time at bat when the player "hits a sacrifice fly that scores a runner". Rule 11 Sec. 4 includes the sacrifice fly in RBIs. [USA Softball 2025](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf). Confidence: **HIGH**.
- **USSSA Rule 3 definition:** a sacrifice fly is any caught **fair** fly ball that lets a runner score after the catch. [USSSA 2025](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf). Confidence: **HIGH**.
- **SPN Rule 3 (definitions, Sec. 84):** the extracted text is merged with the "Retouch" entry. It defines a sacrifice fly as any caught fly ball that lets a runner *advance* after the catch. That is looser than MLB's "scores," and SPN has no scoring chapter. [SPN 2025](https://www.missionslopitch.com/downloads/2025_SPN_RULEBOOK%20for%20web.pdf). Confidence: **MEDIUM**, because the definition number is uncertain.
- **NSA:** no sacrifice-fly or official-scoring rule. **NOT FOUND.**

**Does an infielder catch vs. an outfielder catch matter?**

- **MLB: yes.** An ordinary infielder catch is not a sacrifice fly. **[inference]** It is scored as an at-bat, but the RBI still stands, because 9.04(a)(1) also credits an RBI on an "infield out."
- **USA Softball:** in the readable part of the definition, the dropped-ball branch says "by any fielder," and Rule 11 has no outfielder requirement. Confidence: **MEDIUM**. The opening clause of the definition is garbled in the PDF, so verify it against a printed book.
- **USSSA and SPN:** no fielder-position requirement. USSSA requires a fair ball; MLB also allows foul. Confidence: **HIGH** for USSSA, **MEDIUM** for SPN.

---

## Q3. Third-out timing on the same play (runners on 1st & 3rd; the out on R1 is the third out)

**Short answer:** In both (a) and (b) **the run counts if R3 touched home or the scoring line before the out**. Neither is a force out.
- (a) R1 tagged or thrown out advancing: time play.
- (b) R1 doubled off, or out on appeal for leaving early on the caught fly: also a time play in MLB, USA Softball, NSA, SPN and USSSA.

The softball difference you remembered applies to a runner out for leaving early **on a pitch**, which is a slowpitch out on its own. If that is the third out, **no** run scores.

**Evidence**

- **MLB 5.08(a):** a run doesn't score on the third out only when that out is made:
  - by the batter-runner before reaching first,
  - by a force, or
  - by a preceding runner who missed a base.

  The 5.08 approved ruling covers exactly this play: one out, runners on 3rd and 1st, fly out, R3 tags and scores, R1 is thrown out returning to first for the third out. R3's run counts because he scored before the throw reached first: "It was not a force play." [MLB OBR 2025](https://cbsaumpires.com/wp-content/uploads/2025/04/2025-MLB-Rule-Book.pdf). Confidence: **HIGH**.
- **MLB 5.09(c)(1)** treats failure to retouch after a catch as an appeal out. **5.09(d)** stops only *following* runners from scoring. R1 is behind R3, so R3 is not affected. [MLB OBR 2025](https://cbsaumpires.com/wp-content/uploads/2025/04/2025-MLB-Rule-Book.pdf). Confidence: **HIGH**.
- **USA Softball Rule 5 Sec. 5:** no run on a third out made by:
  - the batter-runner before first,
  - a force,
  - a tag or live-ball appeal *before the lead runner touches home*, or
  - a preceding runner out on appeal.

  Rules Supplement "Appeals," para. K, and RS #43 add that an appeal on a runner leaving early on a caught fly is a "time play, not a force". Runs scored before the appeal count. [USA Softball 2025](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf). A blog quoting the older ASA Rules Supplement #43 says the same. [BellaOnline, secondary](https://www.bellaonline.com/ArticlesP/art63459.asp). Confidence: **HIGH**.
- **NSA Rule 5 Sec. 5:** no run on a third out by the batter before first, a force, a runner leaving early *on a pitched ball*, or an appeal at first on the batter-runner. **Rule 8 Sec. 4(f):** a runner declared out for leaving early on a caught fly does not affect *succeeding* runners, except on the third out. [NSA 2023](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf). **[inference]** R3 is the preceding runner, so the run counts if it scored before the out. Confidence: **HIGH** on the rule text, **MEDIUM** on applying it (NSA has no worked example).
- **SPN Rule 4 Sec. 7:** no run on a third out by the batter-runner before first, any force, leaving too soon *on a pitched ball*, or a preceding runner missing a base. **Rule 8 Sec. 5 V(5):** in an appeal that isn't a force, runners ahead of the appealed runner who legally touch the scoring line before the third appealed out count. [SPN 2025](https://www.missionslopitch.com/downloads/2025_SPN_RULEBOOK%20for%20web.pdf). Confidence: **HIGH**.
- **USSSA Rule 4 Sec. 6** has the same no-run list as SPN, including leaving early on a pitched ball. **Rule 8 Sec. 6** says runners ahead of an appealed runner who touch home before the third appealed out is completed count. [USSSA 2025](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf). Umpire-forum replies apply this to the same play and say the run counts. [SoftballFans, secondary](https://forums.softballfans.com/index.php?threads/3rd-out-by-appeal-does-run-count.1370865/). Confidence: **HIGH**.

**App logic [inference from the above]:** record the order of "run scored" and "out recorded" within the play.
- The run counts if it was recorded before the third out.
- Exceptions where the run never counts:
  - the third out is a force, including an appeal for missing a base the runner was forced to;
  - the batter-runner is out before first;
  - a runner is out for leaving early on the pitch;
  - a preceding runner is out for a missed base.

---

## Q4. Dead ball on strikeouts and walks; leaving early

**Short answer:** Yes, under SPN, NSA, USSSA and USA Softball coed. The ball is dead on every pitch that isn't hit, including a third strike and ball four. Stealing isn't allowed, and leaving the base before the pitch reaches or passes the plate, bounces or is hit makes the runner out. On a walk, runners move only if forced. A strikeout never moves runners. The only caveat is that **USA Softball allows stealing in some non-coed adult slow pitch**; coed does not allow it.

**Evidence**

- **SPN**
  - Rule 9 Sec. 3 D: the ball is dead after each called ball or strike, and runners may not advance.
  - Rule 7 Sec. 3 N: three strikes means the ball is dead, the batter is out, and runners may not advance.
  - Rule 8 Sec. 11: runners may not advance on a pitch that isn't hit. Leaving before the pitch bounces in front of, reaches or passes the plate, or is batted means "No Pitch" and the runner is out.
  - Rule 8 Sec. 5 R: leading off means the ball is dead and the runner is out.
  - [SPN 2025](https://www.missionslopitch.com/downloads/2025_SPN_RULEBOOK%20for%20web.pdf). Confidence: **HIGH**.
- **NSA**
  - Rule 8 Sec. 5(a): runners forced by a base on balls advance with no liability, and the ball is dead.
  - Rule 8 Sec. 1(j): runners don't advance unless forced.
  - Rule 8 Sec. 6(f): "under no circumstances" may a runner steal when a pitch isn't batted.
  - Rule 8 Sec. 8(t): leaving before the pitch reaches home plate means the ball is dead, "No Pitch," and the runner is out.
  - Rule 7 Sec. 8: a third-strike foul is dead.
  - [NSA 2023](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf). Confidence: **HIGH**.
- **USA Softball**
  - Rule 7 Sec. 4: in slow pitch without stealing, called and swinging strikes are dead balls.
  - Rule 8 Sec. 1: on a slow pitch walk, the ball is dead and runners don't advance unless forced.
  - Rule 8 Sec. 7 R: a runner who leaves before the pitch is batted, touches the ground or reaches home is out.
  - Rules Supplement #50: stealing is not legal in Coed, and the ball is dead on balls and strikes.
  - [USA Softball 2025](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf). Confidence: **HIGH**.
- **USSSA**
  - Rule 9 Sec. 3: the ball is dead after each ball and strike that isn't batted.
  - Rule 8 Sec. 11: no stealing or advancing on a pitch that isn't batted.
  - Rule 7 Sec. 3: on a walk, the batter gets first base only and the ball is dead.
  - [USSSA 2025](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf). Confidence: **HIGH**.
- **App note [inference]:** a strikeout pitch can still produce an *extra* out if a runner left early on that pitch. That is a separate out, not runner movement.

---

## Q5. Home run limits

**Short answer**

- **SPN:** fixed cap per team per game, by category, with **no one-up**. An over-the-fence HR beyond the cap means the batter is out, the ball is dead, and runners may not advance.
- **NSA:** "5 and one up." Once both teams reach 5, a team may hit another only if it doesn't put them more than one ahead. Excess HRs are outs.
- **USA Softball:** fixed caps by class. The excess HR is dead, the batter is out, and runners don't advance. One-up applies only in Men's Senior divisions.
- **USSSA:** fixed caps (per gender in Mixed B–D). In Class D and E the excess HR is an *inning-ending* out.

**Tied 2-2:**
- Under a fixed cap (SPN, USA Softball, USSSA), a team may hit two in a row to 4-2 as long as 4 is within the cap.
- Under NSA "5+1," one-up applies only after *both* teams reach 5, so 2-2 to 4-2 is legal.
- Under a "+1 from the start" league bylaw, only 3-2 is allowed. **[inference]** I found no official rulebook using +1 from zero.

**Evidence**

- **SPN**
  - Rule 7 Sec. 10A Effect: an over-the-fence HR beyond the allowance means the batter is out.
  - Rule 7 Sec. 3 M with Effect B–N: the ball is dead, the batter is out, runners may not advance.
  - STG&OR Sec. 3 L/M sets the caps (A 7, B 5, C 3, D 2, E 1, Coed Competitive 5). At no time may a team exceed its cap.
  - A ball deflected over the fence by a fielder is a four-base award and doesn't count toward the cap.
  - The book notes SPN does not require leagues to follow it.
  - [SPN 2025](https://www.missionslopitch.com/downloads/2025_SPN_RULEBOOK%20for%20web.pdf). Confidence: **HIGH**.
- **NSA**
  - Rule 5 Sec. 10(a): Five and one up. The one-up applies only after both teams reach the limit, and "no team may ever go more than one home run up".
  - Exception: if the visitors are even or one up in the bottom of the last or an extra inning, the home team may hit only one HR in that inning.
  - Rule 5 Sec. 11: each excess untouched HR is scored as an out.
  - **NOT FOUND:** NSA doesn't say what happens to runners on an excess HR.
  - [NSA 2023](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf). Confidence: **HIGH**.
- **USA Softball**
  - Rule 5 Sec. 8: limits include Coed Open 8, Coed Class C 5, Class D 3, E/Rec 1.
  - Effect: the ball is dead, the batter is out, no runners advance. Male and female HRs both count toward the coed limit.
  - In the Men's Senior one-up example, a team one behind may hit two more to go one ahead.
  - [USA Softball 2025](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf). Confidence: **HIGH**.
- **USSSA**
  - Rule 4 Sec. 8: excess HRs are outs, the ball is dead, no runners advance.
  - Mixed B 8, C 5, D 3 are per gender; Mixed E is 1.
  - Sec. 8 D/E: in Class D/E the excess HR is an inning-ending out.
  - [USSSA 2025](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf). Confidence: **HIGH**.
- **Canadian rec bylaws (secondary)**
  - St. Thomas (Ontario): a 4-HR limit, then a +1 rule once both teams reach it. [STSPA](https://stspa.ca/new-rules-for-2026-mens-womens-league/)
  - Slo-Pitch City: "5+" and "2+1" limits; over the limit is an automatic out. [SPC](https://spcity.ca/wp-content/uploads/2026/04/League-Rules.pdf)
  - CFMWS Shilo: the excess HR is an out, the ball is dead, no runs score and runners return. [CFMWS](https://cfmws.ca/CFMWS/media/Shilo/documents/PSP/Sports/2023-Com-Rec-Slo-Pitch-ByLaws.pdf)

  Confidence: **MEDIUM**, because practice varies by league.
- **App note [inference]:** model the HR rule as (limit, oneUpAfterLimit on/off, perGender on/off, excessEffect = batterOut | inningEndingOut), counting only untouched over-the-fence HRs. Four-base awards and inside-the-park HRs don't count.

---

## Q6. Terminology and scorebook notation

| Situation | Standard term(s) | Rule basis | Typical notation |
|---|---|---|---|
| Runner can't get back before the base is tagged after a caught fly or liner | **"Doubled off"** (also "doubled up"); "failed to retouch / tag up" | MLB 5.09(c)(1) | Batter: F9 or L6 plus **DP**; runner: the throw chain, e.g. **9-3**, or **L6-3 DP** |
| Runner left before the catch; out after the defence appeals | **"Left early," "left (the base) too soon," out on appeal** | MLB 5.09(c)(1); SPN Rule 3 Sec. 2; USA Softball Rule 8 Sec. 7 | Putout to the fielder who touches the base on appeal (MLB 9.09(a)(2) Comment); e.g. "F8, appeal 1-5". **No universal "LE" code found** |
| Runner thrown or tagged out trying to advance after tagging up | **"Thrown out advancing" / "tagged out"**; a **time play**, not a force | MLB 5.08 approved ruling | Throw chain, e.g. **8-2** or **8-6**, plus DP on the batter's fly |

- **Dickson Baseball Dictionary:** "double off" means to be put out before tagging up after a fly or line out, making a double play. [Baseball Almanac](https://www.baseball-almanac.com/dictionary-term.php?term=double%20off). Confidence: **HIGH**.
- **Wikipedia, "Tag up":** a runner who fails to tag up may be "doubled up/off." A runner appealed for leaving early is out on an appeal play. Doubling off is a time play. [Wikipedia](https://en.wikipedia.org/wiki/Tag_up). Confidence: **HIGH**, corroborated by MLB 5.08.
- **Notation:** a fly ball double play is written like "F9, 9-3 DP," with "F8 DP" for a fly out plus a runner doubled off. [theyawns scoring guide](https://scoring.theyawns.com/docs/at-bats/double-plays/). Standard abbreviations (DP, U, SF, FO) are listed by [Baseball Almanac](https://www.baseball-almanac.com/score2b.shtml). GameChanger labels the event "Runner Left Early." [GameChanger](https://help.gc.com/hc/en-us/categories/31516317090829-Scorekeeping). Confidence: **MEDIUM**: notation conventions vary, and the official rules don't fix symbols.

---

## Verification Summary

| Metric | Value |
|---|---|
| Total sources | 22 (5 primary rulebooks, 17 secondary or tertiary) |
| Atomic claims checked | 33; 24 supported by 2+ sources or rule text plus corroboration; 9 rest on a single primary rulebook clause |
| Removed | 0 |
| Method | Full-text search of fetched rulebook PDFs; cross-checking between codes; corroboration from forums and league sheets |

## Conclusion

The four rulebooks agree on mechanics: dead ball on balls and strikes, no stealing, time-play scoring of tag-up outs, and over-limit HRs as outs. They **diverge on the policy choices**: the coed-walk option, the two-out exception, one-up, per-gender HR limits, and USSSA's 0-0 / 3-ball / 2-strike count. The safest app design hard-codes the mechanics and exposes the policy choices as a ruleset profile (SPN, NSA, USA Softball, USSSA, custom).

For statistics, MLB 9.x is the only detailed official scoring code. Softball codes defer to it in practice or say little:
- USA Softball has a short Rule 11.
- USSSA and SPN have only definitions.
- NSA has nothing.

Applying MLB logic, a sacrifice fly plus RBI survives another runner being put out, provided the run scores before the third out. The coed "female takes the walk" plate appearance is a real gap. Store it as a distinct result type with 0 AB, defaulting to count as a BB, so leagues can reclassify it later without rewriting history.

## Limitations & Residual Risks

- **Pre-mortem:**
  - NSA may have a 2024–2026 book that changes the walk or HR wording; I only reached the 2023 PDF.
  - Your leagues' bylaws may override the governing book; SPN explicitly allows this.
  - USA Softball article letters are uncertain because of garbled PDF text.
- **SPN source:** the SPN text came from a league-hosted copy of the official 2025 book, not slo-pitch.com directly.
- **Approach:** the rulebooks were read through web-fetch text extraction, so some subsection letters (e.g., SPN Rule 3 Sec. 84) may be off by one.

## Unresolved Items

1. **NOT FOUND:** official or vendor guidance (GameChanger, iScore, any league) on scoring the female's elected walk under NSA, USSSA or USA Softball (two outs). Searched: all four rulebooks, MLB 9.14, GameChanger help, general web.
2. **NOT FOUND:** how to score the male's second base on the coed walk.
3. **NOT FOUND:** NSA's effect on runners for an excess HR, and any NSA official-scoring rules.
4. **NOT FOUND:** any special case for "male walked as the last batter of the half."
5. **PARTIAL:** whether USA Softball's sacrifice fly requires an outfielder. The readable text suggests no, but the definition is garbled.
6. **PARTIAL:** exact force-chaining of runners on the coed two-base award isn't written in any code; the logic above is inference.

## Sources

1. [NSA Canada Official Rule Book 2023](https://nsacanada.ca/wp-content/uploads/2023/03/NSA-Rule-Book-2023-reduced.pdf) - NSA Canada, 2023
2. [Slo-Pitch National Official Slo-Pitch Rules 2025](https://www.missionslopitch.com/downloads/2025_SPN_RULEBOOK%20for%20web.pdf) - SPN (league-hosted copy), 2025
3. [USA Softball 2025 Official Rules of Softball](https://www.usasoftball.com/wp-content/uploads/sites/120/2025/01/USAS-2025-Rulebook_digital67.pdf) - USA Softball, 2025
4. [USSSA 2025 Official Slow Pitch Rule Book](https://cms.usssa.net/wp-content/uploads/sites/2/2025/01/usssa-slowpitch-2025-rulebook-final.pdf) - USSSA, 2025
5. [Official Baseball Rules 2025](https://cbsaumpires.com/wp-content/uploads/2025/04/2025-MLB-Rule-Book.pdf) - Office of the Commissioner of Baseball, 2025
6. [Sacrifice fly](https://en.wikipedia.org/wiki/Sacrifice_fly) - Wikipedia
7. [Tag up](https://en.wikipedia.org/wiki/Tag_up) - Wikipedia
8. [Double off – Dickson Baseball Dictionary](https://www.baseball-almanac.com/dictionary-term.php?term=double%20off) - Baseball Almanac
9. [Double Plays – How to Score Baseball](https://scoring.theyawns.com/docs/at-bats/double-plays/) - theyawns
10. [Scoring Baseball: Advanced Symbols](https://www.baseball-almanac.com/score2b.shtml) - Baseball Almanac
11. [Scorekeeping help centre](https://help.gc.com/hc/en-us/categories/31516317090829-Scorekeeping) - GameChanger
12. [Langdon Softball Rules](https://www.langdondiamonds.ca/page/show/8932018-adult-langdon-softball) - Langdon Softball Association
13. [CCSA 2025 Coed Rules](https://media.hometeamsonline.com/photos/softball/CONNECTEDCITIESSOFTB/Rule_Book_2025_CCSA.pdf) - Connected Cities SA, 2025
14. [Co-Ed Slow Pitch Softball Rules](https://d2jqoimos5um40.cloudfront.net/site_1172/10be0e.pdf) - league rule sheet
15. [Peterborough Slo-Pitch Coed Rules](https://sites.google.com/view/slopitchptbo/about/coed-rules) - PSPA
16. [CoRec 7/3 Rules Summary](https://cdn2.sportngin.com/attachments/document/47c4-1827019/CoRec_Rules.pdf) - league rule sheet
17. [New Rules for 2026](https://stspa.ca/new-rules-for-2026-mens-womens-league/) - St. Thomas Slo-Pitch Association
18. [League Rules](https://spcity.ca/wp-content/uploads/2026/04/League-Rules.pdf) - Slo-Pitch City, 2026
19. [Community Recreation Slo-Pitch By-laws](https://cfmws.ca/CFMWS/media/Shilo/documents/PSP/Sports/2023-Com-Rec-Slo-Pitch-ByLaws.pdf) - CFMWS Shilo, 2023
20. [USSSA – 3rd out by appeal, does run count](https://forums.softballfans.com/index.php?threads/3rd-out-by-appeal-does-run-count.1370865/) - SoftballFans forum, 2014
21. [Scorekeeping Runs with the Third Out](https://www.bellaonline.com/ArticlesP/art63459.asp) - BellaOnline
22. [Sacrifice fly](https://baseball.fandom.com/wiki/Sacrifice_fly) - Baseball Wiki (Fandom)

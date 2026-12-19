# Rolling lineup acceptance review

**Before** · Mobile UX base `733a85e` &nbsp; **After** · Rolling lineup `2979d72`

The Sunday Sluggers finished against the Owls on November 18, 2026. Mike, Giovanni and Chris batted, leaving Alex due up against the Falcons the following day.

[360 × 800](#360--800) · [390 × 844](#390--844) · Select any screenshot to open the original PNG.

These are viewport captures of local production builds in Chromium at normal text size. Each pair uses the same fixture. The pages are scrolled to the controls under review. The visual regression baselines are unchanged.

## 360 × 800

### 1. Find the next batter

Both drafts start with Giovanni, Mike, Chris and Alex. The new control identifies Alex as due up and names the previous opponent and game date.

| Before · 360 px | After · 360 px |
| --- | --- |
| [![Find the next batter, before, 360 pixels](360-01-schedule-before.png)](360-01-schedule-before.png) | [![Find the next batter, after, 360 pixels](360-01-schedule-after.png)](360-01-schedule-after.png) |

### 2. Compare the scheduled order

On the left, **Move to the top** moves only Alex. On the right, **Roll Previous Lineup** restores the previous sequence starting with Alex. Mike should bat second.

| Before · 360 px | After · 360 px |
| --- | --- |
| [![Compare the scheduled order, before, 360 pixels](360-02-rolled-before.png)](360-02-rolled-before.png) | [![Compare the scheduled order, after, 360 pixels](360-02-rolled-after.png)](360-02-rolled-after.png) |

### 3. Review the saved order

For the remaining comparisons, the old build was manually reordered to match the rolled lineup before saving. Both open in Setup with Alex, Mike, Giovanni and Chris.

| Before · 360 px | After · 360 px |
| --- | --- |
| [![Review the saved order, before, 360 pixels](360-03-pregame-before.png)](360-03-pregame-before.png) | [![Review the saved order, after, 360 pixels](360-03-pregame-after.png)](360-03-pregame-after.png) |

### 4. Open Giovanni’s row menu

The new **Set as Leadoff Batter** action appears alongside the existing single-player moves.

| Before · 360 px | After · 360 px |
| --- | --- |
| [![Open Giovanni’s row menu, before, 360 pixels](360-04-menu-before.png)](360-04-menu-before.png) | [![Open Giovanni’s row menu, after, 360 pixels](360-04-menu-after.png)](360-04-menu-after.png) |

### 5. Put Giovanni first

The old **Move to the top** puts Alex second. **Set as Leadoff Batter** keeps Chris behind Giovanni, followed by Alex and Mike.

| Before · 360 px | After · 360 px |
| --- | --- |
| [![Put Giovanni first, before, 360 pixels](360-05-leadoff-before.png)](360-05-leadoff-before.png) | [![Put Giovanni first, after, 360 pixels](360-05-leadoff-after.png)](360-05-leadoff-after.png) |

### 6. Bench Alex and roll again

Both builds move Alex to the bench. On the right, rolling again finds Mike as the next returning batter. Giovanni and Chris follow, and Alex stays on the bench.

| Before · 360 px | After · 360 px |
| --- | --- |
| [![Bench Alex and roll again, before, 360 pixels](360-06-attendance-before.png)](360-06-attendance-before.png) | [![Bench Alex and roll again, after, 360 pixels](360-06-attendance-after.png)](360-06-attendance-after.png) |

## 390 × 844

### 1. Find the next batter

Both drafts start with Giovanni, Mike, Chris and Alex. The new control identifies Alex as due up and names the previous opponent and game date.

| Before · 390 px | After · 390 px |
| --- | --- |
| [![Find the next batter, before, 390 pixels](390-01-schedule-before.png)](390-01-schedule-before.png) | [![Find the next batter, after, 390 pixels](390-01-schedule-after.png)](390-01-schedule-after.png) |

### 2. Compare the scheduled order

On the left, **Move to the top** moves only Alex. On the right, **Roll Previous Lineup** restores the previous sequence starting with Alex. Mike should bat second.

| Before · 390 px | After · 390 px |
| --- | --- |
| [![Compare the scheduled order, before, 390 pixels](390-02-rolled-before.png)](390-02-rolled-before.png) | [![Compare the scheduled order, after, 390 pixels](390-02-rolled-after.png)](390-02-rolled-after.png) |

### 3. Review the saved order

For the remaining comparisons, the old build was manually reordered to match the rolled lineup before saving. Both open in Setup with Alex, Mike, Giovanni and Chris.

| Before · 390 px | After · 390 px |
| --- | --- |
| [![Review the saved order, before, 390 pixels](390-03-pregame-before.png)](390-03-pregame-before.png) | [![Review the saved order, after, 390 pixels](390-03-pregame-after.png)](390-03-pregame-after.png) |

### 4. Open Giovanni’s row menu

The new **Set as Leadoff Batter** action appears alongside the existing single-player moves.

| Before · 390 px | After · 390 px |
| --- | --- |
| [![Open Giovanni’s row menu, before, 390 pixels](390-04-menu-before.png)](390-04-menu-before.png) | [![Open Giovanni’s row menu, after, 390 pixels](390-04-menu-after.png)](390-04-menu-after.png) |

### 5. Put Giovanni first

The old **Move to the top** puts Alex second. **Set as Leadoff Batter** keeps Chris behind Giovanni, followed by Alex and Mike.

| Before · 390 px | After · 390 px |
| --- | --- |
| [![Put Giovanni first, before, 390 pixels](390-05-leadoff-before.png)](390-05-leadoff-before.png) | [![Put Giovanni first, after, 390 pixels](390-05-leadoff-after.png)](390-05-leadoff-after.png) |

### 6. Bench Alex and roll again

Both builds move Alex to the bench. On the right, rolling again finds Mike as the next returning batter. Giovanni and Chris follow, and Alex stays on the bench.

| Before · 390 px | After · 390 px |
| --- | --- |
| [![Bench Alex and roll again, before, 390 pixels](390-06-attendance-before.png)](390-06-attendance-before.png) | [![Bench Alex and roll again, after, 390 pixels](390-06-attendance-after.png)](390-06-attendance-after.png) |

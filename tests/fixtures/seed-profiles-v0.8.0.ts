// The four built-in league profiles of v0.5–v0.8.0, frozen as they were. The v0.5–v0.8.0 unit tests run against them, so the
// rules they were written for never change under them. v0.8.1 replaced the built-in profiles (see tests/v08/associations.test.ts).
import type { LeagueProfile } from '../../src/domain/profiles.ts';

export const V080_SEED_PROFILES: readonly LeagueProfile[] = Object.freeze([
  {
    "profileId": "seed-snl",
    "version": 1,
    "name": "Sunday Nigh Lights (SNL)",
    "provenance": "User-supplied draft seed (v0.4 design plan §3.3). No fence; fence limits N/A.",
    "status": "draft",
    "gameplay": {
      "innings": null,
      "runCap": null,
      "openLastInning": null,
      "fence": {
        "mode": "none",
        "total": null,
        "initial": null,
        "lead": null,
        "label": "",
        "scope": "game",
        "capException": false,
        "walkoffException": true,
        "penalty": "unconfirmed"
      },
      "roeEnabled": false,
      "absence": {
        "policy": "unresolved",
        "repeat": "each-turn",
        "stat": "pending"
      },
      "reentry": "unconfirmed",
      "coed": {
        "enabled": false,
        "trigger": "male-before-female",
        "femaleOptionOuts": [
          0,
          1,
          2
        ]
      },
      "time": {
        "minutes": null,
        "expiry": "finish-inning"
      },
      "mercy": {
        "enabled": false,
        "threshold": null,
        "afterInning": null,
        "homeLeadAfterTop": false,
        "homeBattingEnds": false
      },
      "calledScore": "unconfirmed"
    },
    "extraErrorRbi": "inherit",
    "fieldStatus": {
      "innings": "unconfirmed",
      "runCap": "unconfirmed",
      "openLastInning": "unconfirmed",
      "fence": "confirmed",
      "fenceCount": "confirmed",
      "fencePenalty": "confirmed",
      "roe": "proposed",
      "extraErrorRbi": "proposed",
      "absence": "unconfirmed",
      "reentry": "unconfirmed",
      "coed": "unconfirmed",
      "time": "unconfirmed",
      "mercy": "unconfirmed",
      "calledScore": "unconfirmed"
    },
    "notes": {
      "fence": "No fence: HR(F) is not applicable. HR(I) remains a live-ball option.",
      "innings": "Review the setup values; no SNL innings/cap was supplied."
    }
  },
  {
    "profileId": "seed-mls",
    "version": 1,
    "name": "MLS Scarb Sat",
    "provenance": "User-supplied draft seed (v0.4 design plan §3.3). Fence matching 2+1; mercy 12 runs after 5.",
    "status": "partly-confirmed",
    "gameplay": {
      "innings": null,
      "runCap": null,
      "openLastInning": null,
      "fence": {
        "mode": "match",
        "total": null,
        "initial": 2,
        "lead": 1,
        "label": "",
        "scope": "game",
        "capException": false,
        "walkoffException": true,
        "penalty": "unconfirmed"
      },
      "roeEnabled": false,
      "absence": {
        "policy": "unresolved",
        "repeat": "each-turn",
        "stat": "pending"
      },
      "reentry": "unconfirmed",
      "coed": {
        "enabled": false,
        "trigger": "male-before-female",
        "femaleOptionOuts": [
          0,
          1,
          2
        ]
      },
      "time": {
        "minutes": null,
        "expiry": "finish-inning"
      },
      "mercy": {
        "enabled": true,
        "threshold": 12,
        "afterInning": 5,
        "homeLeadAfterTop": false,
        "homeBattingEnds": false
      },
      "calledScore": "unconfirmed"
    },
    "extraErrorRbi": "inherit",
    "fieldStatus": {
      "innings": "unconfirmed",
      "runCap": "unconfirmed",
      "openLastInning": "unconfirmed",
      "fence": "confirmed",
      "fenceCount": "proposed",
      "fencePenalty": "unconfirmed",
      "roe": "proposed",
      "extraErrorRbi": "proposed",
      "absence": "unconfirmed",
      "reentry": "unconfirmed",
      "coed": "unconfirmed",
      "time": "unconfirmed",
      "mercy": "confirmed",
      "calledScore": "unconfirmed"
    },
    "notes": {
      "fence": "Each team may hit two credited fence HRs; a team at two waits until both have two; then a team may lead by at most one.",
      "fenceCount": "Game-cumulative scope and credited-HR count basis are proposed, not confirmed.",
      "fencePenalty": "Excess-ball penalty not supplied: use the manual umpire ruling.",
      "mercy": "12-run lead after 5 supplied. Home-turn details unconfirmed: the home team keeps its turn by default."
    }
  },
  {
    "profileId": "seed-generic",
    "version": 1,
    "name": "Generic baseline (v0.3-compatible)",
    "provenance": "Clone of the v0.3 manual setup. Not a named league rulebook.",
    "status": "draft",
    "gameplay": {
      "innings": null,
      "runCap": null,
      "openLastInning": null,
      "fence": {
        "mode": "unlimited",
        "total": null,
        "initial": null,
        "lead": null,
        "label": "",
        "scope": "game",
        "capException": false,
        "walkoffException": true,
        "penalty": "unconfirmed"
      },
      "roeEnabled": false,
      "absence": {
        "policy": "unresolved",
        "repeat": "each-turn",
        "stat": "pending"
      },
      "reentry": "unconfirmed",
      "coed": {
        "enabled": false,
        "trigger": "male-before-female",
        "femaleOptionOuts": [
          0,
          1,
          2
        ]
      },
      "time": {
        "minutes": null,
        "expiry": "finish-inning"
      },
      "mercy": {
        "enabled": false,
        "threshold": null,
        "afterInning": null,
        "homeLeadAfterTop": false,
        "homeBattingEnds": false
      },
      "calledScore": "unconfirmed"
    },
    "extraErrorRbi": "inherit",
    "fieldStatus": {
      "innings": "proposed",
      "runCap": "proposed",
      "openLastInning": "proposed",
      "fence": "proposed",
      "fenceCount": "proposed",
      "fencePenalty": "unconfirmed",
      "roe": "proposed",
      "extraErrorRbi": "proposed",
      "absence": "unconfirmed",
      "reentry": "unconfirmed",
      "coed": "proposed",
      "time": "proposed",
      "mercy": "proposed",
      "calledScore": "unconfirmed"
    },
    "notes": {
      "fence": "Select no-fence / unlimited / fixed / matching explicitly; the template name certifies nothing."
    }
  },
  {
    "profileId": "seed-match-equal",
    "version": 1,
    "name": "Other league “match-and (=)”",
    "provenance": "Only the user label “match-and (=)” is known.",
    "status": "draft",
    "gameplay": {
      "innings": null,
      "runCap": null,
      "openLastInning": null,
      "fence": {
        "mode": "unconfirmed",
        "total": null,
        "initial": null,
        "lead": null,
        "label": "match-and (=)",
        "scope": "game",
        "capException": false,
        "walkoffException": true,
        "penalty": "unconfirmed"
      },
      "roeEnabled": false,
      "absence": {
        "policy": "unresolved",
        "repeat": "each-turn",
        "stat": "pending"
      },
      "reentry": "unconfirmed",
      "coed": {
        "enabled": false,
        "trigger": "male-before-female",
        "femaleOptionOuts": [
          0,
          1,
          2
        ]
      },
      "time": {
        "minutes": null,
        "expiry": "finish-inning"
      },
      "mercy": {
        "enabled": false,
        "threshold": null,
        "afterInning": null,
        "homeLeadAfterTop": false,
        "homeBattingEnds": false
      },
      "calledScore": "unconfirmed"
    },
    "extraErrorRbi": "inherit",
    "fieldStatus": {
      "innings": "unconfirmed",
      "runCap": "unconfirmed",
      "openLastInning": "unconfirmed",
      "fence": "unconfirmed",
      "fenceCount": "unconfirmed",
      "fencePenalty": "unconfirmed",
      "roe": "unconfirmed",
      "extraErrorRbi": "unconfirmed",
      "absence": "unconfirmed",
      "reentry": "unconfirmed",
      "coed": "unconfirmed",
      "time": "unconfirmed",
      "mercy": "unconfirmed",
      "calledScore": "unconfirmed"
    },
    "notes": {
      "fence": "'=' is not translated into zero lead, fixed two, or any formula. Confirm answers at 0/0, 1/0, N/(N−1), N/N and (N+1)/N, then select fixed or matching."
    }
  }
] as LeagueProfile[]);

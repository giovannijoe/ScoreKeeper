# Bugfix Requirements Document

## Introduction

On the "2 · Confirm game rules" screen, **Save as new profile** and **Start game →** do nothing. No error is shown and the screen stays as it is. Both actions generate an id with `crypto.randomUUID()`, which browsers define only in secure contexts (HTTPS or localhost). When the app is opened over plain HTTP on a non-localhost address (for example `vite --host 0.0.0.0` reached from a phone at `http://192.168.x.x:5173`), `crypto.randomUUID` is undefined and the handler throws a TypeError that nothing catches. The same call is used elsewhere (App event ids, Review screen ids), so scoring would fail next. The fix is limited to id generation. Saved data formats are unchanged.

I reproduced this in the browser by removing `crypto.randomUUID` before the page loads. Both buttons then fail silently. The existing suite passes (183 unit tests, build, 12 confirm-game browser tests) because it runs on localhost, a secure context. The cause rests on that reproduction. I could not confirm the user's actual URL or browser, so please confirm they open the app over plain HTTP on a LAN address.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the app runs where `crypto.randomUUID` is unavailable (non-secure context) AND the user taps "Save as new profile" THEN the system throws an uncaught TypeError, saves no profile, and shows no message
1.2 WHEN the app runs where `crypto.randomUUID` is unavailable AND the user taps "Start game →" with no blocking problems THEN the system throws an uncaught TypeError, creates no game, and stays on the Confirm game rules screen with no message
1.3 WHEN the app runs where `crypto.randomUUID` is unavailable AND a play is recorded or reviewed THEN the system fails the same way, because App and the Review screen use the same call

### Expected Behavior (Correct)

2.1 WHEN the app runs where `crypto.randomUUID` is unavailable AND the user taps "Save as new profile" THEN the system SHALL save the cloned profile with a unique `local-` id and show the "Saved … v1" confirmation
2.2 WHEN the app runs where `crypto.randomUUID` is unavailable AND the user taps "Start game →" with no blocking problems THEN the system SHALL create and save the game and show the scoring screen
2.3 WHEN the app runs where `crypto.randomUUID` is unavailable AND a play is recorded or reviewed THEN the system SHALL generate unique ids and record the play normally

### Unchanged Behavior (Regression Prevention)

3.1 WHEN `crypto.randomUUID` is available (HTTPS or localhost) THEN the system SHALL CONTINUE TO generate ids with it and save profiles and start games as today
3.2 WHEN the user taps "Save as {profile} v{N+1}" THEN the system SHALL CONTINUE TO add a new version of the same profile and keep older versions available
3.3 WHEN blocking problems exist (ROE not chosen, coed players missing M/F, missing mercy values) THEN the system SHALL CONTINUE TO disable Start and list the problems
3.4 WHEN a game or profile is saved THEN the system SHALL CONTINUE TO use the existing persisted formats (schema 4, existing id fields), and previously saved games and profiles SHALL CONTINUE TO load
3.5 WHEN ids are generated THEN the system SHALL CONTINUE TO produce values unique within a game and across saved profiles

## Bug Condition

```pascal
FUNCTION isBugCondition(X)
  INPUT: X of type Environment + UserAction
  OUTPUT: boolean

  RETURN X.crypto.randomUUID IS undefined
     AND X.action IN {SaveAsNewProfile, StartGame, RecordPlay, ReviewPlay}
END FUNCTION

// Property: Fix Checking
FOR ALL X WHERE isBugCondition(X) DO
  result ← F'(X)
  ASSERT no_uncaught_exception(result) AND action_completed(result)
END FOR

// Property: Preservation Checking
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT F(X) = F'(X)
END FOR
```

**Counterexample:** On a page where `crypto.randomUUID` is undefined, tapping "Start game →" on the default Confirm screen (ROE chosen) leaves the user on the Confirm screen and no game is saved.

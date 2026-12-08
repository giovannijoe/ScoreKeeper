# ScoreKeeper privacy note (v0.9.0)

**What is stored in the cloud** (Supabase, a team's private data): team names, rosters (player names, jersey numbers, and M/F only
where coed rules need it), lineup presets, league profiles, every game with its play-by-play, members' email addresses and roles, and
short error messages from the app (no names, emails or game data). Sign-in uses a 6-digit email code; **no password is stored**.

**Who can see it:** only members of that team, by role: owners manage members and the team; scorers score games; viewers see games
and statistics. Row Level Security in the database enforces this, and automated tests attack it on every change. The project owner
(Giovanni) administers the service and can see all data for operations and recovery only.

**On a device:** games scored on a device stay on it, as before v0.9. Signing out removes the copies of teammates' cloud data from
that device, but never games scored on it. On a shared device, other people with access to that browser can see its games.

**Backups:** encrypted database backups are kept in GitHub (up to 90 days) and in the owner's Google Drive; only the owner's offline
key can open them. A JSON backup a user saves from the app is a plain file: it contains that device's games and rosters, so keep it
somewhere private.

**Retention and deletion:** data stays while the team exists. A member can leave a team in the app; an owner can remove members or
delete the team. To have your account and email removed, ask the team owner or the project owner; it is removed from the live
database at once and from backups as they expire (at most 90 days).

**Where:** Supabase (database and sign-in; the region chosen for the project), Cloudflare (the app's files only, no personal data),
GitHub (code and encrypted backups), Google (the sign-in email sender, and the owner's encrypted backup copies).

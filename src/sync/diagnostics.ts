// Sync details for troubleshooting during a game. Read-only: what this device knows about each cloud game, why it is or is not
// uploading, and a plain-text report a person can copy from each phone and compare. Nothing here writes, retries or resolves.
// The report holds no email address, token or play content: game and team ids in full (scripts/ops/game-diagnostics.sql takes the game id),
// device and account ids shortened to 8 characters, which is enough to tell two phones apart.
import type { Phase, Scorer } from './engine.ts';
import type { Role } from './gateway.ts';

/** How this device's copy of a game is linked to the account. */
export type GameLink =
  /** This account scores or scored it here: its plays upload. */
  | 'uploads'
  /** A teammate's game downloaded from the cloud: this device follows it and never uploads it. */
  | 'downloaded'
  /** Not linked to any cloud team for this account: saved on this device only. */
  | 'device-only'
  /** Only in the cloud (another device is scoring it); no copy on this device. */
  | 'cloud-only';

export interface GameFacts {
  gameId: string; label: string; teamId: string | null; open: boolean; link: GameLink;
  /** Plays in this device's copy; null when there is no copy here. */
  localPlays: number | null; localFinal: boolean | null;
  /** Plays this device has that the cloud has not acknowledged (0 when not applicable). */
  unsynced: number;
  ack: { version: number; epoch: number; review?: string } | null;
  cloud: {
    version: number; final: boolean; epoch: number; scorer: Scorer;
    scorerAccount: 'this account' | 'another account' | null; scorerDevice: string | null; discarded: boolean;
  } | null;
  role: Role | null; conflicts: { case: string; detail: string; createdAt: string }[];
  problem: string | null; hidden: boolean; uploading: boolean;
}
export interface SyncDiagnostics {
  at: string; app: string; online: boolean | null; device: string; account: string;
  phase: Phase; message: string | null; lastSyncAt: string | null; nextRetryAt: string | null;
  teams: { teamId: string; name: string; role: Role | null; status: string; problem: string | null }[];
  games: GameFacts[]; omitted: number;
}

export const shortId = (id: string | null | undefined): string => (id ? id.slice(0, 8) : '-');
const plays = (n: number) => `${n} ${n === 1 ? 'play' : 'plays'}`;
const ROLE: Record<Role, string> = { owner: 'Captain', co_captain: 'Co-Captain', scorer: 'Scorer', viewer: 'Viewer' };

/** Why this game is, or is not, uploading from this device, in plain words. The order follows the sync engine's own checks. */
export function explainGame(g: GameFacts, phase: Phase): string {
  const c = g.cloud;
  if (c?.discarded) return 'Discarded in the cloud. This device does not upload or download it.';
  if (g.hidden) return 'Removed from this device. It is not uploaded or downloaded again; it stays in the cloud for the team.';
  if (g.link === 'cloud-only') {
    return c && c.scorer === 'other-device' ? `Scored on another device (${c.scorerAccount ?? 'unknown account'}, device ${c.scorerDevice ?? '-'}). The cloud has ${plays(c.version)}.`
      : c && c.scorer === 'nobody' ? `Nobody is scoring it (handed off). The cloud has ${plays(c.version)}. A Scorer can choose Score this game here.`
      : 'Only in the cloud; not on this device.';
  }
  if (g.link === 'device-only') return 'Not linked to a cloud team for this account. Saved on this device only; it never uploads.';
  if (g.conflicts.length) {
    const cases = [...new Set(g.conflicts.map(x => x.case))].join(', ');
    return `Uploads for this game are paused by a Conflict (${cases}). Nothing was lost: this device keeps its plays and a copy. Open Conflicts, choose Download my version first, then Keep my game or Use the cloud game.`;
  }
  if (g.link === 'downloaded') {
    if (!c || g.localPlays === null) return 'Downloaded copy of a teammate\'s game. This device follows it and never uploads it.';
    const base = `Downloaded copy of a game scored on another device. This device follows it and never uploads it.`;
    if (g.localPlays === c.version) return `${base} It has all ${plays(c.version)} the cloud has${c.final ? ' (Final)' : ''}.`;
    if (g.localPlays < c.version) return `${base} The cloud has ${plays(c.version - g.localPlays)} more; they download on the next sync${g.open ? ' (use Load it while the game is open)' : ''}.`;
    return `${base} This copy has ${plays(g.localPlays - c.version)} the cloud does not have. They will not upload from here.`;
  }
  if (g.role && g.role === 'viewer') return `This account is ${ROLE[g.role]} on the team, so it cannot upload games. ${plays(g.unsynced)} stay on this device.`;
  if (!g.role) return 'This account\'s role on the team is not confirmed yet (sync first). Plays stay on this device.';
  if (g.ack?.review === 'C10') return 'The cloud was restored to an earlier point. Uploads wait for Re-send from this device (Captain or this game\'s scorer).';
  if (g.problem) return `The cloud refused the last upload: ${g.problem}`;
  if (c && c.scorer !== 'this-device' && g.unsynced > 0) {
    const who = c.scorer === 'nobody' ? 'nobody (it was handed off)' : `another device (${c.scorerAccount ?? 'unknown account'}, device ${c.scorerDevice ?? '-'})`;
    return `The cloud says ${who} is the scorer, so the ${plays(g.unsynced)} scored here will not be accepted. Take over or claim scoring first; plays made here meanwhile become a Conflict, never lost.`;
  }
  if (g.unsynced === 0 && g.ack) {
    if (c && c.scorer === 'other-device') return `Cloud Saved. Another device (${c.scorerAccount ?? 'unknown account'}, device ${c.scorerDevice ?? '-'}) is scoring now; this device follows.`;
    return `Cloud Saved: the cloud has all ${plays(g.ack.version)}.`;
  }
  if (g.uploading) return `Uploading ${plays(g.unsynced)} now.`;
  if (phase === 'offline') return `${plays(g.unsynced)} waiting: the cloud cannot be reached. They upload when it is back.`;
  if (phase === 'signed-out') return `${plays(g.unsynced)} waiting: signed out. They upload after signing in to the same account.`;
  if (!g.ack) return 'Not uploaded yet. The next sync round sends it.';
  return `${plays(g.unsynced)} waiting to upload on the next sync round.`;
}

const LINK: Record<GameLink, string> = { uploads: 'scored by this account (uploads)', downloaded: 'downloaded copy (never uploads)', 'device-only': 'this device only (not linked)', 'cloud-only': 'cloud only (not on this device)' };
const scorerText = (c: NonNullable<GameFacts['cloud']>) => c.scorer === 'this-device' ? 'this device' : c.scorer === 'nobody' ? 'nobody (handed off)'
  : c.scorer === 'other-device' ? `another device ${c.scorerDevice ?? '-'} (${c.scorerAccount ?? 'unknown account'})` : 'unknown';

/** The plain-text report for Copy report. One game per block, newest first; nothing personal. */
export function formatDiagnostics(d: SyncDiagnostics): string {
  const lines = [
    'Diamond Ledger sync report',
    `Time: ${d.at} | App: ${d.app || '-'} | Online: ${d.online === null ? 'unknown' : d.online ? 'yes' : 'no'}`,
    `Device: ${d.device} | Account: ${d.account} | Sync: ${d.phase} | Last sync: ${d.lastSyncAt ?? 'never'} | Next retry: ${d.nextRetryAt ?? '-'}`,
  ];
  if (d.message) lines.push(`Message: ${d.message}`);
  lines.push('', 'Teams:');
  if (!d.teams.length) lines.push('- none');
  for (const t of d.teams) lines.push(`- ${t.name} (${shortId(t.teamId)}) | ${t.role ? ROLE[t.role] : 'no role'} | ${t.status}${t.problem ? ` | ${t.problem}` : ''}`);
  lines.push('', 'Games:');
  if (!d.games.length) lines.push('- none');
  d.games.forEach((g, i) => {
    lines.push(`${i + 1}. ${g.label}${g.open ? ' [open on this device]' : ''}`);
    lines.push(`   Game id: ${g.gameId} | Team: ${shortId(g.teamId)} | Link: ${LINK[g.link]}`);
    if (g.localPlays !== null) lines.push(`   This device: ${plays(g.localPlays)}${g.localFinal ? ' | Final' : ''}${g.unsynced ? ` | ${g.unsynced} not in the cloud` : ''}`);
    if (g.cloud) lines.push(`   Cloud: ${plays(g.cloud.version)}${g.cloud.final ? ' | Final' : ''} | epoch ${g.cloud.epoch} | scorer: ${scorerText(g.cloud)}${g.cloud.discarded ? ' | discarded' : ''}`);
    else if (g.link !== 'device-only') lines.push('   Cloud: not seen yet');
    if (g.ack) lines.push(`   Cloud confirmed: ${plays(g.ack.version)} at epoch ${g.ack.epoch}${g.ack.review ? ` | review ${g.ack.review}` : ''}`);
    for (const c of g.conflicts) lines.push(`   Conflict: ${c.case} | ${c.detail} | ${c.createdAt}`);
    if (g.problem) lines.push(`   Problem: ${g.problem}`);
    lines.push(`   Why: ${explainGame(g, d.phase)}`);
  });
  if (d.omitted) lines.push(`(${d.omitted} older games on this device not shown)`);
  return lines.join('\n');
}

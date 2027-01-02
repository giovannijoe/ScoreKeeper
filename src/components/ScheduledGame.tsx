import type { ReactNode } from 'react';
import type { LeagueProfile } from '../domain/profiles.ts';
import { profileKey } from '../domain/quickSetup.ts';
import type { ScheduledPlan } from '../domain/teams.ts';
import { linkRefusalText } from '../domain/preparedGame.ts';
import type { PlanStart } from '../domain/preparedGame.ts';

// Use the plan's calendar date as entered, independent of the device's time zone.
const calendarDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Summarize the actual plan. A non-empty batting order alone cannot certify game readiness.
 *  v1.2.2 (#94): `start` is a game already started from this plan on this device; a refused team link stays shown until repaired. */
export function ScheduledGame({ plan, profiles, teamName, start = null, notStarted = false, children }: {
  plan: ScheduledPlan; profiles: readonly LeagueProfile[]; teamName?: string; start?: PlanStart | null;
  /** D-95 (2): a scheduled game whose date has passed reads "Not started · <date>". */
  notStarted?: boolean; children?: ReactNode;
}) {
  const profile = profiles.find(p => profileKey(p) === `${plan.profileId}@${plan.profileVersion}`);
  const day = Date.parse(plan.date);
  const home = plan.side === 'home';
  const started = plan.status === 'started';
  const pending = start ? start.link === 'pending' : !!plan.pendingStartGameId;
  const refused = !pending && start?.link === 'refused';
  return <div className="scheduled-game">
    <div className="game-when">
      <time dateTime={plan.time ? `${plan.date}T${plan.time}` : plan.date}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M7 3v4m10-4v4" />
        </svg>
        {Number.isNaN(day) ? plan.date : calendarDate.format(day)}{plan.time && ` · ${plan.time}`}
      </time>
      {!pending && !refused && notStarted && !started && <span className="team-tag empty-order">
        Not started · {Number.isNaN(day) ? plan.date : calendarDate.format(day)}
      </span>}
      {!pending && !refused && !(notStarted && !started) && <span className={`team-tag ${started ? 'started' : plan.lineup.length ? 'scheduled' : 'empty-order'}`}>
        {started ? 'Started' : plan.lineup.length ? 'Scheduled' : 'Needs lineup'}
      </span>}
      {refused && <span className="team-tag empty-order">Not linked</span>}
    </div>
    <strong className="game-opponent">{teamName && `${teamName} · `}{home ? 'vs' : '@'} {plan.opponent}</strong>
    <div>{home ? 'Home' : 'Away'} · {profile?.name ?? 'Profile unavailable'}</div>
    <div>{plan.lineup.length} batting · {plan.bench.length} bench{plan.notAttending.length > 0 && ` · ${plan.notAttending.length} not attending`}</div>
    {pending && <span className="team-tag empty-order">Start saved on this device · cloud link pending</span>}
    {refused && <p className="notice" role="status">{linkRefusalText(start?.reason)} The game and every play are saved on this device.</p>}
    {children && <div className="plan-actions">{children}</div>}
  </div>;
}

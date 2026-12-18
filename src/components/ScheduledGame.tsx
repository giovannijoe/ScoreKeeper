import type { ReactNode } from 'react';
import type { LeagueProfile } from '../domain/profiles.ts';
import { profileKey } from '../domain/quickSetup.ts';
import type { ScheduledPlan } from '../domain/teams.ts';

// Use the plan's calendar date as entered, independent of the device's time zone.
const calendarDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Summarize the actual plan. A non-empty batting order alone cannot certify game readiness. */
export function ScheduledGame({ plan, profiles, teamName, children }: {
  plan: ScheduledPlan; profiles: readonly LeagueProfile[]; teamName?: string; children?: ReactNode;
}) {
  const profile = profiles.find(p => profileKey(p) === `${plan.profileId}@${plan.profileVersion}`);
  const day = Date.parse(plan.date);
  const home = plan.side === 'home';
  const started = plan.status === 'started';
  return <div className="scheduled-game">
    <div className="game-when">
      <time dateTime={plan.time ? `${plan.date}T${plan.time}` : plan.date}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M7 3v4m10-4v4" />
        </svg>
        {Number.isNaN(day) ? plan.date : calendarDate.format(day)}{plan.time && ` · ${plan.time}`}
      </time>
      {!plan.pendingStartGameId && <span className={`team-tag ${started ? 'started' : plan.lineup.length ? 'scheduled' : 'empty-order'}`}>
        {started ? 'Started' : plan.lineup.length ? 'Scheduled' : 'Needs lineup'}
      </span>}
    </div>
    <strong className="game-opponent">{teamName && `${teamName} · `}{home ? 'vs' : '@'} {plan.opponent}</strong>
    <div>{home ? 'Home' : 'Away'} · {profile?.name ?? 'Profile unavailable'}</div>
    <div>{plan.lineup.length} batting · {plan.bench.length} bench{plan.notAttending.length > 0 && ` · ${plan.notAttending.length} not attending`}</div>
    {plan.pendingStartGameId && <span className="team-tag empty-order">Start saved on this device · cloud link pending</span>}
    {children && <div className="plan-actions">{children}</div>}
  </div>;
}

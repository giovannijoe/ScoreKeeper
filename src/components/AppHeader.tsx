import { routeHref } from '../appRoute.ts';
import type { SavePill } from './Cloud.tsx';
import { EmailAddress } from './EmailAddress.tsx';
import { Monogram } from './RosterParts.tsx';

type HeaderProps = {
  onHome: () => void;
  onControls?: () => void;
  onAccount?: () => void;
  account: { email?: string; teamRole?: string } | null;
  status: SavePill;
  pending?: string;
};

/** The shell presents the current account and settled save state. It never infers permissions or sync success. */
export function AppHeader({ onHome, onControls, onAccount, account, status, pending }: HeaderProps) {
  const { email, teamRole } = account ?? {};
  const teamSuffix = teamRole ? ` · ${teamRole}` : '';
  return <header className="app-header">
    <div className="brand-row">
      <a className="brand" href={routeHref('home')} onClick={e => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onHome();
      }}>
        <svg className="brand-mark" aria-hidden="true" viewBox="0 0 24 24">
          <path fill="currentColor" d="M12 0 24 12 12 24 0 12Z" />
          <path fill="var(--accent)" d="M0 12 12 0v24Z" />
        </svg>
        <span>DIAMOND <strong>LEDGER</strong></span>
      </a>
      <div className="header-actions">
        {onAccount && (email
          ? <button type="button" className="avatar-btn" aria-label={`Signed in: ${email}${teamSuffix}. Open Account & sync`} onClick={onAccount}><Monogram name={email} /></button>
          : <button type="button" className="secondary small" onClick={onAccount}>Sign in</button>)}
        {onControls && <button type="button" className="game-menu" aria-label="Game ⋯" title="Game controls" onClick={onControls}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>}
      </div>
    </div>
    <div className="status-strip" role="status">
      {account && <div className="account-identity">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="7" r="4.5" /><path d="M3 21v-2a7 6 0 0 1 7-6h4a7 6 0 0 1 7 6v2Z" />
        </svg>
        <span className="identity-text">{email
          ? <><span className="sr-only">Signed in: </span><EmailAddress address={email} />{teamSuffix}</>
          : 'Not signed in · this device only'}</span>
      </div>}
      <span className={`status-pill calm-status ${status.className}`} title={status.text}>
        {status.cloudSaved && <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <path d="M7 19a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 0 1-1 9H7Z" />
        </svg>}
        {status.text}
      </span>
      {pending && <span className="status-pill is-warn">{pending}</span>}
    </div>
  </header>;
}

import { useEffect, useState } from 'react';
import { confirmationLabel, currentProfiles, GLOBAL_DEFAULTS, SEED_PROFILES } from '../domain/profiles.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import { profileKey } from '../domain/quickSetup.ts';
import type { CloudGateway, RuleTemplateAccess } from '../sync/gateway.ts';
import { validRuleTemplate } from '../sync/ruleTemplates.ts';
import { ConfirmGame } from './Setup.tsx';

const catalogId = (id: string) => id.startsWith('template-') ? id : `template-${id}`;
const templateIdPattern = /^template-[a-z0-9-]{1,70}$/;

export function RuleProfiles({ profiles, legacyProfiles, gateway, onPublished, onBack }: {
  profiles: readonly LeagueProfile[];
  legacyProfiles: readonly LeagueProfile[];
  gateway: CloudGateway | null;
  onPublished: (profile?: LeagueProfile) => void;
  onBack: () => void;
}) {
  const [access, setAccess] = useState<RuleTemplateAccess | null>(null);
  const [draft, setDraft] = useState<LeagueProfile | null>(null);
  const [sourceKey, setSourceKey] = useState('');
  const [newId, setNewId] = useState('');
  const [grantId, setGrantId] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let live = true;
    if (gateway) void gateway.ruleTemplateAccess().then(role => { if (live) setAccess(role); })
      .catch(() => { if (live) setAccess(null); });
    return () => { live = false; };
  }, [gateway]);

  const canPublish = (id: string) => !!gateway && !!(access?.is_app_admin || access?.template_ids.includes(id));
  const sources = [...profiles, ...currentProfiles(legacyProfiles)];
  const selectedSource = sources.find(p => profileKey(p) === sourceKey);
  const unpublishedIds = access?.template_ids.filter(id => !profiles.some(p => catalogId(p.profileId) === id)) ?? [];
  const begin = (id: string, current?: LeagueProfile) => {
    if (!canPublish(id) || !templateIdPattern.test(id)) return;
    const source = selectedSource ?? current ?? SEED_PROFILES.find(p => p.profileId === 'seed-generic')!;
    const next = structuredClone(source);
    delete next.savedAt; delete next.roeConfigured;
    next.profileId = id;
    next.version = (current?.version ?? (id.startsWith('template-seed-') ? 1 : 0)) + 1;
    next.name = current?.name ?? id.slice('template-'.length).replaceAll('-', ' ');
    next.provenance = 'Published in Diamond Ledger.';
    next.gameplay.roeEnabled = false;
    next.extraErrorRbi = 'inherit';
    // Imported team notes and confirmation labels need review before public publication.
    if (source !== current) {
      next.notes = {};
      next.fieldStatus = Object.fromEntries(Object.keys(source.fieldStatus).map(key => [key, 'proposed'])) as LeagueProfile['fieldStatus'];
      next.status = 'draft';
    }
    setMessage(''); setDraft(next);
  };
  const publish = async (profile: LeagueProfile) => {
    if (!gateway || !canPublish(profile.profileId) || !validRuleTemplate(profile)) throw new Error('Check the template fields and your publishing access.');
    const result = await gateway.publishRuleTemplate(profile);
    if (!result.ok) {
      onPublished();
      throw new Error('Another version was published. Close this editor, reload the template, and review your changes.');
    }
    onPublished(profile);
    setDraft(null);
    setMessage(`Published ${profile.name} v${profile.version}.`);
  };
  const grant = async (allow: boolean) => {
    if (!gateway || !access?.is_app_admin || !templateIdPattern.test(grantId) || !email.trim()) return;
    setWorking(true);
    try {
      await gateway.setRuleTemplatePublisher(grantId, email, allow);
      setMessage(allow ? 'Publishing access granted.' : 'Publishing access revoked.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Publishing access could not be changed.'); }
    finally { setWorking(false); }
  };

  if (draft) return <ConfirmGame key={profileKey(draft)} profiles={[]} globals={GLOBAL_DEFAULTS} busy={false}
    basics={{ teamName: '', opponent: '', date: '', side: 'away', innings: 7, runCap: 5, openLastInning: false,
      coed: draft.gameplay.coed.enabled, lineup: [], bench: [] }}
    onBack={() => setDraft(null)} publishTemplate={{ draft, onPublish: publish }} />;

  return <section className="panel profile-directory" aria-label="Rule templates">
    <div className="section-heading"><h2>Rule templates</h2><button type="button" className="quiet small" onClick={onBack}>← Back</button></div>
    <p className="muted">New games use the latest version. Scheduled and played games keep their selected rules.</p>
    {message && <p className="info" role="status">{message}</p>}
    {(access?.is_app_admin || !!access?.template_ids.length) && <label>Start editing from
      <select value={sourceKey} onChange={e => setSourceKey(e.target.value)}>
        <option value="">Current template or generic rules</option>
        {sources.map(p => <option key={profileKey(p)} value={profileKey(p)}>{p.name} · v{p.version}{legacyProfiles.includes(p) ? ' · legacy copy' : ''}</option>)}
      </select>
    </label>}
    <ul className="summary-list" aria-label="Current rule templates">{profiles.map(p => <li key={p.profileId}>
      <strong>{p.name}</strong> · v{p.version} · {confirmationLabel(p)}
      {canPublish(catalogId(p.profileId)) && <div className="button-row">
        <button type="button" className="secondary small" onClick={() => begin(catalogId(p.profileId), p)}>Edit {p.name}</button>
      </div>}
    </li>)}</ul>
    {unpublishedIds.map(id => <button key={id} type="button" className="secondary" onClick={() => begin(id)}>Create {id.slice('template-'.length)}</button>)}
    {access?.is_app_admin && <>
      <h3>New template</h3>
      <label>Template ID<input value={newId} onChange={e => setNewId(e.target.value)} placeholder="template-sunday-league" /></label>
      <button type="button" className="secondary" disabled={!templateIdPattern.test(newId) || profiles.some(p => catalogId(p.profileId) === newId)}
        onClick={() => begin(newId)}>Create template</button>
      <h3>Template publishers</h3>
      <label>Template ID to manage<input value={grantId} onChange={e => setGrantId(e.target.value)} placeholder="template-seed-snl-spn" /></label>
      <label>League Admin email<input type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <div className="button-row">
        <button type="button" className="secondary small" disabled={working || !templateIdPattern.test(grantId) || !email.trim()} onClick={() => void grant(true)}>Grant publishing</button>
        <button type="button" className="secondary small" disabled={working || !templateIdPattern.test(grantId) || !email.trim()} onClick={() => void grant(false)}>Revoke publishing</button>
      </div>
    </>}
  </section>;
}

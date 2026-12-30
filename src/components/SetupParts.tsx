import { useId } from 'react';

/** Setup progress: three pages (v0.8.1: Game, Lineup and League rules each have their own page). The current one is marked; earlier ones are done. */
export function StepBar({ at }: { at: 'game' | 'lineup' | 'rules' }) {
  const steps: [string, 'game' | 'lineup' | 'rules'][] = [['Game', 'game'], ['Lineup', 'lineup'], ['League rules', 'rules']], here = steps.findIndex(x => x[1] === at);
  return <ol className="steps" role="list" aria-label="Setup steps">{steps.map(([label], i) => <li key={label} className={i === here ? 'here' : i < here ? 'done' : ''} aria-current={i === here ? 'step' : undefined}>
    {label}</li>)}</ol>;
}

/** Number field with one-tap −/+ buttons. The input keeps its label, so typing still works; the buttons clamp to [min, max]. */
export function Stepper({ label, name, value, onChange, min, max, less, more }: { label: string; name: string; value: string; onChange: (v: string) => void; min: number; max: number; less: string; more: string }) {
  const id = useId(), n = Number(value), typed = value.trim() !== '' && Number.isFinite(n);
  // −/+ step from the typed value (rounded, clamped); from an empty field either button gives the minimum.
  const step = (d: number) => onChange(String(typed ? Math.max(min, Math.min(max, Math.round(n) + d)) : min));
  const at = typed ? Math.round(n) : min;
  return <div className="stepper-field"><label htmlFor={id}>{label}</label><div className="stepper">
    <button type="button" aria-label={less} disabled={typed && at <= min} onClick={() => step(-1)}>−</button>
    <input id={id} name={name} type="number" inputMode="numeric" value={value} min={min} max={max} required onChange={e => onChange(e.target.value)} />
    <button type="button" aria-label={more} disabled={typed && at >= max} onClick={() => step(1)}>+</button>
  </div></div>;
}

/** Away / Home as a two-option pill (was a select). */
export function SidePicker({ side, onChange, disabled = false }: { side: 'home' | 'away'; onChange: (s: 'home' | 'away') => void; /** v1.2.2 (#94): fixed by a prepared game. */ disabled?: boolean }) {
  return <div className="side-field"><span className="field-label" aria-hidden="true">We are</span>
    <div className="seg side-pill" role="group" aria-label="We are">
      <button type="button" aria-pressed={side === 'away'} disabled={disabled} onClick={() => onChange('away')}>Away · bat top</button>
      <button type="button" aria-pressed={side === 'home'} disabled={disabled} onClick={() => onChange('home')}>Home · bat bottom</button>
    </div></div>;
}

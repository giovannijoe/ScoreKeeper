import { useId } from 'react';

/** v0.7.2 setup progress: three named stages. Game and Lineup share the setup screen (nothing typed is ever hidden on another page);
 *  League rules is the Confirm screen. No numbers, so the bar never disagrees with the screen titles "1 · Set up…" and "2 · Confirm…". */
export function StepBar({ at }: { at: 'setup' | 'rules' }) {
  const steps: [string, boolean][] = [['Game', at === 'setup'], ['Lineup', at === 'setup'], ['League rules', at === 'rules']];
  return <ol className="steps" aria-label="Setup steps">{steps.map(([label, here], i) => <li key={label} className={here ? 'here' : i < 2 && at === 'rules' ? 'done' : ''} aria-current={here && (i === 0 || at === 'rules') ? 'step' : undefined}>
    {label}</li>)}</ol>;
}

/** Number field with one-tap −/+ buttons. The input keeps its label, so typing still works; the buttons clamp to [min, max]. */
export function Stepper({ label, name, value, onChange, min, max, less, more }: { label: string; name: string; value: string; onChange: (v: string) => void; min: number; max: number; less: string; more: string }) {
  const id = useId(), n = Number(value), at = Number.isFinite(n) && value !== '' ? n : min;
  return <div className="stepper-field"><label htmlFor={id}>{label}</label><div className="stepper">
    <button type="button" aria-label={less} disabled={at <= min} onClick={() => onChange(String(Math.max(min, Math.min(max, at - 1))))}>−</button>
    <input id={id} name={name} type="number" inputMode="numeric" value={value} min={min} max={max} required onChange={e => onChange(e.target.value)} />
    <button type="button" aria-label={more} disabled={at >= max} onClick={() => onChange(String(Math.max(min, Math.min(max, at + 1))))}>+</button>
  </div></div>;
}

/** Away / Home as a two-option pill (was a select). */
export function SidePicker({ side, onChange }: { side: 'home' | 'away'; onChange: (s: 'home' | 'away') => void }) {
  return <div className="side-field"><span className="field-label" aria-hidden="true">We are</span>
    <div className="seg side-pill" role="group" aria-label="We are">
      <button type="button" aria-pressed={side === 'away'} onClick={() => onChange('away')}>Away · bat top</button>
      <button type="button" aria-pressed={side === 'home'} onClick={() => onChange('home')}>Home · bat bottom</button>
    </div></div>;
}

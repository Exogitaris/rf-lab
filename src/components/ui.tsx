import { useState, type ReactNode } from 'react';

export function Section({ title, badge, children, defaultOpen = true }: { title: string; badge?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="panel">
      <button
        className="w-full flex items-center justify-between px-3 py-2 bg-lab-panel2/60 hover:bg-lab-panel2 transition-colors"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="panel-title !text-lab-text">{title}</span>
        <span className="flex items-center gap-2">
          {badge}
          <span className={`text-lab-dim text-xs transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
        </span>
      </button>
      {open && <div className="px-3 py-3 space-y-3">{children}</div>}
    </div>
  );
}

interface SliderProps {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  display?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  log?: boolean;
}

/** Posuvník; volitelně v logaritmickém měřítku (pro frekvenci a vzdálenost). */
export function Slider({ label, value, min, max, step = 1, onChange, display, hint, disabled, log }: SliderProps) {
  const toPos = (v: number) => (log ? (Math.log(v / min) / Math.log(max / min)) * 1000 : v);
  const fromPos = (p: number) => {
    if (!log) return p;
    const v = min * Math.pow(max / min, p / 1000);
    return Math.round(v / step) * step;
  };
  return (
    <label className={`block ${disabled ? 'opacity-40' : ''}`}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-lab-dim">{label}</span>
        <span className="font-mono text-lab-sig">{display ?? value}</span>
      </div>
      <input
        type="range"
        min={log ? 0 : min}
        max={log ? 1000 : max}
        step={log ? 1 : step}
        value={toPos(value)}
        disabled={disabled}
        onChange={(e) => onChange(fromPos(parseFloat(e.target.value)))}
      />
      {hint && <div className="text-[11px] text-lab-dim leading-snug">{hint}</div>}
    </label>
  );
}

export function Seg<T extends string | number>({ label, value, options, onChange, disabled }: {
  label?: string; value: T; options: { value: T; label: string; title?: string }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className={disabled ? 'opacity-40 pointer-events-none' : ''}>
      {label && <div className="text-xs text-lab-dim mb-1">{label}</div>}
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={String(o.value)}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
              o.value === value
                ? 'border-lab-sig text-lab-sig bg-lab-sig/10 shadow-[0_0_8px_rgba(57,255,159,.25)]'
                : 'border-lab-line text-lab-dim hover:text-lab-text hover:border-lab-dim'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <label className="block">
      <div className="text-xs text-lab-dim mb-1">{label}</div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full bg-lab-bg border border-lab-line rounded px-2 py-1.5 text-xs text-lab-text focus:border-lab-sig outline-none"
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ label, checked, onChange, color = 'sig' }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; color?: 'sig' | 'jam' | 'warn' }) {
  const on = color === 'jam' ? 'bg-lab-jam' : color === 'warn' ? 'bg-lab-warn' : 'bg-lab-sig';
  return (
    <button onClick={() => onChange(!checked)} className="flex items-center gap-2 text-xs text-lab-text w-full text-left">
      <span className={`relative inline-block w-8 h-4 rounded-full transition-colors ${checked ? on : 'bg-lab-line'}`}>
        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-lab-bg transition-all ${checked ? 'left-4' : 'left-0.5'}`} />
      </span>
      <span>{label}</span>
    </button>
  );
}

export function Readout({ label, value, tone = 'text' }: { label: string; value: ReactNode; tone?: 'text' | 'sig' | 'warn' | 'bad' | 'noise' }) {
  const c = { text: 'text-lab-text', sig: 'text-lab-sig', warn: 'text-lab-warn', bad: 'text-lab-bad', noise: 'text-lab-noise' }[tone];
  return (
    <div className="bg-lab-bg/60 border border-lab-line rounded px-2 py-1">
      <div className="text-[10px] text-lab-dim uppercase tracking-wider">{label}</div>
      <div className={`font-mono text-sm ${c}`}>{value}</div>
    </div>
  );
}

export function Card({ title, right, children, className = '' }: { title: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`panel p-3 ${className}`}>
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="panel-title">{title}</div>
        {right}
      </div>
      {children}
    </div>
  );
}

import type { Note } from '../physics/explain';
import { Card } from './ui';

const STYLE: Record<Note['level'], { dot: string; title: string }> = {
  ok: { dot: 'bg-lab-sig shadow-[0_0_8px_#39ff9f]', title: 'text-lab-sig' },
  info: { dot: 'bg-lab-noise', title: 'text-lab-noise' },
  warn: { dot: 'bg-lab-warn', title: 'text-lab-warn' },
  bad: { dot: 'bg-lab-bad shadow-[0_0_8px_#ff4d6a]', title: 'text-lab-bad' },
};

export function ExplainPanel({ notes }: { notes: Note[] }) {
  return (
    <Card title="⑥ Co se právě děje" right={<span className="text-[10px] font-mono text-lab-sig animate-pulse">● LIVE</span>}>
      <ul className="space-y-2 max-h-[420px] overflow-y-auto scroll-thin pr-1">
        {notes.map((n, i) => (
          <li key={`${n.title}-${i}`} className="flex gap-2">
            <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${STYLE[n.level].dot}`} />
            <div>
              <div className={`text-xs font-semibold ${STYLE[n.level].title}`}>{n.title}</div>
              <div className="text-[12px] text-lab-text/85 leading-snug">{n.text}</div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

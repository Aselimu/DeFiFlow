import { CircleCheck, CircleX } from "lucide-react";
import type { Summary } from "../lib/backtest";

function Verdict({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? "" : "no"}>
      {ok ? <CircleCheck size={14} /> : <CircleX size={14} />}
      {label}: {ok ? "survived" : "liquidated"}
    </span>
  );
}

export default function ScoreGrid({
  windows,
  selected,
  onSelect,
}: {
  windows: Summary[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="score-grid">
      {windows.map((w) => (
        <button
          key={w.id}
          type="button"
          aria-pressed={selected === w.id}
          onClick={() => onSelect(w.id)}
        >
          <small>{w.label}</small>
          <b>
            {w.drop_pct > 0 ? "+" : "−"}
            {Math.abs(Math.round(w.drop_pct))}%
          </b>
          <span className="verdicts">
            <Verdict ok={w.bare_survived} label="No plan" />
            <Verdict ok={w.survived} label="Plan" />
          </span>
        </button>
      ))}
    </div>
  );
}

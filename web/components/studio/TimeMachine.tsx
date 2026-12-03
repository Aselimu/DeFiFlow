"use client";
import { useEffect, useState } from "react";
import { Rewind } from "lucide-react";
import CrashReplay from "../CrashReplay";
import { priceNote, runBacktest, type Backtest } from "../../lib/backtest";
import type { Loan } from "../../lib/loan";
import type { Budget, Graph } from "../../lib/playground";

// Replays the flow on the canvas over real prices and reports the path it takes each hour.
export default function TimeMachine({
  graph,
  budget,
  loan,
  locked,
  onPath,
}: {
  graph: Graph;
  budget: Budget;
  loan: Loan;
  locked: boolean;
  onPath: (path: string[] | null) => void;
}) {
  const [windowId, setWindowId] = useState("ftx22");
  const [data, setData] = useState<Backtest>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signature = JSON.stringify([graph, budget, loan]);
  const [tested, setTested] = useState("");
  const fresh = !!data?.replay && tested === signature;
  useEffect(() => {
    if (tested && tested !== signature) {
      setTested("");
      setData(undefined);
      onPath(null);
    }
  }, [signature, tested, onPath]);
  async function play(id: string) {
    setBusy(true);
    setError("");
    setWindowId(id);
    try {
      const result = await runBacktest(graph, budget, id, loan);
      setData(result);
      setTested(signature);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ws-card ws-float time-card">
      <header className="card-head">
        <span>
          <Rewind size={15} />
          Time machine*
        </span>
        {fresh && (
          <button
            className="plain"
            onClick={() => {
              setData(undefined);
              setTested("");
              onPath(null);
            }}
          >
            Close
          </button>
        )}
      </header>
      {fresh ? (
        <>
          <select
            aria-label="Market window"
            value={windowId}
            disabled={busy || locked}
            onChange={(e) => play(e.target.value)}
          >
            {(["period", "crisis"] as const).map((group) => (
              <optgroup
                key={group}
                label={group === "period" ? "Recent market" : "Crises"}
              >
                {data!.windows
                  .filter((w) => w.group === group)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label}: {w.survived ? "survived" : "liquidated"}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <CrashReplay compact data={data!.replay!} onPath={onPath} />
          <p className="score">
            {data!.crises.survived}/{data!.crises.total} crises survived,{" "}
            {data!.crises.bare_survived}/{data!.crises.total} without a plan
          </p>
        </>
      ) : (
        <>
          <p className="hint">
            Replay this flow and this loan over real AVAX crashes or the last week, month or 90
            days, and watch the canvas react
            hour by hour.
          </p>
          <button
            className="run-btn"
            disabled={busy || locked}
            onClick={() => play(windowId)}
          >
            <Rewind size={15} />
            {busy ? "Replaying…" : "Replay a real crash"}
          </button>
        </>
      )}
      <p className="footnote">{priceNote}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

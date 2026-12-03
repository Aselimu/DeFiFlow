"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BellRing,
  ExternalLink,
  Fingerprint,
  FlaskConical,
  Play,
  ShieldCheck,
  Trash2,
  Workflow,
} from "lucide-react";
import { explorerTx } from "../../lib/fuji";
import { loanHf, sourceText } from "../../lib/loan";
import {
  catalog,
  hf,
  type Graph,
} from "../../lib/playground";
import {
  clearRuns,
  listRuns,
  onchainTx,
  openInPlayground,
  type RunRecord,
} from "../../lib/runs";
import "../studio.css";
import SiteNav from "../../components/SiteNav";
import "../runs.css";

const TARGET = 1.05;
const timeText = (t: number) =>
  new Date(t).toLocaleString("en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const short = (hash: string) => hash.slice(0, 8) + "…" + hash.slice(-6);

function Journey({ runs }: { runs: RunRecord[] }) {
  const [hover, setHover] = useState<number>();
  const w = 720,
    h = 220,
    pad = { l: 44, r: 20, t: 18, b: 30 };
  const values = runs.map((r) => r.worst);
  const lo = Math.min(0.8, ...values) - 0.05;
  const hi = Math.max(1.3, ...values) + 0.05;
  const x = (i: number) =>
    pad.l +
    (runs.length === 1 ? (w - pad.l - pad.r) / 2 : (i * (w - pad.l - pad.r)) / (runs.length - 1));
  const y = (v: number) => pad.t + ((hi - v) * (h - pad.t - pad.b)) / (hi - lo);
  const ticks = [0.9, 1, 1.1, 1.2, 1.3].filter((t) => t > lo && t < hi);
  const line = runs.map((r, i) => `${i ? "L" : "M"}${x(i)} ${y(r.worst)}`).join(" ");
  const active = hover !== undefined ? runs[hover] : undefined;
  return (
    <div className="journey">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Worst-case health factor for each run">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 10} y={y(t) + 4} className="tick" textAnchor="end">
              {t.toFixed(1)}
            </text>
          </g>
        ))}
        <line x1={pad.l} x2={w - pad.r} y1={y(TARGET)} y2={y(TARGET)} className="target" />
        <text x={w - pad.r} y={y(TARGET) - 7} className="tick" textAnchor="end">
          target 1.05
        </text>
        <path d={line} className="series" />
        {runs.map((r, i) => (
          <g key={r.id}>
            <circle
              cx={x(i)}
              cy={y(r.worst)}
              r={hover === i ? 7 : 5.5}
              className={"mark " + (r.worst >= TARGET ? "pass" : "fail")}
            />
            <text x={x(i)} y={h - 8} className="tick" textAnchor="middle">
              #{i + 1}
            </text>
            <rect
              x={x(i) - 22}
              y={pad.t}
              width={44}
              height={h - pad.t - pad.b}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(undefined)}
            />
          </g>
        ))}
      </svg>
      {active && hover !== undefined && (
        <div
          className="tip"
          style={{ left: `${(x(hover) / w) * 100}%`, top: `${(y(active.worst) / h) * 100}%` }}
        >
          <b>
            Run #{hover + 1} · {active.passed}/3 pass
          </b>
          {active.cases.map((c) => (
            <span key={c.label}>
              {c.label}
              <em>{hf(c.hf_after)}</em>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function flowChanges(a: Graph, b: Graph) {
  const before = new Map(a.nodes.map((n) => [n.id, n]));
  const after = new Map(b.nodes.map((n) => [n.id, n]));
  const lines: string[] = [];
  for (const n of b.nodes) {
    const old = before.get(n.id);
    const label = catalog[n.kind].label;
    if (!old) lines.push(`Added ${label}${n.value ? " · " + n.value : ""}`);
    else if (old.value !== n.value) lines.push(`${label}: ${old.value} → ${n.value}`);
  }
  for (const n of a.nodes)
    if (!after.has(n.id)) lines.push(`Removed ${catalog[n.kind].label}`);
  const wires = (g: Graph) => new Set(g.edges.map((e) => `${e.source}:${e.port}>${e.target}`));
  const wa = wires(a),
    wb = wires(b);
  const rewired = [...wb].filter((e) => !wa.has(e)).length;
  if (rewired && !lines.some((l) => l.startsWith("Added"))) lines.push(`${rewired} connections rewired`);
  return lines;
}

export default function Runs() {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  const [onchain, setOnchain] = useState<Record<string, string>>({});
  function refresh() {
    const list = listRuns();
    setRuns(list);
    setA(0);
    setB(Math.max(0, list.length - 1));
    setOnchain(
      Object.fromEntries(
        list.flatMap((r) => {
          const tx = onchainTx(r.report_hash);
          return tx ? [[r.report_hash, tx]] : [];
        }),
      ),
    );
  }
  useEffect(refresh, []);

  const stats = useMemo(() => {
    const best = runs.reduce((m, r) => Math.max(m, r.passed), 0);
    return [
      { label: "Runs", value: String(runs.length) },
      { label: "Best result", value: runs.length ? `${best}/3` : "–" },
      {
        label: "Latest worst-case HF",
        value: runs.length ? hf(String(runs[runs.length - 1].worst)) : "–",
      },
      { label: "Approved on Fuji", value: String(Object.keys(onchain).length) },
    ];
  }, [runs, onchain]);

  const A = runs[a],
    B = runs[b];
  return (
    <>
      <SiteNav />
      <main className="runs">
        <section className="runs-hero">
          <div>
            <div className="eyebrow">RUN HISTORY</div>
            <h1>Every test, side by side.</h1>
            <p>
              Each playground run is kept here: how the worst case moved, what
              the agent changed and which plans are approved on Fuji.
            </p>
          </div>
          <dl className="stats">
            {stats.map((s) => (
              <div key={s.label}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {runs.length === 0 ? (
          <section className="runs-card empty">
            <FlaskConical size={22} />
            <h2>No runs yet</h2>
            <p>
              Run a flow in the playground and it appears here.
            </p>
            <div className="row">
              <Link className="button primary" href="/playground">
                Open the playground
              </Link>
            </div>
          </section>
        ) : (
          <>
            <section className="runs-card">
              <div className="card-title">
                <h2>Worst-case health factor per run</h2>
                <span className="muted">Lowest HF across the three scenarios · hover a run</span>
              </div>
              <Journey runs={runs} />
            </section>

            {A && B && (
              <section className="runs-card">
                <div className="card-title">
                  <h2>Compare two runs</h2>
                  <div className="pickers">
                    <label>
                      <span>A</span>
                      <select value={a} onChange={(e) => setA(+e.target.value)}>
                        {runs.map((r, i) => (
                          <option key={r.id} value={i}>
                            Run #{i + 1} · {r.passed}/3
                          </option>
                        ))}
                      </select>
                    </label>
                    <ArrowRight size={16} />
                    <label>
                      <span>B</span>
                      <select value={b} onChange={(e) => setB(+e.target.value)}>
                        {runs.map((r, i) => (
                          <option key={r.id} value={i}>
                            Run #{i + 1} · {r.passed}/3
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
                <div className="compare">
                  <table>
                    <thead>
                      <tr>
                        <th>Scenario</th>
                        <th>Run #{a + 1}</th>
                        <th>Run #{b + 1}</th>
                        <th>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {B.cases.map((c, i) => {
                        const old = A.cases[i];
                        const delta = Number(c.hf_after) - Number(old?.hf_after ?? c.hf_after);
                        return (
                          <tr key={c.label}>
                            <th>{c.label}</th>
                            <td>
                              <Status s={old?.status} /> {old ? hf(old.hf_after) : "–"}
                            </td>
                            <td>
                              <Status s={c.status} /> {hf(c.hf_after)}
                            </td>
                            <td className={delta > 0.0005 ? "up" : delta < -0.0005 ? "down" : ""}>
                              {Math.abs(delta) < 0.0005 ? "same" : (delta > 0 ? "+" : "−") + Math.abs(delta).toFixed(3)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <aside>
                    <strong>
                      {A.passed}/3 → {B.passed}/3 scenarios pass
                    </strong>
                    <p className="muted">What changed in the flow</p>
                    <ul>
                      {(a === b ? [] : flowChanges(A.graph, B.graph)).map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                      {a === b && <li>Same run selected twice.</li>}
                      {a !== b && flowChanges(A.graph, B.graph).length === 0 && <li>No flow changes.</li>}
                    </ul>
                    <p className="muted">
                      Budget ≤ {B.budget.repay_usd} USD · ≤ {B.budget.add_avax} AVAX
                      <br />
                      {JSON.stringify(A.loan) === JSON.stringify(B.loan)
                        ? "Both runs used the same loan."
                        : "The two runs used different loans."}
                    </p>
                  </aside>
                </div>
              </section>
            )}

            <section className="runs-card">
              <div className="card-title">
                <h2>All runs</h2>
                <button
                  className="ghost"
                  onClick={() => {
                    clearRuns();
                    refresh();
                  }}
                >
                  <Trash2 size={15} />
                  Clear history
                </button>
              </div>
              <ol className="run-list">
                {runs
                  .map((r, i) => ({ r, i }))
                  .reverse()
                  .map(({ r, i }) => (
                    <li key={r.id}>
                      <span className="num">#{i + 1}</span>
                      <div className="what">
                        <b>{r.source === "revision" ? "Agent revision" : "Manual run"}</b>
                        <small>{timeText(r.at)}</small>
                      </div>
                      <div className="cases">
                        {r.cases.map((c) => (
                          <span key={c.label} title={c.reason ?? "Passed"}>
                            <Status s={c.status} />
                            {c.label}
                          </span>
                        ))}
                      </div>
                      <div className="badges">
                        <span>
                          {sourceText[r.loan.source]}, HF {loanHf(r.loan).toFixed(2)}
                        </span>
                        {onchain[r.report_hash] && (
                          <a href={explorerTx(onchain[r.report_hash] as `0x${string}`)} target="_blank" rel="noreferrer">
                            <Fingerprint size={13} /> Fuji <ExternalLink size={11} />
                          </a>
                        )}
                        <code title={r.report_hash}>{short(r.report_hash)}</code>
                      </div>
                      <Link
                        className="button"
                        href="/playground"
                        onClick={() => openInPlayground(r)}
                      >
                        <Play size={14} />
                        Open
                      </Link>
                    </li>
                  ))}
              </ol>
            </section>
          </>
        )}

        <section className="how">
          <div className="eyebrow">HOW A RUN WORKS</div>
          <ol>
            {[
              { Icon: Workflow, t: "Build", d: "Draw the flow, or describe a goal and the agent drafts it." },
              { Icon: FlaskConical, t: "Stress", d: "AVAX −10%, −20% and −30% on your loan, with every path traced." },
              { Icon: ShieldCheck, t: "Revise in budget", d: "The agent proposes a fix; the server rejects anything over budget." },
              { Icon: BellRing, t: "Alert on Telegram", d: "The guardian messages you when the live loan reaches your alert block." },
              { Icon: Fingerprint, t: "Enforce on Fuji", d: "Approve the plan once. The contract holds it to the reserve you lock." },
            ].map(({ Icon, t, d }) => (
              <li key={t}>
                <span>
                  <Icon size={18} />
                </span>
                <b>{t}</b>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}

function Status({ s }: { s?: string }) {
  if (!s) return null;
  return (
    <i className={"status-dot " + (s === "PASS" ? "pass" : "fail")} aria-label={s === "PASS" ? "Pass" : "Fail"} />
  );
}

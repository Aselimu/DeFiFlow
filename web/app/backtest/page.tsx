"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Sparkles, Workflow } from "lucide-react";
import Logo from "../../components/Logo";
import SiteNav from "../../components/SiteNav";
import CrashReplay from "../../components/CrashReplay";
import ScoreGrid from "../../components/ScoreGrid";
import {
  leaveGoal,
  priceNote,
  runBacktest,
  sampleBudget,
  samplePlan,
  type Backtest,
  type Group,
  type Replay,
} from "../../lib/backtest";
import { fallback, valid, type Loan } from "../../lib/loan";
import type { Budget, CanvasNode, Graph } from "../../lib/playground";
import { studioKey } from "../../lib/runs";

// The canvas the playground last saved in this browser.
function savedPlan(): {
  graph: Graph;
  budget: Budget;
  loan: Loan;
} | null {
  try {
    const saved = JSON.parse(localStorage.getItem(studioKey) ?? "null");
    if (!saved?.nodes?.length || !saved.budget) return null;
    return {
      graph: {
        nodes: saved.nodes.map((n: CanvasNode) => n.data),
        edges: saved.edges.map(
          (e: { source: string; sourceHandle?: string; target: string }) => ({
            source: e.source,
            port: e.sourceHandle ?? "next",
            target: e.target,
          }),
        ),
      },
      budget: saved.budget,
      loan: saved.loan && valid(saved.loan) ? saved.loan : fallback,
    };
  } catch {
    return null;
  }
}

const first: Record<Group, string> = { period: "week", crisis: "ftx22" };

// Avoiding liquidation and ending richer are different things, so both are said.
function verdict(r: Replay) {
  const penalty = r.bare_penalty_usd - r.penalty_usd;
  const worth = Math.round((r.worth_usd - r.bare_worth_usd) * 100) / 100;
  if (!r.bare_penalty_usd && !r.penalty_usd)
    return "Nobody was liquidated, so the plan neither saved nor cost anything. Repaying or adding only moves your own money.";
  const first = r.penalty_usd
    ? r.bare_penalty_usd
      ? `Both were liquidated. The plan’s penalty was ${usd(Math.abs(penalty))} ${penalty >= 0 ? "lower" : "higher"}.`
      : "Only the plan was liquidated."
    : `The plan avoided a ${usd(penalty)} penalty.`;
  if (!worth) return `${first} Both ended worth the same.`;
  return worth > 0
    ? `${first} It ended ${usd(worth)} ahead.`
    : `${first} It still ended ${usd(-worth)} behind, because ${r.penalty_usd ? "its AVAX was sold later, at a lower price" : "AVAX ended below the price where the other loan was closed"}.`;
}
// Whole dollars hide everything on a small test loan.
const usd = (v: number) =>
  "$" +
  v.toLocaleString("en", { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 });

export default function BacktestPage() {
  const router = useRouter();
  const [mine, setMine] = useState<ReturnType<typeof savedPlan>>(null);
  const [plan, setPlan] = useState<"" | "mine" | "sample">("");
  const [windowId, setWindowId] = useState(first.crisis);
  const [data, setData] = useState<Backtest>();
  const [error, setError] = useState("");
  useEffect(() => {
    const saved = savedPlan();
    setMine(saved);
    setPlan(saved ? "mine" : "sample");
  }, []);
  useEffect(() => {
    if (!plan) return;
    let live = true;
    const chosen =
      plan === "mine" && mine ? mine : { graph: samplePlan, budget: sampleBudget, loan: fallback };
    runBacktest(chosen.graph, chosen.budget, windowId, chosen.loan)
      .then((d) => {
        if (live) {
          setData(d);
          setError("");
        }
      })
      .catch((e) => {
        if (live) {
          setData(undefined);
          setError(e.message);
        }
      });
    return () => {
      live = false;
    };
  }, [plan, mine, windowId]);
  const replay = data?.replay;
  const group: Group = ["week", "month", "recent"].includes(windowId)
    ? "period"
    : "crisis";
  const score = data && (group === "crisis" ? data.crises : data.periods);
  return (
    <>
      <SiteNav />
      <main className="site">
        <section className="page-title">
          <div className="eyebrow">BACKTEST*</div>
          <h1>Would your plan have survived?</h1>
          <p>
            One loan, replayed hour by hour over real AVAX prices. The plan
            spends one fixed reserve, like the contract on Fuji.
          </p>
          <p className="fine">{priceNote}</p>
        </section>
        <div className="segments" role="group" aria-label="Plan to test">
          <button
            type="button"
            disabled={!mine}
            aria-pressed={plan === "mine"}
            onClick={() => setPlan("mine")}
          >
            My playground flow
          </button>
          <button
            type="button"
            aria-pressed={plan === "sample"}
            onClick={() => setPlan("sample")}
          >
            Sample plan
          </button>
        </div>
        {error && (
          <section className="panel">
            <p className="error" role="alert">
              {error}
            </p>
            <Link href="/playground" className="button">
              <Workflow size={16} />
              Fix it in the playground
            </Link>
          </section>
        )}
        <div className="segments" role="group" aria-label="Market history">
          <button
            type="button"
            aria-pressed={group === "period"}
            onClick={() => group !== "period" && setWindowId(first.period)}
          >
            Recent market
          </button>
          <button
            type="button"
            aria-pressed={group === "crisis"}
            onClick={() => group !== "crisis" && setWindowId(first.crisis)}
          >
            Crises
          </button>
        </div>
        {data && replay && score && (
          <>
            <section className="panel">
              <div className="stage-head">
                <div>
                  <div className="big-score">
                    {score.survived}/{score.total}{" "}
                    <small>
                      {group === "crisis" ? "crises" : "recent periods"} survived,{" "}
                      {score.bare_survived}/{score.total} without a plan
                    </small>
                  </div>
                </div>
                {plan === "mine" && score.survived < score.total && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      leaveGoal(
                        "Backtest this flow on the real crashes, then revise it into the most crash-proof plan you can within the budget.",
                      );
                      router.push("/playground");
                    }}
                  >
                    <Sparkles size={16} />
                    Ask the agent to improve it
                  </button>
                )}
              </div>
              <ScoreGrid
                windows={data.windows.filter((w) => w.group === group)}
                selected={windowId}
                onSelect={setWindowId}
              />
              {group === "period" && (
                <p className="fine" style={{ marginTop: 14 }}>
                  As if you had opened the loan 7, 30 or 90 days before the
                  download date, {data.fetched}. Percentages show the lowest price
                  against the opening price. The periods overlap, so they are
                  scored apart from the crises.
                </p>
              )}
            </section>
            <section className="panel">
              <div className="stage-head">
                <div>
                  <h2>{replay.label}</h2>
                  <p>
                    {replay.note}. {replay.start} to {replay.end}, AVAX opened at
                    ${replay.opening_price}.
                  </p>
                </div>
              </div>
              <CrashReplay data={replay} />
            </section>
            <section className="panel" aria-label="Cost of liquidation">
              <div className="stage-head">
                <div>
                  <h2>What it cost, by Aave’s rules</h2>
                  <p>{verdict(replay)}</p>
                </div>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th></th>
                      <th>With the plan</th>
                      <th>Without a plan</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Liquidation penalty</td>
                      <td>{usd(replay.penalty_usd)}</td>
                      <td>{usd(replay.bare_penalty_usd)}</td>
                    </tr>
                    <tr>
                      <td>Worth at the end</td>
                      <td>{usd(replay.worth_usd)}</td>
                      <td>{usd(replay.bare_worth_usd)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="fine">
                Amounts are for{" "}
                {plan === "sample" ? "the example loan" : "the loan in your playground"}:{" "}
                {data.loan.collateral_avax.toLocaleString("en")} AVAX against{" "}
                {usd(data.loan.debt_usd)} with AVAX opening at{" "}
                {usd(data.loan.avax_usd)}, health factor{" "}
                {(+data.start_hf).toFixed(2)}. Worth is
                collateral minus debt plus the unspent budget, which both sides
                start with.
              </p>
            </section>
            <section className="panel">
              <h2>What the plan did</h2>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Event</th>
                      <th>HF before</th>
                      <th>HF after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replay.events.map((e, i) => (
                      <tr key={i}>
                        <td>{e.time}</td>
                        <td>{e.text}</td>
                        <td>{(+e.hf_before).toFixed(2)}</td>
                        <td>{(+e.hf_after).toFixed(2)}</td>
                      </tr>
                    ))}
                    {!replay.events.length && (
                      <tr>
                        <td colSpan={4}>The plan never had to act.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="panel">
              <h2>How to read this</h2>
              <p className="fine">
                Source: {data.source}, downloaded {data.fetched}.{" "}
                {data.limits.join(" ")} Past prices say nothing certain about
                future ones.
                {plan === "sample" &&
                  " The sample plan was chosen by searching settings on these same crises and the last 90 days, so its score is in hindsight."}
              </p>
            </section>
          </>
        )}
      </main>
      <footer>
        <Logo size={28} />
        DeFiFlow
      </footer>
    </>
  );
}

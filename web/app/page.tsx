"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Expand,
  FlaskConical,
  Rewind,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Logo from "../components/Logo";
import SiteNav from "../components/SiteNav";
import CrashReplay from "../components/CrashReplay";
import Roadmap from "../components/Roadmap";
import ScoreGrid from "../components/ScoreGrid";
import {
  priceNote,
  leaveGoal,
  runBacktest,
  sampleBudget,
  samplePlan,
  type Backtest,
} from "../lib/backtest";

const ideas = [
  "Build the most crash-proof plan you can within the budget",
  "Alert me below 1.2 and repay part of my debt",
  "Protect me using only extra collateral",
];

export default function Home() {
  const router = useRouter();
  const [goal, setGoal] = useState("");
  const [windowId, setWindowId] = useState("ftx22");
  const [data, setData] = useState<Backtest>();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let live = true;
    runBacktest(samplePlan, sampleBudget, windowId)
      .then((d) => live && setData(d))
      .catch(() => live && setOffline(true));
    return () => {
      live = false;
    };
  }, [windowId]);
  function start(text: string) {
    if (text.trim().length > 1) leaveGoal(text.trim());
    router.push("/playground");
  }
  const replay = data?.replay;
  return (
    <>
      <SiteNav />
      <main className="site">
        <section className="home-hero">
          <div className="hero-tag">
            no-code agentic workflows for the AVAX ecosystem
          </div>
          <h1>Crash-test your loan before the market does.</h1>
          <p>
            Describe a workflow or draw it. The agent builds it and replays it
            over real AVAX crashes. A contract on Avalanche enforces the budget you
            approved. We start with the workflow that cannot wait: protecting a
            loan.
          </p>
          <form
            className="goal-box"
            onSubmit={(e) => {
              e.preventDefault();
              start(goal);
            }}
          >
            <Sparkles size={18} />
            <input
              value={goal}
              maxLength={600}
              onChange={(e) => setGoal(e.target.value)}
              aria-label="What should the agent protect you from?"
              placeholder="What should the agent protect you from?"
            />
            <button className="primary" aria-label="Build the plan">
              <span className="button-label">Build my plan</span>
              <ArrowRight size={17} />
            </button>
          </form>
          <div className="goal-ideas">
            {ideas.map((idea) => (
              <button key={idea} type="button" onClick={() => start(idea)}>
                {idea}
              </button>
            ))}
          </div>
        </section>

        <section className="panel" aria-label="Crash replay">
          {replay ? (
            <>
              <div className="stage-head">
                <div>
                  <div className="eyebrow">REAL PRICES, EXAMPLE LOAN*</div>
                  <h2>{replay.label}</h2>
                  <p>
                    AVAX fell {Math.abs(Math.round(replay.drop_pct))}% from $
                    {replay.opening_price}. The lines are the loan’s health
                    factor; below 1 it is liquidated. The example is 100 AVAX
                    against 876 USD with AVAX opening at $15.
                  </p>
                </div>
                <Link href="/backtest" className="button">
                  <Rewind size={16} />
                  Test your own loan
                </Link>
              </div>
              <CrashReplay data={replay} />
              <p className="fine">{priceNote}</p>
            </>
          ) : (
            <p role="status">
              {offline
                ? "The replay needs the API. Start it with demo.py and reload."
                : "Loading real price history…"}
            </p>
          )}
        </section>

        {data && (
          <section className="panel reveal">
            <div className="stage-head">
              <div className="big-score">
                {data.crises.survived}/{data.crises.total}{" "}
                <small>
                  crises survived with the sample plan,{" "}
                  {data.crises.bare_survived}/{data.crises.total} without
                </small>
              </div>
            </div>
            <ScoreGrid
              windows={data.windows.filter((w) => w.group === "crisis")}
              selected={windowId}
              onSelect={setWindowId}
            />
            <p className="fine" style={{ marginTop: 14 }}>
              Not every crash can be survived with a limited reserve, and we show
              those too. The sample plan was tuned on these same windows. Source:{" "}
              {data.source}, downloaded {data.fetched}.
            </p>
          </section>
        )}

        <section className="step-grid reveal" aria-label="How it works">
          {[
            {
              href: "/playground",
              Icon: Sparkles,
              title: "Ask",
              text: "The agent drafts a flow, tests each draft itself and shows its steps.",
            },
            {
              href: "/playground",
              Icon: FlaskConical,
              title: "Stress-test",
              text: "Your loan after AVAX falls 10%, 20% and 30%.",
            },
            {
              href: "/backtest",
              Icon: Rewind,
              title: "Backtest",
              text: "Five crises, and the last 7, 30 and 90 days, hour by hour.",
            },
            {
              href: "/onchain",
              Icon: ShieldCheck,
              title: "Enforce",
              text: "Approve once. The guardian watches your Aave loan, the contract runs only that plan and its reserve.",
            },
          ].map(({ href, Icon, title, text }) => (
            <Link key={title} href={href}>
              <Icon size={24} />
              <h3>{title}</h3>
              <p>{text}</p>
            </Link>
          ))}
        </section>

        <section className="panel proof reveal">
          <div>
            <div className="eyebrow">EXECUTED ON AVALANCHE FUJI*</div>
            <div className="proof-hf">1.31 → 1.78</div>
            <p>
              The health factor of a loan on Aave v3 Fuji after two
              protections. The owner triggered the first, the guardian sent the
              second by itself. The threshold was set high, so no price fall was
              needed.
            </p>
            <p className="fine">
              * Testnet: real Aave v3 and transactions, test AVAX and USDC.
            </p>
          </div>
          <Link href="/onchain" className="button">
            See the transactions
            <ArrowRight size={16} />
          </Link>
        </section>

        <section
          id="demo-video"
          className="panel demo-video reveal"
          aria-labelledby="demo-video-title"
        >
          <div className="demo-video-head">
            <div>
              <div className="eyebrow">DEMO VIDEO · 2:26</div>
              <h2 id="demo-video-title">See DeFiFlow protect a loan</h2>
            </div>
            <Link href="/demo" className="button">
              <Expand size={16} />
              Watch full screen
            </Link>
          </div>
          <video
            src="/demo/defiflow-demo.mp4"
            poster="/demo/poster.jpg"
            controls
            playsInline
            preload="metadata"
          />
        </section>

        <Roadmap />
      </main>
      <footer>
        <Logo size={28} />
        DeFiFlow on Avalanche Fuji Testnet
      </footer>
    </>
  );
}

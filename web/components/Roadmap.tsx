"use client";
import { useState } from "react";
import { ArrowRight, Check, CircleDashed, Flag } from "lucide-react";
import { request } from "../lib/playground";

type Item = { text: string; fresh?: boolean };
// "fresh" marks work from after the hackathon kickoff. README section 4 has the dates.
const rows: { area: string; now: Item[]; next: string; full: string }[] = [
  {
    area: "Plan",
    now: [
      { text: "No-code canvas with a budget gate" },
      { text: "DeFiFlow AI agent that drafts, tests and revises", fresh: true },
    ],
    next: "A “sell AVAX and repay” block",
    full: "Trading workflows under the same limits",
  },
  {
    area: "Test",
    now: [
      { text: "Stress test on your own Aave loan", fresh: true },
      { text: "Replay of five real AVAX crashes and recent months", fresh: true },
    ],
    next: "Loans with several collaterals, such as BTC.b and WETH.e",
    full: "More lending protocols on Avalanche",
  },
  {
    area: "Enforce",
    now: [
      { text: "AaveGuard on Fuji: approved rules and a locked reserve", fresh: true },
      { text: "Two protections of a loan on Aave v3 Fuji", fresh: true },
    ],
    next: "An outside security review",
    full: "Protection on Avalanche mainnet",
  },
  {
    area: "Watch",
    now: [
      { text: "Guardian that can only trigger approved rules", fresh: true },
      { text: "Telegram messages to one shared chat" },
    ],
    next: "Alerts in each user’s own Telegram",
    full: "An always-on guardian as a subscription",
  },
];
const wishes = [
  { id: "mainnet", label: "Mainnet protection" },
  { id: "collateral", label: "More collaterals" },
  { id: "alerts", label: "My own Telegram alerts" },
  { id: "trading", label: "Trading workflows" },
  { id: "protocols", label: "More protocols" },
] as const;

function Wishlist() {
  const [picked, setPicked] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  async function join(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    setError("");
    try {
      await request("/wishlist", { email: email.trim(), wants: picked });
      setState("done");
    } catch (problem) {
      setError((problem as Error).message);
      setState("idle");
    }
  }
  return (
    <div className="wishlist">
      <div>
        <div className="eyebrow">FULL VERSION</div>
        <h3>What should we build first?</h3>
        <p>Pick what you need and join the wishlist.</p>
      </div>
      {state === "done" ? (
        <p className="wish-done" role="status">
          <Check size={18} />
          You are on the wishlist. Thank you.
        </p>
      ) : (
        <form onSubmit={join}>
          <div className="wish-chips" role="group" aria-label="Features you want">
            {wishes.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={picked.includes(id)}
                onClick={() =>
                  setPicked((p) =>
                    p.includes(id) ? p.filter((x) => x !== id) : [...p, id],
                  )
                }
              >
                {label}
              </button>
            ))}
          </div>
          <div className="wish-row">
            <input
              type="email"
              required
              maxLength={120}
              autoComplete="email"
              aria-label="Email address"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="button primary" disabled={state === "busy"}>
              {state === "busy" ? "Joining…" : "Join the wishlist"}
              <ArrowRight size={16} />
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <small>
            We store your email and choices, and use them only for news about the
            full version.
          </small>
        </form>
      )}
    </div>
  );
}

// What works, what comes next and where it leads, by area of the product.
export default function Roadmap() {
  return (
    <section className="panel roadmap reveal" aria-labelledby="roadmap-title">
      <div className="roadmap-head">
        <div>
          <div className="eyebrow">ROADMAP</div>
          <h2 id="roadmap-title">From hackathon build to full version</h2>
        </div>
        <span className="roadmap-key">
          <i className="new-tag">New</i> built after kickoff, 2 Dec 2026
        </span>
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Area</span>
            </th>
            <th scope="col">
              <Check size={16} /> Works today
            </th>
            <th scope="col">
              <CircleDashed size={16} /> Next
            </th>
            <th scope="col">
              <Flag size={16} /> Full version
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ area, now, next, full }) => (
            <tr key={area}>
              <th scope="row">{area}</th>
              <td data-label="Works today" className="is-now">
                <ul>
                  {now.map(({ text, fresh }) => (
                    <li key={text}>
                      {text}
                      {fresh && <i className="new-tag">New</i>}
                    </li>
                  ))}
                </ul>
              </td>
              <td data-label="Next">{next}</td>
              <td data-label="Full version">{full}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="roadmap-note">
        Protection runs on the Fuji testnet with test AVAX and test USDC. Mainnet
        loans can be loaded and tested, read-only. Next and Full version are goals,
        not finished work.
      </p>
      <Wishlist />
    </section>
  );
}

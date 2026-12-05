"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BellRing,
  ChevronDown,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  Square,
  Wand2,
} from "lucide-react";
import {
  hf,
  passed,
  type AgentStep,
  type Budget,
  type Card,
  type Message,
} from "../../lib/playground";

const ideas: { label: string; text: string; fill?: boolean }[] = [
  {
    label: "Crash-proof it",
    text: "Backtest this flow on the real crashes, then revise it into the most crash-proof plan you can within the budget.",
  },
  { label: "Where is my risk?", text: "Where is this flow weakest, and why?" },
  {
    label: "Make it cheaper",
    text: "Find a cheaper version of this flow that passes as many scenarios.",
  },
  {
    label: "Compare plans",
    text: "With my budget, which works better in real crises: repaying debt, adding collateral, or both?",
  },
  {
    label: "Live market",
    text: "What are the AVAX price and Aave's borrowing terms on Avalanche right now?",
  },
  {
    label: "Check my Aave loan",
    text: "Read my Aave loan on Avalanche and tell me how close it is to liquidation. My address is ",
    fill: true,
  },
];
const thinkingText: Record<string, string> = {
  agent: "Working on it…",
  run: "Simulating three scenarios…",
};

function Steps({ steps }: { steps: AgentStep[] }) {
  return (
    <ul className="agent-steps" aria-label="What the agent did">
      {steps.map((s, i) => (
        <li key={i} className={"step-" + s.state}>
          {s.text}
        </li>
      ))}
    </ul>
  );
}

function DataCard({ card }: { card: Card }) {
  return (
    <div className="data-card">
      <b>{card.title}</b>
      <div>
        <table>
          {card.head.length > 0 && (
            <thead>
              <tr>
                {card.head.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {card.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, n) => (
                  <td key={n}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>{card.note}</small>
    </div>
  );
}

export default function Chat({
  messages,
  mode,
  budget,
  busy,
  steps,
  locked,
  hasRun,
  onBudget,
  onSend,
  onRevise,
  onStop,
  onApply,
  onDismiss,
  onScenario,
}: {
  messages: Message[];
  mode: "off" | "llm" | "";
  budget: Budget;
  busy: string;
  steps: AgentStep[];
  locked: boolean;
  hasRun: boolean;
  onBudget: (b: Budget) => void;
  onSend: (text: string) => void;
  onRevise: () => void;
  onStop: () => void;
  onApply: (id: string) => void;
  onDismiss: (id: string) => void;
  onScenario: (index: number) => void;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    list.current?.scrollTo({
      top: list.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, busy, steps, open]);
  function send() {
    const value = text.trim();
    if (value.length < 2 || locked) return;
    onSend(value);
    setText("");
  }
  const thinking = thinkingText[busy] ?? "";
  const limit = (value: string, max: number, places: number) =>
    Number(Math.max(0, Math.min(max, +value || 0)).toFixed(places));
  return (
    <section className="ws-chat ws-float" aria-label="Agent chat">
      <header className="chat-head">
        <span className="chat-agent">
          <Sparkles size={16} />
          Strategy agent
          {mode && (
            <em className="meta-tag">
              {mode === "llm" ? "DeFiFlow AI" : "Off, no AI key"}
            </em>
          )}
        </span>
        <span
          className="chat-budget"
          title="Upper limits enforced by the server, whatever the agent proposes"
        >
          <ShieldCheck size={15} />
          Budget
          <label>
            <span className="sr">Repayment limit in USD</span>≤
            <input
              type="number"
              min={0}
              step="any"
              value={budget.repay_usd}
              disabled={locked}
              onChange={(e) =>
                onBudget({ ...budget, repay_usd: limit(e.target.value, 1e6, 2) })
              }
            />
            USD
          </label>
          <label>
            <span className="sr">Collateral limit in AVAX</span>≤
            <input
              type="number"
              min={0}
              step="any"
              value={budget.add_avax}
              disabled={locked}
              onChange={(e) =>
                onBudget({ ...budget, add_avax: limit(e.target.value, 1e5, 4) })
              }
            />
            AVAX
          </label>
        </span>
        <button
          className="icon-btn"
          aria-expanded={open}
          aria-label={open ? "Collapse chat" : "Expand chat"}
          onClick={() => setOpen(!open)}
        >
          <ChevronDown size={18} className={open ? "" : "flip"} />
        </button>
      </header>
      {open && (
        <div className="chat-log" ref={list} aria-live="polite">
          {messages.map((m) => (
            <article key={m.id} className={"msg from-" + m.from}>
              {m.from !== "you" && (
                <span className="msg-icon" aria-hidden>
                  {m.tone === "gate" ? (
                    <ShieldCheck size={14} />
                  ) : m.tone === "alert" ? (
                    <BellRing size={14} />
                  ) : m.from === "sim" ? (
                    <FlaskConical size={14} />
                  ) : (
                    <Sparkles size={14} />
                  )}
                </span>
              )}
              <div className={"bubble" + (m.tone ? " tone-" + m.tone : "")}>
                {!!m.steps?.length && <Steps steps={m.steps} />}
                {m.tone === "gate" && <b className="label">Budget gate </b>}
                {m.text}
                {m.cards?.map((card) => (
                  <DataCard key={card.title} card={card} />
                ))}
                {m.run && (
                  <div className="msg-cases">
                    {m.run.report.scenarios.map((s, i) => (
                      <button
                        key={s.label}
                        className={s.status === "PASS" ? "pass" : "fail"}
                        onClick={() => onScenario(i)}
                      >
                        <i />
                        {s.label} · HF {hf(s.metrics.hf_after)}
                      </button>
                    ))}
                  </div>
                )}
                {m.proposal && (
                  <div className="proposal">
                    <div className="diff">
                      {m.proposal.preview.report.scenarios.map((s, i) => {
                        const before = m.proposal!.base?.report.scenarios[i];
                        return (
                          <span key={s.label}>
                            {s.label}
                            <b>
                              {before && hf(before.metrics.hf_after) + " → "}
                              {hf(s.metrics.hf_after)}
                            </b>
                            <small
                              className={s.status === "PASS" ? "pass" : "fail"}
                            >
                              {s.status === "PASS" ? "Pass" : "Fail"}
                            </small>
                          </span>
                        );
                      })}
                    </div>
                    <p className="score">
                      {m.proposal.base && passed(m.proposal.base) + "/3 → "}
                      {passed(m.proposal.preview)}/3 scenarios pass
                    </p>
                    {m.proposal.state === "open" ? (
                      <div className="row">
                        <button
                          disabled={locked}
                          className="solid-soft"
                          onClick={() => onApply(m.id)}
                        >
                          Apply revision
                        </button>
                        <button
                          disabled={locked}
                          className="plain"
                          onClick={() => onDismiss(m.id)}
                        >
                          Dismiss
                        </button>
                      </div>
                    ) : (
                      <small className="muted">
                        {
                          {
                            applied: "Applied to the canvas.",
                            dismissed: "Dismissed.",
                            stale: "The flow changed, so this proposal expired.",
                          }[m.proposal.state]
                        }
                      </small>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
          {thinking && (
            <article className="msg from-agent">
              <span className="msg-icon" aria-hidden>
                <Sparkles size={14} />
              </span>
              <div className="bubble">
                {busy === "agent" && !!steps.length && <Steps steps={steps} />}
                <span className="thinking">
                  <i />
                  <i />
                  <i />
                  {thinking}
                </span>
              </div>
            </article>
          )}
        </div>
      )}
      {open && mode === "llm" && !busy && (
        <div className="chat-ideas">
          {ideas.map((idea) => (
            <button
              key={idea.label}
              disabled={locked}
              onClick={() => {
                if (!idea.fill) return onSend(idea.text);
                // The user adds their address, then sends it.
                setText(idea.text);
                input.current?.focus();
              }}
            >
              {idea.label}
            </button>
          ))}
        </div>
      )}
      <div className="chat-input">
        <textarea
          ref={input}
          rows={1}
          maxLength={1200}
          value={text}
          aria-label="Message the strategy agent"
          placeholder="Ask for a flow or a change: “Lower the repayment to 80 USD”"
          disabled={locked}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button
          className="chip"
          disabled={locked}
          onClick={onRevise}
          title="Propose a fix within budget from the simulation traces"
        >
          <Wand2 size={15} />
          {hasRun ? "Revise from traces" : "Suggest revision"}
        </button>
        {busy === "agent" ? (
          <button className="send" aria-label="Stop the agent" onClick={onStop}>
            <Square size={14} />
          </button>
        ) : (
        <button
          className="send"
          aria-label="Send"
          disabled={locked || text.trim().length < 2}
          onClick={send}
        >
          <ArrowUp size={18} />
        </button>
        )}
      </div>
    </section>
  );
}

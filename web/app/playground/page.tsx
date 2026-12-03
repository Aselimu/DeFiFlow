"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BellRing,
  Download,
  FlaskConical,
  History,
  Play,
  RotateCcw,
  Send,
} from "lucide-react";
import Logo from "../../components/Logo";
import Chat from "../../components/studio/Chat";
import LoanBar from "../../components/studio/LoanBar";
import Inspector from "../../components/studio/Inspector";
import TimeMachine from "../../components/studio/TimeMachine";
import Vault from "../../components/studio/Vault";
import { takeGoal } from "../../lib/backtest";
import {
  aaveLoan,
  demoLoan,
  rescale,
  sampleBase,
  terms,
  valid,
  type Loan,
} from "../../lib/loan";
import { recordRun, studioKey } from "../../lib/runs";
import {
  askAgent,
  catalog,
  hf,
  history,
  layout,
  passed,
  ports,
  portText,
  request,
  startBudget,
  template,
  valueText,
  wire,
  type AgentStep,
  type Budget,
  type CanvasNode,
  type Graph,
  type Kind,
  type Message,
  type Run,
} from "../../lib/playground";
import "../studio.css";
import "../workspace.css";

function Tile({ data }: NodeProps<CanvasNode>) {
  const Icon = catalog[data.kind].icon;
  return (
    <div className={"pg-tile tone-" + data.kind}>
      {data.kind !== "start" && (
        <Handle type="target" position={Position.Left} />
      )}
      <span className="tile-icon">
        <Icon size={15} />
      </span>
      <strong>{catalog[data.kind].label}</strong>
      <small>{valueText(data)}</small>
      {ports(data.kind).map((port, i) => (
        <div key={port}>
          {data.kind === "condition" && (
            <i style={{ top: i ? "70%" : "27%" }}>{portText(port)}</i>
          )}
          <Handle
            type="source"
            id={port}
            position={Position.Right}
            style={{
              top: data.kind === "condition" ? (i ? "78%" : "34%") : "50%",
            }}
          />
        </div>
      ))}
    </div>
  );
}
const nodeTypes = { block: Tile };
const key = studioKey;
// Keep the graph inside the canvas area the floating cards leave free.
const fitPadding = () => {
  const chat = document.querySelector<HTMLElement>(".ws-chat");
  const stack = window.innerWidth > 900;
  return {
    top: "90px",
    right: `${stack ? 380 : 24}px`,
    bottom: `${chat ? chat.offsetHeight + 40 : 260}px`,
    left: "100px",
  } as const;
};
const greeting: Message = {
  id: "hello",
  from: "agent",
  text: "Tell me what to protect and I’ll build the flow, or ask me to change the one on the canvas. I test every draft in three scenarios before you see it, and the budget is enforced in code, so I can’t exceed it.",
};
let counter = 0;
const uid = () => Date.now().toString(36) + (counter++).toString(36);

function Editor() {
  const [nodes, setNodes, changeNodes] = useNodesState<CanvasNode>(
    layout(template),
  );
  const [edges, setEdges, changeEdges] = useEdgesState(
    template.edges.map(wire),
  );
  const [selected, select] = useState("");
  const [budget, setBudget] = useState<Budget>(startBudget);
  const [loan, setLoan] = useState<Loan>(sampleBase);
  const [mode, setMode] = useState<"off" | "llm" | "">("");
  const [telegram, setTelegram] = useState<{ ready: boolean; bot?: string }>({
    ready: false,
  });
  const [busy, setBusy] = useState("");
  const [wallet, setWallet] = useState(false);
  const [ready, setReady] = useState(false);
  const [loanReady, setLoanReady] = useState(false);
  const [loanMissing, setLoanMissing] = useState(false);
  const [run, setRun] = useState<Run>();
  const [previous, setPrevious] = useState<Run>();
  const [scenario, setScenario] = useState(0);
  const [messages, setMessages] = useState<Message[]>([greeting]);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const abort = useRef<AbortController>(null);
  const [reveal, setReveal] = useState(0);
  const [replayPath, setReplayPath] = useState<string[] | null>(null);
  const flow = useReactFlow();
  // Wait a moment so React Flow has measured newly placed nodes.
  const fit = () =>
    setTimeout(() => {
      void flow.fitView({
        padding: fitPadding(),
        maxZoom: 1.15,
        duration: 400,
      });
    }, 60);
  const active = nodes.find((n) => n.id === selected);
  const held = !!busy || wallet || (!loanReady && !loanMissing);
  // Nothing is tested or changed before there is a loan to test it on.
  const locked = held || !loanReady;
  const graph: Graph = {
    nodes: nodes.map((n) => n.data),
    edges: edges.map((e) => ({
      source: e.source,
      port: e.sourceHandle ?? "next",
      target: e.target,
    })),
  };
  const sign = (g: Graph, l: Loan) => JSON.stringify([g, terms(l)]);
  const signature = sign(graph, loan);
  const last = useRef(signature);
  const result =
    signature === last.current ? run?.report.scenarios[scenario] : undefined;
  const step = result?.steps.find((s) => s.id === selected);
  const say = (m: Omit<Message, "id">) =>
    setMessages((ms) => [...ms.slice(-40), { ...m, id: uid() }]);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((v) => setMode(v.agent_mode === "llm" ? "llm" : "off"))
      .catch(() =>
        say({
          from: "agent",
          tone: "error",
          text: "The API is unreachable. Start both services with demo.py.",
        }),
      );
    fetch("/api/alerts/status")
      .then((r) => r.json())
      .then((v) =>
        setTelegram({ ready: !!v.telegram, bot: v.bot ?? undefined }),
      )
      .catch(() => {});
    let kept: Loan | undefined;
    let canvas = { graph: template, budget: startBudget, loan: sampleBase };
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        saved &&
        Array.isArray(saved.nodes) &&
        saved.nodes.every(
          (n: CanvasNode) =>
            n.type === "block" && n.data?.kind in catalog && n.position,
        ) &&
        Array.isArray(saved.edges)
      ) {
        setNodes(saved.nodes);
        setEdges(saved.edges);
        if (
          Number.isFinite(saved.budget?.repay_usd) &&
          Number.isFinite(saved.budget?.add_avax)
        )
          setBudget(saved.budget);
        if (saved.loan && valid(saved.loan)) {
          setLoan(saved.loan);
          if (saved.loan.source !== "example") kept = saved.loan;
          canvas = {
            graph: {
              nodes: saved.nodes.map((n: CanvasNode) => n.data),
              edges: saved.edges.map((e: Edge) => ({
                source: e.source,
                port: e.sourceHandle ?? "next",
                target: e.target,
              })),
            },
            budget: saved.budget ?? startBudget,
            loan: saved.loan,
          };
        }
      }
    } catch {}
    // Typed numbers stay as they are. A kept Aave loan is refreshed, and still shown when the read fails.
    if (kept) {
      const { source, address } = kept;
      if (address && (source === "fuji" || source === "mainnet"))
        aaveLoan(source, address)
          .then(setLoan)
          .catch(() => {})
          .finally(() => setLoanReady(true));
      else setLoanReady(true);
    } else
      demoLoan()
        .then((l) => {
          const sized = rescale(canvas.graph, canvas.budget, canvas.loan, l);
          const values = new Map(sized.graph.nodes.map((n) => [n.id, n]));
          setNodes((ns) =>
            ns.map((n) => ({ ...n, data: values.get(n.id) ?? n.data })),
          );
          setBudget(sized.budget);
          setLoan(l);
          setLoanReady(true);
        })
        .catch((e) => {
          setLoanMissing(true);
          say({
            from: "agent",
            tone: "error",
            text: `Our live Fuji loan could not be read: ${e.message} Load an Aave address or type a loan at the top.`,
          });
        });
    fit();
    setReady(true);
    // Restore once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (ready && loanReady) {
      try {
        localStorage.setItem(
          key,
          JSON.stringify({ nodes, edges, budget, loan }),
        );
      } catch {}
    }
  }, [ready, loanReady, nodes, edges, budget, loan]);
  useEffect(() => {
    if (last.current !== signature) {
      last.current = signature;
      setRun(undefined);
      setPrevious(undefined);
      setMessages((ms) =>
        ms.map((m) =>
          m.proposal?.state === "open"
            ? { ...m, proposal: { ...m.proposal, state: "stale" } }
            : m,
        ),
      );
    }
  }, [signature]);

  // After a run, light the path up block by block.
  const pathLength = result?.steps.length ?? 0;
  useEffect(() => {
    if (!pathLength) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setReveal(pathLength);
      return;
    }
    setReveal(1);
    const timer = setInterval(
      () => setReveal((n) => (n < pathLength ? n + 1 : n)),
      260,
    );
    return () => clearInterval(timer);
  }, [run, scenario, pathLength]);
  // A goal typed on the home page starts the agent once the saved canvas and the loan are there.
  useEffect(() => {
    if (!ready || !loanReady) return;
    const goal = takeGoal();
    if (goal) void send(goal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, loanReady]);
  const lit = result?.steps.slice(0, reveal);
  const blockClass = (id: string) => {
    if (replayPath) return replayPath.includes(id) ? "visited" : "skipped";
    if (!result) return "";
    if (lit?.some((s) => s.id === id)) return "visited";
    return result.steps.some((s) => s.id === id) ? "" : "skipped";
  };

  function replace(g: Graph) {
    last.current = sign(g, loan);
    setNodes(layout(g));
    setEdges(g.edges.map(wire));
    select("");
    fit();
  }
  // A new loan can be a thousand times smaller or larger, so the plan and budget follow its size.
  function changeLoan(next: Loan) {
    setRun(undefined);
    setPrevious(undefined);
    setLoan(next);
    setLoanReady(true);
    const near = (a: number, b: number) => a / b < 2 && b / a < 2;
    if (
      near(next.debt_usd, loan.debt_usd) &&
      near(next.collateral_avax, loan.collateral_avax)
    )
      return;
    const sized = rescale(graph, budget, loan, next);
    const same = JSON.stringify(sized) === JSON.stringify({ graph, budget });
    if (same) return;
    setBudget(sized.budget);
    replace(sized.graph);
    last.current = ""; // open proposals were tested on the other loan
    say({
      from: "sim",
      text: `Loan changed. Amounts and budget were resized to it: up to ${sized.budget.repay_usd} USD and ${sized.budget.add_avax} AVAX.`,
    });
  }
  function connect(source: string, port: string, target: string) {
    setEdges((es) => [
      ...es.filter((e) => e.source !== source || e.sourceHandle !== port),
      ...(target ? [wire({ source, port, target })] : []),
    ]);
  }
  function add(kind: Kind) {
    const id = kind + "-" + crypto.randomUUID().slice(0, 6);
    const position = flow.screenToFlowPosition({
      x: window.innerWidth * 0.4,
      y: window.innerHeight * 0.35,
    });
    setNodes((ns) => [
      ...ns,
      {
        id,
        type: "block",
        data: {
          id,
          kind,
          value:
            (kind === "repay"
              ? budget.repay_usd
              : kind === "add"
                ? budget.add_avax
                : 0) || catalog[kind].value,
        },
        position,
      },
    ]);
    select(id);
  }
  function remove() {
    setNodes((ns) => ns.filter((n) => n.id !== selected));
    setEdges((es) =>
      es.filter((e) => e.source !== selected && e.target !== selected),
    );
    select("");
  }
  function focusRun(r: Run) {
    const failing = r.report.scenarios.findIndex((s) => s.status !== "PASS");
    setScenario(failing < 0 ? 0 : failing);
  }
  async function guarded(task: string, work: () => Promise<void>) {
    setBusy(task);
    try {
      await work();
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        say({ from: "agent", text: "Stopped. Nothing was changed." });
        return;
      }
      const text = (e as Error).message;
      const gate = text.startsWith("Budget gate");
      say({
        from: "agent",
        tone: gate ? "gate" : "error",
        text: gate ? text.replace(/^Budget gate\s*/, "") : text,
      });
    } finally {
      setBusy("");
    }
  }
  const simulate = () =>
    guarded("run", async () => {
      const r = await request<Run>("run", { graph, loan: terms(loan) });
      recordRun(r, graph, budget, loan, "run");
      setRun(r);
      setPrevious(undefined);
      focusRun(r);
      const fails = r.report.scenarios.filter((s) => s.status !== "PASS");
      const alerts = r.report.scenarios.filter((s) =>
        s.steps.some((x) => x.alert),
      ).length;
      say({
        from: "sim",
        run: r,
        text:
          `${passed(r)}/3 scenarios passed. ` +
          (fails.length
            ? fails.map((s) => s.label + ": " + s.reason).join(" ")
            : "The position stays above the 1.05 target everywhere.") +
          (alerts ? ` The alert block was reached in ${alerts}/3.` : ""),
      });
    });
  const ask = (text: string) =>
    guarded("agent", async () => {
      const seen: AgentStep[] = [];
      setSteps([]);
      abort.current = new AbortController();
      const answer = await askAgent(
        { message: text, history: history(messages), graph, budget, loan: terms(loan) },
        (step) => {
          seen.push(step);
          setSteps([...seen]);
        },
        abort.current.signal,
      );
      const reply = { from: "agent" as const, text: answer.text, steps: seen, cards: answer.cards };
      if (!answer.flow) {
        if (!answer.run) return say(reply);
        const r = await request<Run>("run", { graph, loan: terms(loan) });
        recordRun(r, graph, budget, loan, "run");
        setRun(r);
        setPrevious(undefined);
          focusRun(r);
        return say({ ...reply, run: r });
      }
      const next = answer.flow.graph;
      const preview = await request<Run>("run", {
        graph: next,
        loan: terms(loan),
      });
      if (answer.flow.mode === "new") {
        replace(next);
        recordRun(preview, next, budget, loan, "run");
        setRun(preview);
        setPrevious(undefined);
        focusRun(preview);
        return say({ ...reply, run: preview });
      }
      // A half-finished canvas cannot run, so its repair has no "before" to compare with.
      const base =
        run ?? (await request<Run>("run", { graph, loan: terms(loan) }).catch(() => undefined));
      say({ ...reply, proposal: { graph: next, base, preview, state: "open" } });
    });
  const revise = () =>
    send(
      "Revise the current flow so it passes all three scenarios within the budget.",
    );
  function send(text: string) {
    say({ from: "you", text });
    // Exact commands skip the agent; everything else is its call.
    const t = text.toLocaleLowerCase("en").replace(/[.!]+$/, "");
    if (/^(run|test|simulate)$/.test(t)) return simulate();
    return ask(text);
  }
  function settle(id: string, apply: boolean) {
    const m = messages.find((x) => x.id === id);
    if (!m?.proposal) return;
    if (apply) {
      setPrevious(m.proposal.base);
      recordRun(m.proposal.preview, m.proposal.graph, budget, loan, "revision");
      replace(m.proposal.graph);
      setRun(m.proposal.preview);
      focusRun(m.proposal.preview);
    }
    setMessages((ms) =>
      ms.map((x) =>
        x.id === id && x.proposal
          ? {
              ...x,
              proposal: {
                ...x.proposal,
                state: apply ? "applied" : "dismissed",
              },
            }
          : x,
      ),
    );
  }
  function download() {
    if (!run) return;
    const url = URL.createObjectURL(
      new Blob([run.json], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "defiflow-report.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const shown = run && result;
  return (
    <main className="workspace">
      <div className="flow-surface" aria-label="Editable flow">
        <ReactFlow
          nodes={nodes.map((n) => ({
            ...n,
            className: [
              selected === n.id ? "inspected" : "",
              blockClass(n.id),
            ].join(" "),
          }))}
          edges={edges.map((e) => {
            const taken = replayPath
              ? replayPath.some(
                  (id, i) => id === e.source && replayPath[i + 1] === e.target,
                )
              : lit?.some(
                  (s) =>
                    s.id === e.source &&
                    s.target === e.target &&
                    s.port === e.sourceHandle,
                );
            return {
              ...e,
              animated: taken,
              className: taken ? "taken" : result || replayPath ? "idle" : "",
            };
          })}
          nodeTypes={nodeTypes}
          onNodesChange={locked ? undefined : changeNodes}
          onEdgesChange={locked ? undefined : changeEdges}
          nodesDraggable={!locked}
          nodesConnectable={!locked}
          deleteKeyCode={locked ? null : ["Backspace", "Delete"]}
          onNodeClick={(_, n) => select(n.id)}
          onPaneClick={() => select("")}
          onConnect={(c) => {
            if (!locked && c.source !== c.target)
              connect(c.source, c.sourceHandle ?? "next", c.target);
          }}
          minZoom={0.2}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1.4}
            color="#cfd2da"
          />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>

      <div className="ws-topline">
        <header className="ws-top ws-float">
          <Link className="brand" href="/">
            <Logo size={32} />
            DeFiFlow
          </Link>
          <span className="divider" />
          <span className="flow-name">AVAX risk flow</span>
          <button
            className="icon-btn"
            title="Reset to the sample flow"
            aria-label="Reset to the sample flow"
            disabled={locked}
            onClick={() => {
              const sized = rescale(
                template,
                startBudget,
                sampleBase,
                loan,
              );
              replace(sized.graph);
              setBudget(sized.budget);
              setRun(undefined);
              setPrevious(undefined);
            }}
          >
            <RotateCcw size={16} />
          </button>
          <Link
            className="icon-btn"
            href="/runs"
            title="Run history"
            aria-label="Run history"
          >
            <History size={16} />
          </Link>
        </header>
        <LoanBar
          loan={loanReady ? loan : undefined}
          missing={loanMissing}
          locked={held}
          onLoan={changeLoan}
        />
      </div>

      <nav className="ws-dock ws-float" aria-label="Add block">
        {(Object.keys(catalog) as Kind[]).map((k) => {
          const Icon = catalog[k].icon;
          return (
            <button
              key={k}
              className="dock-btn"
              disabled={locked || nodes.length >= 32}
              onClick={() => add(k)}
              aria-label={"Add " + catalog[k].label}
              data-tip={catalog[k].label}
            >
              <Icon size={17} />
            </button>
          );
        })}
      </nav>

      <aside className="ws-stack">
        <section className="ws-card ws-float run-card">
          <header className="card-head">
            <span>
              <FlaskConical size={15} />
              Stress test*
            </span>
            {run && (
              <button
                className="icon-btn"
                onClick={download}
                title="Download report JSON"
                aria-label="Download report JSON"
              >
                <Download size={16} />
              </button>
            )}
          </header>
          <button
            className="primary run-btn"
            disabled={locked}
            onClick={simulate}
          >
            <Play size={16} />
            {busy === "run" ? "Simulating…" : "Run flow"}
          </button>
          {shown ? (
            <>
              <div className="cases" role="tablist">
                {run.report.scenarios.map((s, i) => (
                  <button
                    role="tab"
                    aria-selected={scenario === i}
                    key={s.label}
                    onClick={() => setScenario(i)}
                    className={s.status === "PASS" ? "pass" : "fail"}
                  >
                    <i />
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="hf-big">
                <div>
                  <small>Health factor</small>
                  <b>{hf(result.metrics.hf_after)}</b>
                  {previous && (
                    <small className="muted">
                      was{" "}
                      {hf(previous.report.scenarios[scenario].metrics.hf_after)}
                    </small>
                  )}
                </div>
                <span
                  className={
                    "status-tag " + (result.status === "PASS" ? "pass" : "fail")
                  }
                >
                  {result.status === "PASS" ? "Pass" : "Fail"}
                </span>
              </div>
              <div className="meter" aria-hidden>
                <span
                  style={{
                    width:
                      Math.min(
                        100,
                        (Number(result.metrics.hf_after) / 1.6) * 100,
                      ) + "%",
                  }}
                  className={result.status === "PASS" ? "pass" : "fail"}
                />
                <i style={{ left: (1.05 / 1.6) * 100 + "%" }} />
              </div>
              <p className="reason">
                {result.reason ?? "The position stayed above the 1.05 target."}
              </p>
              <div className="path">
                {result.steps.map((s) => {
                  const n = nodes.find((x) => x.id === s.id);
                  return (
                    <button
                      key={s.id}
                      aria-pressed={selected === s.id}
                      onClick={() => select(s.id)}
                    >
                      {n ? catalog[n.data.kind].label : s.id}
                      {s.port === "yes"
                        ? " · Yes"
                        : s.port === "no"
                          ? " · No"
                          : ""}
                    </button>
                  );
                })}
              </div>
              <p className="score">
                {passed(run)}/3 scenarios pass · target HF 1.05
              </p>
            </>
          ) : (
            <p className="hint">
              What happens to this loan if AVAX falls 10%, 20% or 30%? The path
              taken lights up on the canvas.
            </p>
          )}
          <p className="footnote">* A what-if on this loan, not a forecast.</p>
        </section>

        <TimeMachine
          graph={graph}
          budget={budget}
          loan={loan}
          locked={locked}
          onPath={setReplayPath}
        />

        {active && (
          <Inspector
            key={active.id}
            node={active}
            nodes={nodes}
            edges={edges}
            step={step}
            hasResult={!!result}
            locked={locked}
            onValue={(value) =>
              setNodes((ns) =>
                ns.map((n) =>
                  n.id === selected ? { ...n, data: { ...n.data, value } } : n,
                ),
              )
            }
            onConnect={(port, target) => connect(selected, port, target)}
            onRemove={remove}
            onClose={() => select("")}
          />
        )}

        <section className="ws-card ws-float alerts-card">
          <header className="card-head">
            <span>
              <Send size={15} />
              Telegram alerts
            </span>
            <span className={"dot " + (telegram.ready ? "on" : "")}>
              {telegram.ready ? "Connected" : "Not set up"}
            </span>
          </header>
          {telegram.ready && telegram.bot && (
            <a
              className="bot-link"
              href={"https://t.me/" + telegram.bot}
              target="_blank"
              rel="noreferrer"
            >
              <BellRing size={14} />@{telegram.bot}
            </a>
          )}
          <p className="hint">
            {telegram.ready
              ? "Messages go to the one chat set on this server: when a protection runs on-chain, when a watched loan reaches an Alert block, or when its owner must act. Tests send nothing."
              : "Add TELEGRAM_BOT_TOKEN to .env and restart to get on-chain events on your phone."}
          </p>
        </section>

        <Vault
          graph={graph}
          budget={budget}
          loan={loan}
          tested={!!shown}
          telegram={telegram.ready}
          locked={held}
          onBusy={setWallet}
          onLoan={changeLoan}
        />
      </aside>

      <Chat
        messages={messages}
        mode={mode}
        budget={budget}
        busy={busy}
        steps={steps}
        locked={locked}
        hasRun={!!run}
        onBudget={setBudget}
        onSend={send}
        onRevise={revise}
        onStop={() => abort.current?.abort()}
        onApply={(id) => settle(id, true)}
        onDismiss={(id) => settle(id, false)}
        onScenario={(i) => {
          if (run) setScenario(i);
        }}
      />
    </main>
  );
}

export default function Playground() {
  return (
    <ReactFlowProvider>
      <Editor />
    </ReactFlowProvider>
  );
}

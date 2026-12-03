import {
  Play,
  Database,
  GitBranch,
  Landmark,
  Layers,
  Flag,
  BellRing,
} from "lucide-react";
import type { Node, Edge } from "@xyflow/react";
import type { Hex } from "viem";

export const catalog = {
  start: { label: "Start", icon: Play, value: 0 },
  read: { label: "Read position", icon: Database, value: 0 },
  condition: { label: "Health check", icon: GitBranch, value: 1.1 },
  alert: { label: "Alert", icon: BellRing, value: 0 },
  repay: { label: "Repay debt", icon: Landmark, value: 50 },
  add: { label: "Add collateral", icon: Layers, value: 5 },
  end: { label: "Result", icon: Flag, value: 0 },
};
export type Kind = keyof typeof catalog;
export type Block = { id: string; kind: Kind; value: number };
export type Wire = { source: string; port: string; target: string };
export type Graph = { nodes: Block[]; edges: Wire[] };
export type CanvasNode = Node<Block, "block">;
export type Step = {
  id: string;
  port: string | null;
  target: string | null;
  alert?: boolean;
  input: Record<string, string>;
  output: Record<string, string>;
};
export type Run = {
  report_hash: Hex;
  plan_hash: Hex;
  json: string;
  report: {
    scenarios: {
      label: string;
      status: string;
      reason: string | null;
      steps: Step[];
      metrics: Record<string, string>;
    }[];
  };
};
export const template: Graph = {
  nodes: [
    { id: "start", kind: "start", value: 0 },
    { id: "position", kind: "read", value: 0 },
    { id: "risk", kind: "condition", value: 1.1 },
    { id: "alert", kind: "alert", value: 0 },
    { id: "payment", kind: "repay", value: 50 },
    { id: "result", kind: "end", value: 0 },
  ],
  edges: [
    { source: "start", port: "next", target: "position" },
    { source: "position", port: "next", target: "risk" },
    { source: "risk", port: "yes", target: "alert" },
    { source: "alert", port: "next", target: "payment" },
    { source: "risk", port: "no", target: "result" },
    { source: "payment", port: "next", target: "result" },
  ],
};
// With the example loan at a 6 USD AVAX this passes the two milder falls and fails the third.
export const startBudget: Budget = { repay_usd: 50, add_avax: 20 };
export const ports = (kind: Kind) =>
  kind === "condition" ? ["yes", "no"] : kind === "end" ? [] : ["next"];
export const portText = (port: string) =>
  ({ yes: "Yes", no: "No", next: "Next" })[port] ?? port;
export const valueText = (b: Block) =>
  b.kind === "condition"
    ? "HF < " + b.value.toLocaleString("en")
    : b.kind === "repay"
      ? b.value.toLocaleString("en", { maximumFractionDigits: 2 }) + " USD"
      : b.kind === "add"
        ? b.value.toLocaleString("en", { maximumFractionDigits: 4 }) + " AVAX"
        : b.kind === "start"
          ? "Manual trigger"
          : b.kind === "read"
            ? "AVAX loan"
            : b.kind === "alert"
              ? "Telegram message"
              : "Scenario report";
export function wire(e: Wire): Edge {
  return {
    id: e.source + ":" + e.port,
    source: e.source,
    sourceHandle: e.port,
    target: e.target,
    type: "smoothstep",
  };
}
export function layout(graph: Graph): CanvasNode[] {
  const rank = new Map<string, number>();
  function depth(id: string): number {
    const cached = rank.get(id);
    if (cached !== undefined) return cached;
    const parents = graph.edges.filter((e) => e.target === id);
    const level = parents.length
      ? 1 + Math.max(...parents.map((e) => depth(e.source)))
      : 0;
    rank.set(id, level);
    return level;
  }
  const rows = new Map<number, number>();
  return graph.nodes.map((b) => {
    const col = depth(b.id),
      row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    return {
      id: b.id,
      type: "block",
      data: b,
      position: {
        x: col * 216,
        y:
          row * 146 +
          (["repay", "add", "alert"].includes(b.kind) ? -72 : 20),
      },
    };
  });
}
export async function request<T>(path: string, body: unknown): Promise<T> {
  // Paths starting with "/" are API routes; others are playground endpoints.
  const url = path.startsWith("/") ? "/api" + path : "/api/playground/" + path;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : (data.detail?.[0]?.msg ?? "Check the API connection."),
    );
  return data;
}
export type Budget = { repay_usd: number; add_avax: number };
export type AgentStep = { text: string; state: "ok" | "warn" | "gate" };
export type Card = {
  title: string;
  head: string[];
  rows: string[][];
  note: string;
};
export type AgentResult = {
  text: string;
  cards: Card[];
  flow: { graph: Graph; mode: "new" | "revision" } | null;
  run: boolean;
};
export type Proposal = {
  graph: Graph;
  base?: Run; // missing when the canvas could not run
  preview: Run;
  state: "open" | "applied" | "dismissed" | "stale";
};
export type Message = {
  id: string;
  from: "you" | "agent" | "sim";
  text: string;
  tone?: "error" | "gate" | "alert";
  proposal?: Proposal;
  run?: Run;
  steps?: AgentStep[];
  cards?: Card[];
};
export const passed = (run: Run) =>
  run.report.scenarios.filter((s) => s.status === "PASS").length;
// The API uses 99 when no debt is left.
export const hf = (value: string) =>
  Number(value) >= 99
    ? "No debt"
    : Number(value).toLocaleString("en", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 3,
      });
// What the agent remembers: both sides of the chat and what the user did with each proposal.
export function history(messages: Message[]) {
  return messages
    .filter((m) => m.id !== "hello" && m.from !== "sim" && !m.tone)
    .slice(-12)
    .map((m) => ({
      role: m.from === "you" ? "user" : "assistant",
      text: (
        m.text.slice(0, 1900) +
        (m.proposal ? ` [Proposal status: ${m.proposal.state}]` : "")
      ).trim(),
    }))
    .filter((t) => t.text);
}
// A random id, only for the agent's hourly message limit.
function visitorId() {
  const key = "defiflow:visitor";
  try {
    const id = localStorage.getItem(key) ?? crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return "";
  }
}

// Reads the agent's answer line by line: steps first, then one result.
export async function askAgent(
  body: unknown,
  onStep: (step: AgentStep) => void,
  signal: AbortSignal,
): Promise<AgentResult> {
  const response = await fetch("/api/playground/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Visitor": visitorId() },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => ({}));
    throw Error(
      data.detail?.[0]?.msg ?? data.detail ?? "Check the API connection.",
    );
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.type === "step") onStep(event);
      else if (event.type === "error") throw Error(event.detail);
      else if (event.type === "result") return event;
    }
  }
  throw Error("The connection closed before the agent finished.");
}

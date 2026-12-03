import { fallback, terms, type Loan, type Terms } from "./loan";
import { request, type Budget, type Graph } from "./playground";

export type Group = "crisis" | "period";
export type Summary = {
  id: string;
  group: Group;
  label: string;
  note: string;
  start: string;
  end: string;
  opening_price: number;
  drop_pct: number;
  survived: boolean;
  liquidated_at: string | null;
  bare_survived: boolean;
  bare_liquidated_at: string | null;
  worst_hf: string;
  bare_worst_hf: string;
  final_hf: string | null;
  spent_usd: number;
  spent_avax: number;
  interventions: number;
  reserve_ran_out: boolean;
  penalty_usd: number;
  bare_penalty_usd: number;
  worth_usd: number;
  bare_worth_usd: number;
};
export type ReplayEvent = {
  i: number;
  type: "repay" | "add" | "alert" | "empty" | "liquidated";
  node: string | null;
  time: string;
  hf_before: string;
  hf_after: string;
  text: string;
};
export type Replay = Summary & {
  points: {
    t: number;
    price: number;
    hf: number | null;
    bare: number | null;
    path: number;
  }[];
  paths: string[][];
  events: ReplayEvent[];
  liquidated_i: number | null;
  bare_liquidated_i: number | null;
};
export type Score = { survived: number; bare_survived: number; total: number };
export type Backtest = {
  source: string;
  fetched: string;
  limits: string[];
  loan: Terms;
  start_hf: string;
  crises: Score;
  periods: Score;
  windows: Summary[];
  replay: Replay | null;
};

export const priceNote =
  "* Real hourly AVAX prices. Interest, gas, slippage and partial liquidation are not included.";
export const runBacktest = (
  graph: Graph,
  budget: Budget,
  window: string,
  loan: Loan = fallback,
) => request<Backtest>("backtest", { graph, budget, window, loan: terms(loan) });

// For the example loan in lib/loan.ts. Chosen by searching settings on these same windows, so its results are in hindsight.
export const sampleBudget: Budget = { repay_usd: 240, add_avax: 30 };
export const samplePlan: Graph = {
  nodes: [
    { id: "start", kind: "start", value: 0 },
    { id: "position", kind: "read", value: 0 },
    { id: "deep", kind: "condition", value: 1 },
    { id: "alert", kind: "alert", value: 0 },
    { id: "collateral", kind: "add", value: 30 },
    { id: "risk", kind: "condition", value: 1.15 },
    { id: "payment", kind: "repay", value: 120 },
    { id: "result", kind: "end", value: 0 },
  ],
  edges: [
    { source: "start", port: "next", target: "position" },
    { source: "position", port: "next", target: "deep" },
    { source: "deep", port: "yes", target: "alert" },
    { source: "alert", port: "next", target: "collateral" },
    { source: "deep", port: "no", target: "risk" },
    { source: "collateral", port: "next", target: "result" },
    { source: "risk", port: "yes", target: "payment" },
    { source: "risk", port: "no", target: "result" },
    { source: "payment", port: "next", target: "result" },
  ],
};

// A goal typed on the home page, picked up once by the playground. It never travels in a link,
// so nobody can make a visitor's browser start the agent.
const askKey = "defiflow:ask";
export function leaveGoal(text: string) {
  try {
    sessionStorage.setItem(askKey, text);
  } catch {}
}
export function takeGoal() {
  try {
    const text = sessionStorage.getItem(askKey);
    sessionStorage.removeItem(askKey);
    return text ?? "";
  } catch {
    return "";
  }
}

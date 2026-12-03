// Local run history: every playground run is kept in this browser so the
// Runs page can chart progress and compare two runs side by side.
import {
  catalog,
  layout,
  wire,
  type Budget,
  type Graph,
  type Run,
} from "./playground";
import type { Loan } from "./loan";

export type RunCase = {
  label: string;
  status: string;
  hf_before: string;
  hf_after: string;
  reason: string | null;
  path: string[];
  alert: boolean;
};
export type RunRecord = {
  id: string;
  at: number;
  source: "run" | "revision";
  graph: Graph;
  budget: Budget;
  loan: Loan;
  report_hash: string;
  plan_hash: string;
  cases: RunCase[];
  passed: number;
  worst: number;
};

const historyKey = "defiflow:runs:v2";
export const studioKey = "defiflow:studio:v4";
const onchainKey = (report: string) => "defiflow:onchain:" + report;

export function listRuns(): RunRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function store(runs: RunRecord[]) {
  try {
    localStorage.setItem(historyKey, JSON.stringify(runs.slice(-40)));
  } catch {}
}

export function recordRun(
  run: Run,
  graph: Graph,
  budget: Budget,
  loan: Loan,
  source: RunRecord["source"],
) {
  const kinds = Object.fromEntries(graph.nodes.map((n) => [n.id, n.kind]));
  const cases = run.report.scenarios.map((s) => ({
    label: s.label,
    status: s.status,
    hf_before: s.metrics.hf_before,
    hf_after: s.metrics.hf_after,
    reason: s.reason,
    path: s.steps.map((x) => catalog[kinds[x.id]]?.label ?? x.id),
    alert: s.steps.some((x) => x.alert),
  }));
  const runs = listRuns();
  const record: RunRecord = {
    id: Date.now().toString(36),
    at: Date.now(),
    source,
    graph,
    budget,
    loan,
    report_hash: run.report_hash,
    plan_hash: run.plan_hash,
    cases,
    passed: cases.filter((c) => c.status === "PASS").length,
    worst: Math.min(...cases.map((c) => Number(c.hf_after))),
  };
  // Re-running the same flow refreshes its entry instead of duplicating it.
  const latest = runs[runs.length - 1];
  if (latest?.report_hash === run.report_hash) {
    store([...runs.slice(0, -1), { ...latest, at: record.at }]);
  } else {
    store([...runs, record]);
  }
}

export function clearRuns() {
  store([]);
}

export const onchainTx = (report: string) => {
  try {
    return localStorage.getItem(onchainKey(report));
  } catch {
    return null;
  }
};
export const saveOnchainTx = (report: string, tx: string) => {
  try {
    localStorage.setItem(onchainKey(report), tx);
  } catch {}
};

// Put a stored flow back on the playground canvas.
export function openInPlayground(r: RunRecord) {
  localStorage.setItem(
    studioKey,
    JSON.stringify({
      nodes: layout(r.graph),
      edges: r.graph.edges.map(wire),
      budget: r.budget,
      loan: r.loan,
    }),
  );
}

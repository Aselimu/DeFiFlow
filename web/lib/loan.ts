// The loan every stress test and backtest runs on.
import type { Budget, Graph } from "./playground";

export type Terms = {
  collateral_avax: number;
  debt_usd: number;
  avax_usd: number;
  threshold_pct: number;
};
export type Network = "fuji" | "mainnet";
export type Loan = Terms & {
  source: "example" | "manual" | Network;
  address?: string;
};
export const sourceText: Record<Loan["source"], string> = {
  example: "EXAMPLE LOAN",
  manual: "YOUR NUMBERS",
  fuji: "AAVE FUJI",
  mainnet: "AAVE MAINNET",
};
// The same numbers as EXAMPLE in backend/simulator.py. Only the sample plan on the home and backtest pages uses it.
export const fallback: Loan = {
  collateral_avax: 100,
  debt_usd: 876,
  avax_usd: 15,
  threshold_pct: 73,
  source: "example",
};
// The loan size the playground's sample flow and budget were written for. They are resized from it.
export const sampleBase: Loan = { ...fallback, debt_usd: 352, avax_usd: 6 };
// Our own open loan on Aave v3 Fuji. The playground opens with it, read live.
const demoAddress = "0x969391669d849d6ec631f8f4c4263fd0f7187270";
export const terms = (l: Loan): Terms => ({
  collateral_avax: l.collateral_avax,
  debt_usd: l.debt_usd,
  avax_usd: l.avax_usd,
  threshold_pct: l.threshold_pct,
});
export const loanHf = (l: Terms) =>
  (l.collateral_avax * l.avax_usd * l.threshold_pct) / 100 / l.debt_usd;
export const valid = (l: Terms) =>
  [l.collateral_avax, l.debt_usd, l.avax_usd, l.threshold_pct].every(
    (v) => Number.isFinite(v) && v > 0,
  ) && l.threshold_pct <= 95;

async function read(path: string) {
  const response = await fetch("/api/loan/" + path, { cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : response.status === 422
          ? "Enter a full 0x address."
          : "The loan could not be read. Check the API connection.",
    );
  return data;
}

export async function aaveLoan(
  network: Network,
  address: string,
): Promise<Loan> {
  return {
    ...(await read(`${network}/${address.trim()}`)),
    source: network,
    address: address.trim().toLowerCase(),
  };
}

export const demoLoan = () => aaveLoan("fuji", demoAddress);

// Keeps a plan in proportion when the loan under it changes size.
function scaled(value: number, factor: number, places: number) {
  const raw = value * factor;
  const digits = Math.min(
    places,
    Math.max(0, 1 - Math.floor(Math.log10(raw || 1))),
  );
  return Math.max(Number(raw.toFixed(digits)), 10 ** -places);
}
// Never more than the whole debt or double the collateral.
export function rescale(graph: Graph, budget: Budget, from: Terms, to: Terms) {
  const repay = to.debt_usd / from.debt_usd;
  const add = to.collateral_avax / from.collateral_avax;
  const amount = (kind: string, v: number) =>
    !v
      ? v
      : kind === "repay"
        ? Math.min(scaled(v, repay, 2), Math.ceil(to.debt_usd * 100) / 100)
        : kind === "add"
          ? Math.min(scaled(v, add, 4), Math.ceil(to.collateral_avax * 1e4) / 1e4)
          : v;
  return {
    graph: {
      ...graph,
      nodes: graph.nodes.map((n) => ({ ...n, value: amount(n.kind, n.value) })),
    },
    budget: {
      repay_usd: amount("repay", budget.repay_usd),
      add_avax: amount("add", budget.add_avax),
    },
  };
}

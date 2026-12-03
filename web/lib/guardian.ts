import type { Address, Hex } from "viem";
import { request, type Graph } from "./playground";

export type GuardianStatus = {
  mode: "active" | "watch-only";
  problem: string | null;
  address: Address | null;
  balance: string | null;
  vault: Address | null;
  interval: number;
  always_on: boolean;
  checked: number | null;
  feed: { price: number; updated: number; address: string; stale: boolean } | null;
  reviews: boolean;
  watched: { owner: Address; state?: string; text?: string }[];
  log: {
    time: string;
    owner: Address;
    kind: string;
    text: string;
    tx?: Hex;
    telegram?: string;
    review?: string;
  }[];
};

export async function guardianStatus(): Promise<GuardianStatus> {
  const response = await fetch("/api/guardian", { cache: "no-store" });
  if (!response.ok) throw Error("The guardian is not reachable.");
  return response.json();
}
export const watchPosition = (owner: string, graph: Graph | null) =>
  request<GuardianStatus>("/guardian/watch", { owner, graph });

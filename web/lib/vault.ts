// AaveGuard and Aave v3 calls on Fuji. Reads use the public RPC, writes go through the user's wallet.
import {
  BaseError,
  ContractFunctionRevertedError,
  formatUnits,
  maxUint256,
  parseAbi,
  zeroHash,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { reader, wallet } from "./fuji";
import { terms, type Loan } from "./loan";
import { request, type Budget, type Graph } from "./playground";

// Aave v3 on Fuji. The pool and the tokens are the ones fixed in AaveGuard.
export const pool: Address = "0x8B9b2AF4afB389b4a70A474dfD4AdCD4a302bb40";
export const usdc: Address = "0x5425890298aed601595a70AB815c96711a31Bc65";
export const gateway: Address = "0x3d2ee1AB8C3a597cDf80273C684dE0036481bE3a";
export const aaveAbi = parseAbi([
  "function getUserAccountData(address) view returns (uint256 collateral, uint256 debt, uint256 available, uint256 threshold, uint256 ltv, uint256 hf)",
  "function borrow(address asset, uint256 amount, uint256 rateMode, uint16 referral, address onBehalfOf)",
  "function depositETH(address pool, address onBehalfOf, uint16 referral) payable",
]);
export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
]);
// The earlier vault held its own test loan. Only its owner's exit is kept here.
export const oldVaultAbi = parseAbi([
  "struct Position { uint256 collateral; uint256 debt; uint256 stressBps; uint256 reserveUsd; uint256 reserveAvax; bytes32 planHash; }",
  "function getPosition(address) view returns (Position)",
  "function close()",
]);

export type VaultPlan = {
  rules: { hfMin: string; hfMax: string; action: number; amount: string }[];
  reserve_usdc: string;
  reserve_avax: string;
  report_hash: Hex;
  plan_hash: Hex;
  passed: number;
};
export type Guard = { reserveUsdc: bigint; reserveAvax: bigint; planHash: Hex };
export type Account = {
  collateral: bigint; // USD, 8 decimals, as Aave reports it
  debt: bigint;
  available: bigint;
  threshold: bigint; // basis points
  hf: bigint;
  avax: bigint; // in the wallet
  usdc: bigint;
  guard: Guard | null;
};

export const units = (value: bigint | string, decimals: number, digits = 3) =>
  Number(formatUnits(BigInt(value), decimals)).toLocaleString("en", {
    maximumFractionDigits: digits,
  });
export const showHf = (value: bigint) =>
  value === maxUint256 ? "No debt" : units(value, 18);

export const planFor = (graph: Graph, budget: Budget, loan: Loan) =>
  request<VaultPlan>("/vault/plan", { graph, budget, loan: terms(loan) });

export async function readAccount(
  guard: Address,
  abi: Abi,
  owner: Address,
): Promise<Account> {
  const [aave, avax, tokens, stored] = await Promise.all([
    reader.readContract({
      address: pool,
      abi: aaveAbi,
      functionName: "getUserAccountData",
      args: [owner],
    }),
    reader.getBalance({ address: owner }),
    reader.readContract({
      address: usdc,
      abi: tokenAbi,
      functionName: "balanceOf",
      args: [owner],
    }),
    reader.readContract({
      address: guard,
      abi,
      functionName: "getGuard",
      args: [owner],
    }) as Promise<Guard>,
  ]);
  const [collateral, debt, available, threshold, , hf] = aave;
  return {
    collateral,
    debt,
    available,
    threshold,
    hf,
    avax,
    usdc: tokens,
    guard: stored.planHash === zeroHash ? null : stored,
  };
}

export const allowance = (owner: Address, spender: Address) =>
  reader.readContract({
    address: usdc,
    abi: tokenAbi,
    functionName: "allowance",
    args: [owner, spender],
  });

export async function hasOldPosition(address: Address, owner: Address) {
  const p = await reader.readContract({
    address,
    abi: oldVaultAbi,
    functionName: "getPosition",
    args: [owner],
  });
  return p.debt > 0n;
}

export async function send(
  address: Address,
  abi: Abi,
  functionName: string,
  args: unknown[] = [],
  value?: bigint,
  onSent?: (hash: Hex) => void,
) {
  const { client, account } = await wallet();
  // Simulating first means a call the contract would reject is never sent.
  const { request: call } = await reader.simulateContract({
    account,
    address,
    abi,
    functionName,
    args,
    value,
  });
  const hash = await client.writeContract(call);
  onSent?.(hash);
  const receipt = await reader.waitForTransactionReceipt({
    hash,
    timeout: 60000,
  });
  if (receipt.status !== "success")
    throw Error("The transaction was reverted on Fuji.");
  return { hash, account };
}

export const approveArgs = (p: VaultPlan) =>
  [
    BigInt(p.reserve_usdc),
    p.rules.map((r) => ({
      hfMin: BigInt(r.hfMin),
      hfMax: BigInt(r.hfMax),
      amount: BigInt(r.amount),
      action: r.action,
    })),
    p.report_hash,
    p.plan_hash,
  ] as const;

// The approved flow is kept in this browser, so the guardian can be given its alert blocks later.
const flowKey = (planHash: Hex) => "defiflow:approved:" + planHash;
export function saveApproved(planHash: Hex, graph: Graph) {
  try {
    localStorage.setItem(flowKey(planHash), JSON.stringify(graph));
  } catch {}
}
export function approvedFlow(planHash: Hex): Graph | null {
  try {
    return JSON.parse(localStorage.getItem(flowKey(planHash)) ?? "null");
  } catch {
    return null;
  }
}

// Plain words for the contract's own errors; undefined when the failure is something else.
export function rejection(error: unknown): string | undefined {
  if (!(error instanceof BaseError)) return;
  const reverted = error.walk(
    (e) => e instanceof ContractFunctionRevertedError,
  ) as ContractFunctionRevertedError | null;
  const name = reverted?.data?.errorName;
  const args = (reverted?.data?.args ?? []) as bigint[];
  switch (name) {
    case undefined:
      return;
    case "BudgetExceeded":
      return "Budget exceeded: the rule needs more than the reserve has left.";
    case "NoRuleMatches":
      return `No approved rule applies at health factor ${showHf(args[0])}.`;
    case "PlanExists":
      return "This wallet already has an approved plan. Withdraw its reserve first.";
    case "NoPlan":
      return "This wallet has no approved plan.";
    case "NoLoan":
      return "This wallet has no Aave debt to protect.";
    case "NotImproved":
      return "The action would not improve the health factor, so the contract undid it.";
    default:
      return name;
  }
}

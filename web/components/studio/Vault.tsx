"use client";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, ShieldCheck, Wallet } from "lucide-react";
import { parseEther, parseUnits, type Abi, type Address, type Hex } from "viem";
import {
  confirm,
  explorerAddress,
  explorerTx,
  InvalidReceipt,
  loadConfig,
  submitDeployment,
  wallet,
  type Config,
  type Pending,
} from "../../lib/fuji";
import {
  guardianStatus,
  watchPosition,
  type GuardianStatus,
} from "../../lib/guardian";
import { aaveLoan, type Loan } from "../../lib/loan";
import { request, type Budget, type Graph } from "../../lib/playground";
import { saveOnchainTx } from "../../lib/runs";
import {
  aaveAbi,
  allowance,
  approveArgs,
  approvedFlow,
  gateway,
  hasOldPosition,
  oldVaultAbi,
  planFor,
  pool,
  readAccount,
  rejection,
  saveApproved,
  send,
  showHf,
  tokenAbi,
  units,
  usdc,
  type Account,
} from "../../lib/vault";

const deployKey = "defiflow:43113:pending-deploy:v3";
// The suggested debt keeps a new loan clear of liquidation.
const START_HF = 1.3;

export default function Vault({
  graph,
  budget,
  loan,
  tested,
  telegram,
  locked,
  onBusy,
  onLoan,
}: {
  graph: Graph;
  budget: Budget;
  loan: Loan;
  tested: boolean;
  telegram: boolean;
  locked: boolean;
  onBusy: (value: boolean) => void;
  onLoan: (loan: Loan) => void;
}) {
  const [config, setConfig] = useState<Config>();
  const [owner, setOwner] = useState<Address>();
  const [data, setData] = useState<Account>();
  const [old, setOld] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ text: string; rejected?: boolean }>();
  const [tx, setTx] = useState<Hex>();
  const [guardian, setGuardian] = useState<GuardianStatus>();
  const [supply, setSupply] = useState("1");
  const [borrow, setBorrow] = useState("");

  const refresh = useCallback(async (c: Config, who: Address) => {
    if (c.address) setData(await readAccount(c.address, c.abi, who));
  }, []);
  useEffect(() => {
    loadConfig()
      .then(setConfig)
      .catch((e) => setNote({ text: e.message }));
  }, []);

  // Prices and the guardian change the loan at any time, so a protected one is read again.
  const guarded = !!data?.guard;
  useEffect(() => {
    if (!guarded || !owner || !config) return;
    const load = () => {
      guardianStatus().then(setGuardian, () => setGuardian(undefined));
      refresh(config, owner).catch(() => {});
    };
    load();
    const timer = setInterval(load, 6000);
    return () => clearInterval(timer);
  }, [guarded, owner, config, refresh]);
  const watched = guardian?.watched.find(
    (w) => w.owner.toLowerCase() === owner?.toLowerCase(),
  );

  async function run(label: string, work: () => Promise<string | void>) {
    setBusy(label);
    onBusy(true);
    setNote(undefined);
    setTx(undefined);
    try {
      const text = await work();
      if (text) setNote({ text });
    } catch (e) {
      const refused = rejection(e);
      const error = e as { shortMessage?: string; message?: string };
      setNote(
        refused
          ? { text: refused, rejected: true }
          : { text: error.shortMessage || error.message || "Wallet error." },
      );
    } finally {
      setBusy("");
      onBusy(false);
    }
  }

  const connect = () =>
    run("Connecting…", async () => {
      const { account } = await wallet();
      setOwner(account);
      if (config!.previous)
        setOld(await hasOldPosition(config!.previous, account));
      await refresh(config!, account);
    });

  const closeOld = () =>
    run("Closing…", async () => {
      await send(config!.previous!, oldVaultAbi, "close", [], undefined, setTx);
      setOld(false);
      return "Old position closed. The test AVAX is back in your wallet.";
    });

  const deploy = () =>
    run("Deploying…", async () => {
      // A deployment that outlived a page reload is checked again, never sent twice.
      const saved = sessionStorage.getItem(deployKey);
      const pending: Pending = saved
        ? JSON.parse(saved)
        : await submitDeployment();
      sessionStorage.setItem(deployKey, JSON.stringify(pending));
      setTx(pending.hash);
      try {
        const { address } = await confirm(pending, config!.abi);
        sessionStorage.removeItem(deployKey);
        const next = { ...config!, address };
        setConfig(next);
        setOwner(pending.account);
        await refresh(next, pending.account);
        return "Contract deployed and its code verified. Put its address in web/public/fuji.json so the guardian and other browsers use it.";
      } catch (e) {
        if (e instanceof InvalidReceipt) sessionStorage.removeItem(deployKey);
        throw e;
      }
    });

  // Every write follows the same path: simulate, sign, wait, read the account again.
  async function write(
    address: Address,
    abi: Abi,
    name: string,
    args: unknown[] = [],
    value?: bigint,
  ) {
    const result = await send(address, abi, name, args, value, setTx);
    setOwner(result.account);
    await refresh(config!, result.account);
    return result.hash;
  }
  const guardCall = (name: string, args: unknown[] = [], value?: bigint) =>
    write(config!.address!, config!.abi, name, args, value);

  const supplyAvax = () =>
    run("Supplying…", async () => {
      await write(
        gateway,
        aaveAbi,
        "depositETH",
        [pool, owner, 0],
        parseEther(supply),
      );
      return "AVAX supplied to Aave from your wallet.";
    });

  const limit = data
    ? Math.min(
        Number(data.available) / 1e8,
        (Number(data.collateral) * Number(data.threshold)) / 1e12 / START_HF,
      )
    : 0;
  const suggested = (Math.floor(limit * 100) / 100).toFixed(2);
  const borrowUsdc = () =>
    run("Borrowing…", async () => {
      await write(pool, aaveAbi, "borrow", [
        usdc,
        parseUnits(borrow || suggested, 6),
        2n,
        0,
        owner,
      ]);
      setBorrow("");
      // The API can read a node that is a second behind. The "Test on this loan" button stays then.
      await testOwn().catch(() => {});
      return "USDC borrowed. The loan is in your own Aave account.";
    });

  const testOwn = async () => onLoan(await aaveLoan("fuji", owner!));

  const approve = () =>
    run("Approving…", async () => {
      const plan = await planFor(graph, budget, loan);
      const reserve = BigInt(plan.reserve_usdc);
      if (reserve > data!.usdc)
        throw Error(
          `The reserve needs ${units(reserve, 6, 2)} USDC and the wallet has ${units(data!.usdc, 6, 2)}. Lower the budget or use the Circle faucet.`,
        );
      if (BigInt(plan.reserve_avax) >= data!.avax)
        throw Error(
          `The reserve needs ${units(plan.reserve_avax, 18)} AVAX plus gas and the wallet has ${units(data!.avax, 18)}.`,
        );
      if (reserve > (await allowance(owner!, config!.address!))) {
        setBusy("Approve USDC (1/2)…");
        await write(usdc, tokenAbi, "approve", [config!.address, reserve]);
        setBusy("Lock reserve (2/2)…");
      }
      const hash = await guardCall(
        "approvePlan",
        [...approveArgs(plan)],
        BigInt(plan.reserve_avax),
      );
      saveOnchainTx(plan.report_hash, hash);
      saveApproved(plan.plan_hash, graph);
      return `Plan approved on-chain with ${plan.rules.length} rule${plan.rules.length > 1 ? "s" : ""} (${plan.passed}/3 scenarios passed).`;
    });

  const protect = () =>
    run("Protecting…", async () => {
      const hash = await guardCall("protect", [owner]);
      if (!telegram) return "Protection executed.";
      try {
        const r = await request<{
          telegram: { state: string; detail?: string };
        }>("/vault/notify", { tx_hash: hash });
        return r.telegram.state === "sent"
          ? "Protection executed. Sent to Telegram."
          : `Protection executed. Telegram failed: ${r.telegram.detail}`;
      } catch (e) {
        return `Protection executed. Telegram failed: ${(e as Error).message}`;
      }
    });

  const watch = () =>
    run("Enrolling…", async () => {
      const flow = approvedFlow(data!.guard!.planHash);
      setGuardian(await watchPosition(owner!, flow));
      return flow
        ? "The guardian now watches this loan and the plan’s alert blocks."
        : "The guardian now watches this loan. This browser does not have the approved flow, so its alert blocks are off.";
    });

  const off = !!busy || locked;
  const safe = !!data && data.hf >= parseEther("1.05");
  const mine =
    loan.source === "fuji" && loan.address === owner?.toLowerCase();
  return (
    <section className="ws-card ws-float vault-card">
      <header className="card-head">
        <span>
          <ShieldCheck size={15} />
          On-chain protection
        </span>
        <em className="label">FUJI TESTNET</em>
      </header>
      {!config ? null : !config.address ? (
        <>
          <p className="hint">
            The contract protects your own Aave v3 loan. It never holds the loan,
            only the reserve you lock and the rules you approve. It is deployed
            once.
          </p>
          <button className="run-btn" disabled={off} onClick={deploy}>
            <Wallet size={15} />
            {busy || "Deploy contract"}
          </button>
          {!owner && config.previous && (
            <button className="plain" disabled={off} onClick={connect}>
              Connect wallet to check the old vault
            </button>
          )}
        </>
      ) : !owner ? (
        <>
          <p className="hint">Connect your wallet to see your Aave loan.</p>
          <button className="run-btn" disabled={off} onClick={connect}>
            <Wallet size={15} />
            {busy || "Connect wallet"}
          </button>
        </>
      ) : !data ? (
        <button
          className="run-btn"
          disabled={off}
          onClick={() => run("Reading…", () => refresh(config, owner))}
        >
          {busy || "Read my loan"}
        </button>
      ) : (
        <>
          {data.debt > 0n && (
            <>
              <div className="hf-big">
                <div>
                  <small>Health factor on Aave</small>
                  <b>{showHf(data.hf)}</b>
                </div>
                <span className={"status-tag " + (safe ? "pass" : "fail")}>
                  {safe ? "Safe" : "At risk"}
                </span>
              </div>
              <dl className="vault-facts">
                <div>
                  <dt>Collateral</dt>
                  <dd>{units(data.collateral, 8, 2)} USD</dd>
                </div>
                <div>
                  <dt>Debt</dt>
                  <dd>{units(data.debt, 8, 2)} USD</dd>
                </div>
                <div>
                  <dt>{data.guard ? "Reserve left" : "In your wallet"}</dt>
                  <dd>
                    {units(data.guard?.reserveUsdc ?? data.usdc, 6, 2)} USDC ·{" "}
                    {units(data.guard?.reserveAvax ?? data.avax, 18)} AVAX
                  </dd>
                </div>
              </dl>
            </>
          )}
          {!data.debt && !data.guard ? (
            !data.collateral ? (
              <>
                <p className="hint">
                  No Aave loan in this wallet yet. Supply test AVAX to Aave v3 on
                  Fuji, then borrow test USDC against it.
                </p>
                <div className="vault-form">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    aria-label="AVAX to supply"
                    value={supply}
                    disabled={off}
                    onChange={(e) => setSupply(e.target.value)}
                  />
                  <button
                    className="run-btn"
                    disabled={off || !(Number(supply) > 0)}
                    onClick={supplyAvax}
                  >
                    {busy || "Supply AVAX"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="hint">
                  {units(data.collateral, 8, 2)} USD of collateral is on Aave.
                  Borrowing {suggested} USDC starts the loan at health factor{" "}
                  {START_HF} or above.
                </p>
                <div className="vault-form">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    aria-label="USDC to borrow"
                    value={borrow || suggested}
                    disabled={off}
                    onChange={(e) => setBorrow(e.target.value)}
                  />
                  <button
                    className="run-btn"
                    disabled={off || !(Number(borrow || suggested) > 0)}
                    onClick={borrowUsdc}
                  >
                    {busy || "Borrow USDC"}
                  </button>
                </div>
              </>
            )
          ) : data.guard ? (
            <>
              {!data.debt && (
                <p className="hint">
                  The loan is repaid. Your plan and its reserve are still here.
                </p>
              )}
              <button
                className="run-btn"
                disabled={off || !data.debt}
                onClick={protect}
              >
                <ShieldCheck size={15} />
                {busy || "Run protection"}
              </button>
              {guardian &&
                (watched ? (
                  <p className="hint">
                    {guardian.mode === "active"
                      ? "The guardian watches this loan and triggers the approved rule by itself."
                      : "The guardian watches in watch-only mode: it has no wallet, so you trigger protection."}
                  </p>
                ) : (
                  <button className="plain" disabled={off} onClick={watch}>
                    Let the guardian watch this loan
                  </button>
                ))}
              <button
                className="plain"
                disabled={off}
                onClick={() =>
                  run("Withdrawing…", async () => {
                    await guardCall("withdraw");
                    return "Plan ended. The reserve is back in your wallet, and the Aave loan is unchanged.";
                  })
                }
              >
                End plan and withdraw reserve
              </button>
            </>
          ) : !mine ? (
            <>
              <p className="hint">
                The tests use another loan. Test the plan on this one before you
                approve it.
              </p>
              <button
                className="run-btn"
                disabled={off}
                onClick={() => run("Reading…", testOwn)}
              >
                {busy || "Test on this loan"}
              </button>
            </>
          ) : (
            <>
              <p className="hint">
                {tested
                  ? "Approving locks your budget as the reserve. It can only go into this loan or back to you."
                  : "Run the flow on this loan first, then approve it here."}
              </p>
              <button
                className="run-btn"
                disabled={off || !tested}
                onClick={approve}
              >
                <ShieldCheck size={15} />
                {busy || "Approve plan and lock reserve"}
              </button>
            </>
          )}
        </>
      )}
      {old && (
        <button className="plain" disabled={off} onClick={closeOld}>
          Close my position in the old vault
        </button>
      )}
      {note && (
        <p role="status" className="vault-note">
          {note.rejected && <b className="label">REJECTED BY CONTRACT </b>}
          {note.text}
        </p>
      )}
      {tx && (
        <a
          className="tx"
          target="_blank"
          rel="noreferrer"
          href={explorerTx(tx)}
        >
          View transaction <ExternalLink size={13} />
        </a>
      )}
      {config?.address && (
        <p className="vault-address">
          <small className="muted">AaveGuard contract</small>
          <a
            target="_blank"
            rel="noreferrer"
            href={explorerAddress(config.address)}
          >
            {config.address}
          </a>
        </p>
      )}
    </section>
  );
}

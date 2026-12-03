"use client";
import { useState } from "react";
import { ChevronDown, Wallet } from "lucide-react";
import {
  aaveLoan,
  demoLoan,
  loanHf,
  sourceText,
  valid,
  type Loan,
  type Network,
} from "../../lib/loan";
import { wallet } from "../../lib/fuji";

const fields = [
  { key: "collateral_avax", label: "Collateral (AVAX)" },
  { key: "debt_usd", label: "Debt (USD)" },
  { key: "avax_usd", label: "AVAX price (USD)" },
  { key: "threshold_pct", label: "Liquidation threshold (%)" },
] as const;
const show = (v: number, digits = 2) =>
  v.toLocaleString("en", { maximumFractionDigits: digits });

// Shows the loan under test, and lets the user load their own or type one.
export default function LoanBar({
  loan,
  missing,
  locked,
  onLoan,
}: {
  loan?: Loan;
  missing: boolean;
  locked: boolean;
  onLoan: (loan: Loan) => void;
}) {
  const [open, setOpen] = useState(false);
  const [network, setNetwork] = useState<Network>("mainnet");
  const [address, setAddress] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(work: () => Promise<Loan>) {
    setBusy(true);
    setError("");
    try {
      onLoan(await work());
      setDraft({});
      setOpen(false);
    } catch (e) {
      const problem = e as { shortMessage?: string; message?: string };
      setError(problem.shortMessage || problem.message || "Wallet error.");
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    const value = (key: (typeof fields)[number]["key"]) =>
      Number(draft[key] ?? loan?.[key]);
    const next: Loan = {
      collateral_avax: value("collateral_avax"),
      debt_usd: value("debt_usd"),
      avax_usd: value("avax_usd"),
      threshold_pct: value("threshold_pct"),
      source: "manual",
    };
    if (!valid(next)) {
      setError("Every number must be above 0, and the threshold at most 95%.");
      return;
    }
    setError("");
    setDraft({});
    onLoan(next);
    setOpen(false);
  }
  const off = locked || busy;
  return (
    <div className="ws-loan">
      <button
        type="button"
        className="ws-position ws-float"
        aria-expanded={open}
        aria-label="Loan under test"
        onClick={() => setOpen(!open)}
      >
        {loan ? (
          <>
            <span className="wide">
              <small>Collateral</small>
              {show(loan.collateral_avax, 4)} AVAX
            </span>
            <span className="wide">
              <small>Debt</small>
              {show(loan.debt_usd)} USD
            </span>
            <span className="wide">
              <small>AVAX</small>
              {show(loan.avax_usd)} USD
            </span>
            <span>
              <small>HF</small>
              {show(loanHf(loan), 3)}
            </span>
            <em className="label">{sourceText[loan.source]}</em>
          </>
        ) : (
          <span>{missing ? "Choose a loan" : "Reading a live Aave loan…"}</span>
        )}
        <ChevronDown size={15} />
      </button>
      {open && (
        <section className="ws-card ws-float loan-card" aria-label="Choose the loan">
          {loan && (
            <p className="hf-formula">
              <b>Health factor</b> = {show(loan.collateral_avax, 4)} AVAX ×{" "}
              {show(loan.avax_usd)} USD × {show(loan.threshold_pct)}% ÷{" "}
              {show(loan.debt_usd)} USD = <b>{show(loanHf(loan), 3)}</b>
              <small>
                Collateral value × liquidation threshold ÷ debt. Aave computes it
                and may liquidate the loan below 1.
              </small>
            </p>
          )}
          <p className="hint">
            Tests run on this loan. It opens with our own loan on Aave v3 Fuji,
            read live. Load yours from Aave, read-only, or type the numbers.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load(() => aaveLoan(network, address));
            }}
          >
            <select
              aria-label="Network"
              value={network}
              disabled={off}
              onChange={(e) => setNetwork(e.target.value as Network)}
            >
              <option value="mainnet">Mainnet</option>
              <option value="fuji">Fuji</option>
            </select>
            <input
              aria-label="Wallet address"
              placeholder="0x address"
              value={address}
              disabled={off}
              onChange={(e) => setAddress(e.target.value)}
            />
            <button disabled={off || !address.trim()}>
              {busy ? "Reading…" : "Load"}
            </button>
          </form>
          <button
            type="button"
            className="run-btn"
            disabled={off}
            onClick={() =>
              load(async () => aaveLoan("fuji", (await wallet()).account))
            }
          >
            <Wallet size={15} />
            Load my Fuji loan
          </button>
          <div className="loan-fields">
            {fields.map(({ key, label }) => (
              <label className="field" key={key}>
                {label}
                <input
                  type="number"
                  step="any"
                  min="0"
                  disabled={off}
                  value={draft[key] ?? loan?.[key] ?? ""}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="loan-actions">
            <button
              type="button"
              className="plain"
              disabled={off}
              onClick={() => load(demoLoan)}
            >
              Back to our Fuji loan
            </button>
            <button
              type="button"
              className="primary"
              disabled={off || !Object.keys(draft).length}
              onClick={apply}
            >
              Use these numbers
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

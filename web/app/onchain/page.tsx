"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Bot,
  CircleCheck,
  CircleX,
  FileCode,
  LoaderCircle,
  Landmark,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { formatEther, type Address, type Hex } from "viem";
import Logo from "../../components/Logo";
import SiteNav from "../../components/SiteNav";
import GuardianPanel from "../../components/GuardianPanel";
import Glossary from "../../components/Glossary";
import { explorerAddress, explorerTx, loadConfig, reader } from "../../lib/fuji";

type Entry = { Icon: typeof LockKeyhole; title: string; text: string; hash: Hex };
// AaveGuard transactions on a real Aave v3 loan, 3 December 2026.
const guardSteps: Entry[] = [
  {
    Icon: FileCode,
    title: "AaveGuard deployed",
    text: "The code on Fuji matches our build byte for byte.",
    hash: "0x6a3380588e250b63179e1dfee85f47b6f132c248938d6e6eaf9e3d4a1d2e0288",
  },
  {
    Icon: Landmark,
    title: "AVAX supplied to Aave",
    text: "The owner supplied 0.25 test AVAX from their own wallet.",
    hash: "0x107579bf3d0e1786ec85cd6515d5fd68482236bf7df160b3feccfeb33d74b3ac",
  },
  {
    Icon: Landmark,
    title: "USDC borrowed from Aave",
    text: "0.98 test USDC. The health factor starts at about 1.31.",
    hash: "0xe95cc7114410b786229f7479349ff7cfe07baac579a0a7730fc93862eb3dd15a",
  },
  {
    Icon: LockKeyhole,
    title: "Plan approved and reserve locked",
    text: "One rule: below health factor 1.7, repay 0.13 USDC. 0.30 USDC is the reserve. The threshold sits above the live health factor, so the rule runs without a price fall.",
    hash: "0xaa306b9a2c0a1e93dc5bb6f4038947e7fae2da2fed26c36ffadbb8ec2c63d9ab",
  },
  {
    Icon: ShieldCheck,
    title: "Protection, triggered by the owner",
    text: "The contract repaid 0.13 USDC of the Aave debt. Health factor 1.309 to 1.510.",
    hash: "0x583e41f634f3d08956033510f19aac608aa253832ed83f880a0cbf0a2f097053",
  },
  {
    Icon: Bot,
    title: "Protection, triggered by the guardian",
    text: "The agent sent this from its own wallet, without the owner’s signature. Health factor 1.510 to 1.782.",
    hash: "0xe39b54cb2b1524ad2ebec9b04f17d30cfc322147bea2e462bae1dc11844dd420",
  },
];
type State = { ok: boolean; text: string };

export default function OnChain() {
  const [guard, setGuard] = useState<Address | null>();
  const [live, setLive] = useState<Record<string, State>>({});
  useEffect(() => {
    const put = (key: string, state: State) =>
      setLive((all) => ({ ...all, [key]: state }));
    const failed = () => ({ ok: false, text: "Could not read Fuji" });
    const check = (key: string, address: Address) =>
      Promise.all([reader.getCode({ address }), reader.getBalance({ address })])
        .then(([code, balance]) =>
          put(key, {
            ok: !!code,
            text: code
              ? `Live, holds ${Number(formatEther(balance)).toFixed(3)} test AVAX`
              : "No code found",
          }),
        )
        .catch(() => put(key, failed()));
    loadConfig()
      .then((c) => {
        setGuard(c.address);
        if (c.address) void check("guard", c.address);
      })
      .catch(() => setGuard(null));
    for (const { hash } of guardSteps)
      reader
        .getTransactionReceipt({ hash })
        .then((r) =>
          put(hash, {
            ok: r.status === "success",
            text: `${r.status === "success" ? "Confirmed" : "Reverted"}, block ${r.blockNumber}`,
          }),
        )
        .catch(() => put(hash, failed()));
  }, []);
  const badge = (key: string) => {
    const s = live[key];
    return (
      <span className={"chain-state " + (s ? (s.ok ? "ok-state" : "bad-state") : "")}>
        {!s ? (
          <LoaderCircle size={15} className="spin" />
        ) : s.ok ? (
          <CircleCheck size={15} />
        ) : (
          <CircleX size={15} />
        )}
        {s?.text ?? "Reading Fuji"}
      </span>
    );
  };
  const list = (entries: Entry[]) => (
    <ol className="chain-list">
      {entries.map(({ Icon, title, text, hash }) => (
        <li key={hash}>
          <span className="icon-tile">
            <Icon />
          </span>
          <div>
            <h3>{title}</h3>
            <p className="fine">
              {text}{" "}
              <a href={explorerTx(hash)} target="_blank" rel="noreferrer">
                {hash.slice(0, 10)}…{hash.slice(-4)}
              </a>
            </p>
          </div>
          {badge(hash)}
        </li>
      ))}
    </ol>
  );
  return (
    <>
      <SiteNav />
      <main className="site">
        <section className="page-title">
          <div className="eyebrow">AVALANCHE FUJI*</div>
          <h1>The budget is enforced by a contract.</h1>
          <p>
            The loan stays in the owner’s Aave account. The contract runs only
            the approved rules, spends only the locked reserve, and sends it only
            to that loan or back to its owner. Whoever triggers it chooses neither
            the action nor the amount.
          </p>
        </section>
        <GuardianPanel />
        <section className="panel">
          <div className="stage-head">
            <div>
              <h2>AaveGuard, on a real Aave v3 loan</h2>
              <p>
                {guard ? (
                  <a href={explorerAddress(guard)} target="_blank" rel="noreferrer">
                    <u>{guard}</u>
                  </a>
                ) : guard === null ? (
                  "Not deployed yet."
                ) : (
                  "Reading the configuration"
                )}
              </p>
            </div>
            {guard && badge("guard")}
          </div>
          <p className="fine">
            It reads the health factor from Aave’s own pool on Fuji and repays
            USDC or supplies AVAX for the owner. It has no admin, upgrade or pause
            function.
          </p>
          {list(guardSteps)}
          <p className="fine">
            * Fuji is Avalanche’s test network. Aave v3 and these transactions are
            real, the AVAX and USDC are test tokens.
          </p>
        </section>
        <section className="panel">
          <div className="stage-head">
            <div>
              <h2>Protect your own Fuji loan</h2>
              <p>You need a wallet extension and about 1.5 test AVAX.</p>
            </div>
            <Link href="/playground" className="button primary">
              Open the playground
            </Link>
          </div>
        </section>
        <Glossary />
      </main>
      <footer>
        <Logo size={28} />
        Unaudited testnet code. No real funds.
      </footer>
    </>
  );
}

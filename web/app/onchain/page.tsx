"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowDownRight,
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

// The earlier vault: its own test-token loan and a price drill. Kept as history.
const vault: Address = "0x8c54671D015be946aeBB7c166D1d37F818d4789f";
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
const firstVault: Address = "0xaA28fDB17C79691B107d2493CF6dB87d31D32bfA";
const steps: Entry[] = [
  {
    Icon: FileCode,
    title: "Vault deployed",
    text: "GuardedVault has no admin, upgrade or pause function.",
    hash: "0x28fa1ab4a7593011d60461babf243978de8663d9fcd1db3a844b8fac0223c6a9",
  },
  {
    Icon: LockKeyhole,
    title: "Plan approved and reserve locked",
    text: "0.1 test AVAX of collateral and a 0.388 tUSD loan at the Chainlink price. 0.104 tUSD of it is the reserve.",
    hash: "0xaf3bebcdcadda21a9a66786fb2ff3a1c3baa9007ea8418ed549f08f715aed952",
  },
  {
    Icon: ArrowDownRight,
    title: "30% price drill started",
    text: "The owner lowers the Chainlink price for their own position only. Health factor 0.875.",
    hash: "0x33d8b77cabe06aa10960432348a0bb6673fff95f7ab0cccd323174efe7c2cc96",
  },
  {
    Icon: ShieldCheck,
    title: "Protection, triggered by the owner",
    text: "The contract chose the rule and repaid 0.0647 tUSD. Health factor 0.875 to 1.05.",
    hash: "0x6b3f61cf38f95df3427e8f7d216ceea618a9f66cee1279634fa1651de369a26d",
  },
  {
    Icon: Bot,
    title: "Protection, triggered by the guardian",
    text: "The agent sent this from its own wallet. The second rule repaid 0.0199 tUSD. Health factor 1.051 to 1.120.",
    hash: "0x7bf05191ba13f4f022a81c0f6177ec8841822f1b9e3ede855d1be9d550b6a8b9",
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
    void check("vault", vault);
    loadConfig()
      .then((c) => {
        setGuard(c.address);
        if (c.address) void check("guard", c.address);
      })
      .catch(() => setGuard(null));
    for (const { hash } of [...guardSteps, ...steps])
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
          <div className="eyebrow">AVALANCHE FUJI</div>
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
        </section>
        <section className="panel">
          <div className="stage-head">
            <div>
              <h2>Earlier version: GuardedVault</h2>
              <p>
                <a href={explorerAddress(vault)} target="_blank" rel="noreferrer">
                  <u>{vault}</u>
                </a>
              </p>
            </div>
            {badge("vault")}
          </div>
          <p className="fine">
            This vault held its own loan in a test token, and the fall below was a
            drill. AaveGuard replaced it. The status is read from the Fuji RPC each
            time this page opens. An even{" "}
            <a href={explorerAddress(firstVault)} target="_blank" rel="noreferrer">
              <u>earlier version</u>
            </a>{" "}
            used a price the owner set by hand.
          </p>
          {list(steps)}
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

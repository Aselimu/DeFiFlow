"use client";
import { useEffect, useState } from "react";
import { Bot, Eye, Radio } from "lucide-react";
import { explorerAddress, explorerTx } from "../lib/fuji";
import { guardianStatus, type GuardianStatus } from "../lib/guardian";

const labels: Record<string, string> = {
  safe: "Safe",
  act: "Rule matches",
  blocked: "Reserve too low",
  uncovered: "No rule covers this",
  closed: "Plan ended",
  no_loan: "No debt",
  alert: "Alert block reached",
  watching: "Watching",
  sent: "Sent",
  protected: "Protected",
  error: "Problem",
};
const good = ["safe", "protected", "watching", "closed", "no_loan"];
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);

// Live view of the agent that triggers approved rules.
export default function GuardianPanel() {
  const [data, setData] = useState<GuardianStatus>();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () =>
      guardianStatus()
        .then((d) => {
          if (!live) return;
          setData(d);
          setOffline(false);
        })
        .catch(() => live && setOffline(true));
    void load();
    const timer = setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  const active = data?.mode === "active";
  return (
    <section className="panel" aria-label="Guardian agent">
      <div className="stage-head">
        <div>
          <h2>Guardian agent</h2>
          <p>
            Checks every enrolled Aave loan
            {data &&
              (data.always_on
                ? ` every ${data.interval} seconds`
                : " every few seconds while this page is open, and otherwise when an outside timer calls it,")}{" "}
            and calls <code>protect</code> when an approved rule matches. Code
            decides and the contract enforces. DeFiFlow AI only reviews afterwards.
          </p>
        </div>
        {data && (
          <span className={"chain-state " + (active ? "ok-state" : "")}>
            {active ? <Radio size={15} /> : <Eye size={15} />}
            {active ? "Active on Fuji" : "Watch-only"}
          </span>
        )}
      </div>
      {offline && (
        <p role="status">The guardian cannot be reached right now.</p>
      )}
      {data && (
        <>
          {data.problem && (
            <p className="error" role="alert">
              {data.problem}
            </p>
          )}
          {data.vault && (
            <p className="fine">
              Current contract:{" "}
              <a
                href={explorerAddress(data.vault)}
                target="_blank"
                rel="noreferrer"
              >
                {short(data.vault)}
              </a>
            </p>
          )}
          {!data.vault && (
            <p className="fine">
              No contract address is set, so no loan is being checked.
            </p>
          )}
          {!active && (
            <p className="fine">
              No guardian wallet is configured, so it reports what it would do
              and sends nothing.
            </p>
          )}
          <dl className="guard-facts">
            <div>
              <dt>AVAX / USD, Chainlink on Fuji</dt>
              <dd>{data.feed ? "$" + data.feed.price.toFixed(2) : "…"}</dd>
              <small>
                {data.feed
                  ? `${data.feed.stale ? "Stale. " : ""}Updated ${new Date(data.feed.updated * 1000).toLocaleTimeString("en")}. Aave on Fuji uses the same feed.`
                  : "Reading the feed"}
              </small>
            </div>
            <div>
              <dt>Loans watched</dt>
              <dd>{data.watched.length}</dd>
              <small>
                {data.checked
                  ? `Last check ${new Date(data.checked * 1000).toLocaleTimeString("en")}`
                  : "First check running"}
              </small>
            </div>
            <div>
              <dt>Guardian wallet</dt>
              <dd>{data.balance ? `${data.balance} AVAX` : "None"}</dd>
              <small>
                {data.address ? (
                  <a
                    href={explorerAddress(data.address)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {short(data.address)}
                  </a>
                ) : (
                  "It only ever pays gas"
                )}
              </small>
            </div>
          </dl>
          {data.watched.map((w) => (
            <p key={w.owner} className="guard-row">
              <a
                href={explorerAddress(w.owner)}
                target="_blank"
                rel="noreferrer"
              >
                {short(w.owner)}
              </a>
              <b className={w.state && !good.includes(w.state) ? "is-dead" : ""}>
                {w.state ? labels[w.state] : data.vault ? "Reading" : "Waiting for the contract"}
              </b>
              <span>{w.text}</span>
            </p>
          ))}
          <h3 className="guard-title">Activity</h3>
          {data.log.length ? (
            <ol className="guard-log">
              {data.log.map((e, i) => (
                <li key={e.time + i}>
                  <small>
                    {e.time} · {short(e.owner)}
                  </small>
                  <p>
                    <b className={good.includes(e.kind) ? "" : "is-dead"}>
                      {labels[e.kind] ?? e.kind}.
                    </b>{" "}
                    {e.text.replace(/^Protected\. /, "")}{" "}
                    {e.tx && (
                      <a href={explorerTx(e.tx)} target="_blank" rel="noreferrer">
                        Transaction
                      </a>
                    )}
                    {e.telegram === "sent" && " Sent to Telegram."}
                  </p>
                  {e.review && (
                    <p className="guard-review">
                      <Bot size={15} />
                      <span>
                        <b>DeFiFlow AI:</b> {e.review}
                      </span>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="fine">
              Nothing yet. Approve a plan for your Fuji loan in the playground and
              let the guardian watch it.
            </p>
          )}
        </>
      )}
    </section>
  );
}

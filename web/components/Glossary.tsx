const terms = [
  {
    term: "Health factor",
    text: "Collateral value × liquidation threshold ÷ debt. Below 1, a lending market may liquidate the loan.",
    here: "Every condition block and every on-chain rule is a health factor range. The contract reads it from Aave.",
  },
  {
    term: "Liquidation",
    text: "Others repay part of an unsafe loan and take its collateral at a discount. The borrower pays for it.",
    here: "Backtests apply Aave’s 9% penalty when an hourly low takes the health factor below 1. On Fuji, Aave’s own rules apply to your loan.",
  },
  {
    term: "Oracle",
    text: "A contract that brings outside prices on-chain. Chainlink feeds update on a schedule or when the price moves enough, so readers must check the age.",
    here: "Aave prices the loan with its oracle. On Fuji its AVAX source is the Chainlink AVAX/USD feed.",
  },
  {
    term: "Keeper",
    text: "A bot that calls a contract when a condition holds. Contracts cannot wake up on their own.",
    here: "The guardian is our keeper. It chooses neither the action nor the amount.",
  },
  {
    term: "C-Chain",
    text: "Avalanche’s EVM chain, where Solidity contracts run. Fuji is its testnet.",
    here: "AaveGuard is written for the C-Chain, where Aave v3 runs, on Fuji and on mainnet.",
  },
  {
    term: "Avalanche L1",
    text: "A separate network with its own validators, rules and gas token, connected through Interchain Messaging (ICM).",
    here: "Not used. Protection has to sit next to the loan, and loans are on the C-Chain.",
  },
];

export default function Glossary() {
  return (
    <section className="panel" aria-label="Terms">
      <h2>The terms, and where we use them</h2>
      <dl className="glossary">
        {terms.map((t) => (
          <div key={t.term}>
            <dt>{t.term}</dt>
            <dd>{t.text}</dd>
            <dd className="here">{t.here}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

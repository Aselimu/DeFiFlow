# DeFiFlow

<img src="docs/assets/logo.svg" alt="DeFiFlow logo" width="72">

**DeFiFlow brings no-code agentic workflows to the AVAX ecosystem. Its first workflow protects a loan: describe a plan in plain words, crash-test it on real AVAX prices, and let a contract on Avalanche enforce exactly that plan on your own Aave v3 loan.**

- **An AI agent that cannot overspend.** It builds and tests the plan, and the contract holds the limit.
- **Tested on real crashes.** Hour by hour, over five AVAX crises and the last 7, 30 and 90 days.
- **Works on real Aave v3 loans.** Any AVAX loan on Aave can be tested by address. On Fuji the contract repays USDC or adds AVAX to your own loan, and never holds it.
- **A guardian that acts for you.** On Fuji* a guardian agent raised the health factor of a real Aave v3 loan from 1.51 to 1.78 without a human signature ([transaction](https://testnet.snowtrace.io/tx/0xe39b54cb2b1524ad2ebec9b04f17d30cfc322147bea2e462bae1dc11844dd420)).

<sub>* Fuji is Avalanche's test network: real Aave v3 and real transactions, with test AVAX and test USDC.</sub>

---

## 1. At a glance

| | |
|---|---|
| **Event** | DeFi Hackathon · 4Vision × Team1 Türkiye · 2–5 Dec 2026 · Arkhaus İstanbul |
| **Challenge / track** | DeFi Infrastructure & Risk, Lending & Yield |
| **Short description** | DeFiFlow is for people who borrow against their AVAX. You describe how you want to be protected, an AI agent turns it into a visual flow, and the flow is tested on your own Aave loan, against three price falls and real AVAX crashes. You approve it once with your wallet. The contract then runs only the approved rules and can never spend more than the reserve you locked. |
| **Repository** | [https://github.com/Aselimu/DeFiFlow](https://github.com/Aselimu/DeFiFlow) |
| **Live demo** | [https://web-defiflow.vercel.app](https://web-defiflow.vercel.app) (web and API on Vercel, contract on Fuji) |
| **Demo video** | [https://web-defiflow.vercel.app/demo](https://web-defiflow.vercel.app/demo) (2:26, full screen; also on the home page above the roadmap) |
| **Pitch deck** | N/A |
| **Network** | Avalanche Fuji (43113), test AVAX and test USDC |
| **L1 bonus claimed** | No |
| **Tech stack** | Solidity, Aave v3, Chainlink, Next.js, React Flow, viem, FastAPI, Claude, Telegram Bot API |
| **Team** | Solo builder: Ahmet Selim Uğur, see [Team](#14-team) |
| **Status** | The app tests real Aave v3 loans. `AaveGuard`, which protects a loan on Aave v3 Fuji, is deployed there and has run two protections, one triggered by the owner and one by the guardian. |

## 2. Event partner technologies

**Partner(s) of this event:** Avalanche (main). DT Cloud and Boundless (supporters).

**Did you use the partner's products?** Yes: Avalanche C-Chain (Fuji for the contract, mainnet for live reads), the Core wallet and the Builder Console faucet.

**What Avalanche does in this product:** It is where the promise is kept. The loan lives in Aave v3 on the C-Chain. `AaveGuard`, next to it, holds only the reserve and the approved rules, reads the health factor from Aave and decides whether a protection may run.

**What you would lose on another EVM chain:** The contract is plain Solidity and Aave v3 runs on other chains too. The product around it is built for AVAX borrowers:

- **The risk model.** The backtest uses Aave v3's AVAX settings on Avalanche (liquidation threshold 73%, penalty 9%), read from the mainnet pool, and AVAX's own crash history.
- **The live data.** Tests and the agent read real Aave v3 loans, Aave rates and the Chainlink AVAX price from Avalanche.
- **The cost of acting early.** Protection works best in small, frequent steps, which needs low fees. The two protection transactions of `AaveGuard` on Fuji cost about 0.00000000006 ([owner](https://testnet.snowtrace.io/tx/0x583e41f634f3d08956033510f19aac608aa253832ed83f880a0cbf0a2f097053)) and 0.00003 test AVAX ([guardian](https://testnet.snowtrace.io/tx/0xe39b54cb2b1524ad2ebec9b04f17d30cfc322147bea2e462bae1dc11844dd420)). Mainnet fees differ.

| Partner | Product | What it does in your project | How central is it? |
|---|---|---|---|
| Avalanche | C-Chain (Fuji) | Runs `AaveGuard`: rules and reserve for a loan in Aave v3 | Core |
| Aave v3 on Avalanche | Pool on Fuji (`0x8B9b2AF4afB389b4a70A474dfD4AdCD4a302bb40`) | Holds the protected loan. `AaveGuard` reads its health factor and calls `repay` and `supply` for the owner | Core |
| Chainlink on Avalanche | AVAX/USD data feed on Fuji (`0x5498BB86BC934c8D34FDA08E81D444153d0D06aD`) | The price source Aave uses for AVAX on Fuji, so every health factor depends on it. The guardian page shows it. | Core, through Aave |
| Aave v3 and Chainlink on Avalanche mainnet | Public contract reads | Loads a loan by address for the stress test and backtest, the live AVAX price and Aave's current terms. Read-only: no signature or transaction | Supporting |
| Avalanche | Core wallet | Signs deployment, the Aave loan, plan approval, protection and withdrawal | Supporting (any EVM wallet extension should work) |
| Avalanche | Builder Console faucet | Test AVAX | Minor |

The Avalanche MCP server in `.mcp.json` was used to search the documentation on oracles and L1s.

**Bonus tasks attempted:** None.

## 3. Onchain deployments

### 3.1 Contracts

| Network | Contract / purpose | Address | Explorer link | Verified source |
|---|---|---|---|---|
| Avalanche Fuji | **`AaveGuard`, current version**: protects a loan that stays in Aave v3. Holds only the approved rules and the reserve | `0x045B32dC7F6d3cbF86b484d02d6d3bDaD0647538` | [Contract](https://testnet.snowtrace.io/address/0x045B32dC7F6d3cbF86b484d02d6d3bDaD0647538), [deployment, 3 Dec 2026 14:17 Istanbul](https://testnet.snowtrace.io/tx/0x6a3380588e250b63179e1dfee85f47b6f132c248938d6e6eaf9e3d4a1d2e0288) | No |

The code of `AaveGuard` on Fuji was compared with our build and matched.

**Retired, no longer part of the product:** two `GuardedVault` prototypes from 2 Dec 2026, with a test-token loan and price drills set by the owner: [`0xaA28fDB17C79691B107d2493CF6dB87d31D32bfA`](https://testnet.snowtrace.io/address/0xaA28fDB17C79691B107d2493CF6dB87d31D32bfA) ([deployment](https://testnet.snowtrace.io/tx/0xa40d3af6d45b7db7401c7193b3f9421356d38590780f4f1803e88e2046e565b1)) and [`0x8c54671D015be946aeBB7c166D1d37F818d4789f`](https://testnet.snowtrace.io/address/0x8c54671D015be946aeBB7c166D1d37F818d4789f) ([deployment](https://testnet.snowtrace.io/tx/0x28fa1ab4a7593011d60461babf243978de8663d9fcd1db3a844b8fac0223c6a9)). Sources are in `contracts/v1/` and `contracts/v2/`.

### 3.2 Transactions the demo shows

**`AaveGuard` on a loan in Aave v3 Fuji**, 3 Dec 2026 14:18 to 14:37 Istanbul. The rule's threshold was set above the live health factor on purpose, so it ran without a price fall.

| What happens | Network | Explorer link |
|---|---|---|
| Owner supplies 0.25 test AVAX to Aave v3 | Avalanche Fuji | [0x1075…b3ac](https://testnet.snowtrace.io/tx/0x107579bf3d0e1786ec85cd6515d5fd68482236bf7df160b3feccfeb33d74b3ac) |
| Owner borrows 0.98 test USDC from Aave v3, health factor about 1.31 | Avalanche Fuji | [0xe95c…d15a](https://testnet.snowtrace.io/tx/0xe95cc7114410b786229f7479349ff7cfe07baac579a0a7730fc93862eb3dd15a) |
| Owner approves the plan: below health factor 1.7, repay 0.13 USDC. 0.30 USDC is locked as the reserve | Avalanche Fuji | [0xaa30…d9ab](https://testnet.snowtrace.io/tx/0xaa306b9a2c0a1e93dc5bb6f4038947e7fae2da2fed26c36ffadbb8ec2c63d9ab) |
| Owner triggers protection: 0.13 USDC of the Aave debt repaid from the reserve, health factor 1.3093 → 1.5096 | Avalanche Fuji | [0x583e…7053](https://testnet.snowtrace.io/tx/0x583e41f634f3d08956033510f19aac608aa253832ed83f880a0cbf0a2f097053) |
| The guardian agent triggers the next protection from its own wallet, without a human signature: 0.13 USDC repaid, health factor 1.5096 → 1.7821 | Avalanche Fuji | [0xe39b…d420](https://testnet.snowtrace.io/tx/0xe39b54cb2b1524ad2ebec9b04f17d30cfc322147bea2e462bae1dc11844dd420) |

### 3.3 Own Avalanche L1

N/A: we run on C-Chain.

## 4. Built at the event

- **First commit of the project:** 3 Dec 2026, 16:11 Istanbul (UTC+3), after kickoff on 2 Dec 2026 at 19:00. The code was not under version control before that, so the history starts later than the work: both retired prototypes were deployed on Fuji on the evening of 2 Dec 2026, also after kickoff (section 3.2).
- **Open-source libraries / starter kits:** Next.js, React, [React Flow](https://reactflow.dev), [viem](https://viem.sh), lucide-react and Plus Jakarta Sans for the web app; FastAPI, Pydantic, httpx, uvicorn, the Anthropic Python SDK, eth-account and redis for the API; solc-js and `@ethereumjs/vm` for the contract tests. Repository structure: [DeFi Hackathon template](https://github.com/Zireaelst/defi-hackathon-template).
- **How you used AI:** Codex and Claude Code for the contract, tests, API, frontend, documentation and the demo video. Claude is also part of the product: the strategy agent that drafts and revises plans (section 10).

---

## 5. Problem

**Borrowing against AVAX is easy. Surviving the next crash is not.**

**The health factor** decides when a loan is liquidated. Aave computes it, not DeFiFlow:

> Health factor = collateral value in USD × liquidation threshold ÷ debt in USD

Aave prices the collateral with Chainlink. When AVAX falls, the health factor falls with it. Below 1, anyone may liquidate the loan and the borrower pays a penalty. Repaying debt or adding collateral raises it. Example: 0.25 AVAX at 6.10 USD with an 86% threshold against 0.72 USD of debt gives 0.25 × 6.10 × 0.86 ÷ 0.72 ≈ 1.82. Every rule in a plan is a health factor range, and `AaveGuard` reads the live value from Aave.

We replayed real hourly AVAX prices against a loan that starts at health factor 1.25, under Aave v3's current AVAX rules. Without a plan:

| Window | AVAX fell | Liquidated |
|---|---|---|
| May 2021 | 66% | 19 May 2021 |
| Terra/LUNA | 65% | 7 May 2022 |
| FTX | 39% | 8 Nov 2022 |
| August 2024 | 37% | 4 Aug 2024 |
| 10 October 2025 | 72% | 10 Oct 2025 |
| Last 30 days | 31% | 14 Nov 2026 |

That is five crises out of five, and again last month, when the health factor only just fell below 1. Each time the owner loses a 9% penalty on the repaid debt, about 79 USD on this 876 USD loan. Health factors, dates and penalties come from `backend/backtest.py`, and the model's limits are in section 13.

**Who has this problem:** individuals who borrow against AVAX from their own wallet. They have no risk desk, they sleep, and their options today are weak:

- **Watching by hand** fails at night and during fast drops.
- **A bot or an AI agent** needs permission to spend. "Repay at most 120 USD" in a prompt or a config file is a request, not a limit.
- **A plan nobody tested** can fail when it is needed. With 100 AVAX at 15 USD and an 876 USD loan, a 30% fall takes the health factor from 1.25 to 0.875. Repaying 120 USD only brings it back to 1.01, below the 1.05 target. DeFiFlow shows this before the crash.

## 6. Solution

1. The user loads an Aave v3 loan by address or wallet, or types one. Every test runs on it.
2. The user builds a flow on the canvas or describes a goal. The agent drafts a flow, and the server rejects any proposal above the budget.
3. The simulator runs the flow on that loan after AVAX falls 10%, 20% and 30%, and shows the path taken.
4. If a scenario fails, the agent proposes a revision and shows its result before the user applies it.
   The same flow can be replayed hour by hour over five historic AVAX crises and the last 7, 30 and 90 days. The agent can do this with its own drafts.
5. The user approves the plan for their own Aave loan on Fuji. The flow becomes health factor rules, and the budget is locked as a reserve.
6. When the health factor on Aave enters a rule's range, protection can be triggered by anyone, including the guardian agent that checks enrolled loans (every 6 seconds when it runs as its own process). The contract picks the action and amount, and the result goes to Telegram with a transaction link.

**What makes it different:** the plan you test is the plan the contract enforces. Both come from the same graph, linked by hashes on-chain. The caller who triggers protection, human or agent, chooses neither the action nor the amount.

**What a plan achieves today:** on the example loan, our sample plan (240 USD and 30 AVAX in reserve) avoids liquidation in 2 of the 5 crises and in all 3 recent periods. Without it the same loan survives 0 of 5 and 2 of 3. The settings were found by searching most of these same windows, so this is hindsight. DeFiFlow shows the crises a plan does not survive too, so the owner knows before approving it.

### Business plan

| | |
|---|---|
| **Customer** | Individuals who hold AVAX and use DeFi from their own wallet. A consumer product: connect a wallet, say what you want, approve once |
| **Revenue** | Monthly subscription |
| **Free** | Building flows, stress tests and backtests. People see their own risk before they pay |
| **Paid (planned)** | The always-on guardian, alerts and more agent usage |
| **Why they would pay** | One liquidation of the 876 USD example loan costs about 79 USD in penalties, and the penalty grows with the loan |
| **First 10 users** | One-to-one conversations with AVAX borrowers and the founder's social media accounts |
| **Growth** | Shareable backtest results, such as "would your loan have survived FTX?" |
| **Vision** | One place where individuals connect a wallet and automate what they do in DeFi. Loan protection comes first, then trading on exchanges, with the same rule: the agent proposes, the contract limits |

The plan is at its starting point. The price, the split between free and paid, and willingness to pay will be tested in the first ten conversations. There are no paying users yet, and subscriptions and trading are not built.

## 7. Demo

Captured from the live demo on 4 Dec 2026.

| | |
|---|---|
| ![Home page](docs/assets/01-home.png) **Home.** Describe what to protect, or open the playground. | ![Live loan and health factor formula](docs/assets/02-live-loan.png) **Live loan.** The playground reads our Aave v3 loan on Fuji and shows how the health factor is computed. |
| ![Stress test fails at AVAX -30%](docs/assets/03-stress-test-fail.png) **Stress test\*.** With debt raised to 1.02 USD, AVAX −30% fails: health factor 1.006, below the 1.05 target. | ![The agent fixes the plan](docs/assets/04-agent-fix.png) **Agent fix.** Claude proposes a change inside the budget and tests it: 3/3 scenarios pass. |
| ![FTX crash replay](docs/assets/05-crash-replay.png) **Crash replay\*.** The sample plan on an example loan over the FTX collapse: health factor 1.14 with the plan, liquidated without it. | ![On-chain page](docs/assets/06-onchain.png) **On-chain.** The budget is enforced by the AaveGuard contract, and the guardian agent watches approved loans. |

\* A what-if on the loan, not a forecast. Crash replays use real hourly AVAX prices; interest, gas, slippage and partial liquidation are not included.

**How to try it:** you need Core or another EVM wallet extension with about 1.5 test AVAX from the [faucet](https://build.avax.network/console/primary-network/faucet).

1. Open the playground and press **Run flow** - it opens with our live loan on Aave v3 Fuji. At its health factor of 1.79 on 3 Dec 2026, all 3 scenarios pass. Click the loan at the top, type a debt of 1.02 and run again: AVAX −30% fails. The live price moves these results.
2. Press **Revise from traces**, then **Apply revision**. The agent looks for a plan that passes within the budget.
3. Click the loan at the top and load any Aave v3 address, or type your own numbers.
4. In **On-chain protection**, connect a Fuji wallet. Without a loan, supply test AVAX to Aave and borrow test USDC there.
5. Press **Test on this loan**, run the flow, then **Approve plan and lock reserve**.
6. Press **Run protection**. The contract rejects it while no rule applies. A rule whose threshold is above the current health factor runs at once, or let the guardian do it.
7. Press **End plan and withdraw reserve** to get the rest of the reserve back. The Aave loan stays yours.

Without a wallet: the home page replays the FTX collapse, **Backtest** tests your own flow, **Time machine** in the playground lights up the path the flow takes, and **On-chain** checks the transactions live on Fuji. **Crash-proof it** lets the agent backtest and improve the flow.

## 8. Architecture

```mermaid
flowchart LR
    User([User]) --> Web[Next.js playground]
    Web --> API[FastAPI: tests, agent, budget gate]
    Prices[(Hourly AVAX prices, saved file)] --> API
    Mainnet[(Aave v3, mainnet and Fuji)] -->|loan by address| API
    Web --> Wallet[Core wallet]
    Wallet --> Guard[(AaveGuard on Fuji)]
    Wallet -->|supply, borrow| Aave[(Aave v3 on Fuji)]
    Guard -->|read HF, repay, supply| Aave
    Feed[(Chainlink AVAX/USD)] --> Aave
    Guardian[Guardian agent in the API] -->|checks, protect| Guard
    API -->|reads receipts| Guard
    API --> Telegram[Telegram bot]
    API --> LLM[Claude API]
```

**Components**

| Component | Responsibility | Tech |
|---|---|---|
| `contracts/AaveGuard.sol` | Approved rules and reserve for the owner's Aave v3 loan, protection | Solidity 0.8.30 |
| `backend/playground.py`, `backend/simulator.py` | Flow validation and the stress test on a given loan | Python, Decimal |
| `backend/backtest.py`, `backend/data/avax_hourly.json` | Hour-by-hour replay of a flow over saved Binance prices | Python, Decimal |
| `backend/agent.py` | Claude agent loop: drafts, checks and presents flows | Python, Anthropic SDK |
| `backend/aave.py` | Read-only view of Aave v3 and Chainlink, mainnet and Fuji | Python, httpx |
| `backend/designer.py`, `backend/agents.py` | Budget check, Claude client | Python |
| `backend/vault.py` | Flow to on-chain rules, receipt verification | Python, httpx |
| `backend/guardian.py` | Watches enrolled loans, calls `protect` when an approved rule matches, sends alerts | Python, httpx, eth-account |
| `backend/hosted.py`, `backend/store.py` | The same guardian on Vercel: checks run during requests, state and lock in Redis | Python, Redis (Upstash or Redis Cloud) |
| `backend/alerts.py` | Telegram delivery | Python, httpx |
| `backend/wishlist.py` | Stores who wants the full version and which features | Python, Redis (Upstash or Redis Cloud) |
| `web/` | Home, playground, backtest, run history, on-chain page, wallet transactions | Next.js, React Flow, viem |

**Key flows:** On **Approve plan and lock reserve**, `/vault/plan` tests the flow again and converts each route to an intervention into one health factor range. The wallet approves the exact USDC amount and calls `approvePlan`, which stores the rules, locks the reserve and logs the report and plan hashes. `protect` reads the health factor from Aave, finds the first matching rule, and repays USDC or supplies AVAX for the owner from the reserve. It reverts if the health factor did not improve. The server then checks the receipt and that the emitting contract runs exactly our bytecode before it sends a Telegram message.

**Design decisions:** the reserve is the budget, so there is no separate limit to bypass. The loan stays in the owner's Aave account and the contract gets no permission over it: anyone may repay or supply for someone else on Aave, so nothing more is needed. Triggering is open to anyone because the caller controls nothing about the outcome. There is no price drill. A rule with a threshold above the current health factor runs on the live loan instead.

### 8.1 Security and risks

Unaudited testnet code. Tests named below are in `web/scripts/guard.test.mjs` and run on a local fork of Fuji, against the real Aave v3 code and state there.

| Risk | Applies? | How it is handled | Test |
|---|---|---|---|
| Reentrancy | Yes, `protect` calls Aave, USDC and WAVAX, and `withdraw` sends AVAX | The reserve is reduced, or the plan deleted, before any external call. The called contracts are fixed addresses | No dedicated attack test |
| Oracle manipulation / stale prices | Yes, through Aave | The contract uses the health factor Aave reports, and Aave's own oracle setup. If Aave's price is wrong, protection can run too early or too late, within the reserve. `withdraw` needs no price | "a fall of the Chainlink price that Aave reads triggers the collateral rule" |
| Liquidation / insolvency / bad debt | Yes | Aave liquidates below health factor 1 as usual. A plan lowers that risk while its reserve lasts and cannot remove it. The contract has no debt of its own | "a stranger can trigger the approved repayment of a real Aave loan, and the rest comes back" |
| Access control (admin, upgrade, pause) | No admin, upgrade or pause | Only the owner approves or withdraws. Anyone may call `protect`, which runs only approved rules | "invalid plans are refused and other people's reserves stay untouched" |
| Decimals and rounding | Yes | USDC has 6 decimals, AVAX and health factors 18. A repayment above the debt returns the rest to the reserve | "a rule larger than the debt pays only the debt, and a supply that does not help is reverted" |
| Front-running / MEV | Low | There is no swap and the caller cannot choose action or amount | Third-party call: "a stranger can trigger the approved repayment of a real Aave loan, and the rest comes back" |
| Token approvals | Yes | The app asks for the exact USDC reserve, not an unlimited allowance. The contract approves Aave for each payment only | "a stranger can trigger the approved repayment of a real Aave loan, and the rest comes back" |
| Guardian key leaks or misbehaves | Yes, hot wallet on the server | The code signs only `protect(owner)` with value 0 on Fuji, for a contract whose code matches our build, within gas and daily limits. A stolen key exposes only its gas balance | `tests/test_guardian.py` |
| First-depositor / share inflation (vaults) | N/A: no shares, each reserve is separate | N/A | "invalid plans are refused and other people's reserves stay untouched" |

**Static analysis:** Not run.

## 9. Tech stack

| Layer | Technology | Why this choice |
|---|---|---|
| Contracts | Solidity 0.8.30, solc-js, `@ethereumjs/vm` | Compiles and tests with Node.js only |
| Frontend | Next.js, React Flow, viem | Visual flow editor and typed contract calls |
| Backend / indexing | FastAPI, Pydantic. No indexer | Strict validation of agent output, Decimal arithmetic |
| Oracles / data | On-chain: the health factor from Aave v3 on Fuji, which prices AVAX with Chainlink. Loans under test: Aave v3 and Chainlink on mainnet or Fuji through the public RPC, read-only. Backtest: hourly AVAX/USDT candles from Binance public data, saved in the repository | Live loans and prices, repeatable backtests that work offline |
| AI / ML | Claude (`claude-opus-5-5`) with tool use | The model can test its own drafts |
| Blockchain | Avalanche Fuji C-Chain | See section 2 |

## 10. AI and agents

- **Model(s) and provider:** Claude by Anthropic (`claude-opus-5-5`, set by `ANTHROPIC_MODEL`) and needs `ANTHROPIC_API_KEY`. Without a key the chat says that it is off, and the rest of the app works. If Claude fails, the chat shows the error. Nothing stands in for the model. `python scripts/check_agent.py` runs 13 requests against the live API; all 13 passed on 3 Dec 2026 with `claude-opus-5-5`.
- **What the AI decides on its own:** Whether a message asks for a new flow, a revision or an answer, and what the draft contains. A new flow goes straight to the canvas; a human applies every revision and signs every transaction.
- **Tools / onchain actions available to the agent:** `simulate_flow` (validate, budget check, three scenarios), `backtest_flow` (replay the canvas or an accepted draft over real prices), `compare_plans` (repay, add and both with the full budget, on the same backtest), `read_aave_position` and `read_market` (read-only, Avalanche mainnet), `present_flow` (show an accepted draft) and `run_current_flow`. The tables shown under an answer are built by the server from the tool results, not written by the model. No onchain actions: the chat agent holds no key and sends no transaction. The guardian is separate code without a model in its decisions: it calls `protect` when an approved rule matches. Claude then writes a short review of the event.
- **Agent loop:** One loop per chat message, at most 12 model turns, 8 drafts, 3 mainnet reads and 3 minutes. Rejected drafts go back to the model with the reason. The guardian checks loans every 6 seconds as its own process, or during requests on Vercel, at most 25 loans and 100 transactions a day.
- **Guardrails:** Schema and graph validation, a server-side budget check after every agent reply, simulation before applying, loan lookups only for an address the user typed in the chat, a wallet signature to approve, and the reserve limit in the contract.

## 11. Getting started

**Prerequisites:** Python 3.11+, Node.js 22.13+, and a wallet with Fuji test AVAX from https://build.avax.network/console/primary-network/faucet. Commands are for Windows PowerShell.

```powershell
git clone https://github.com/Aselimu/DeFiFlow.git
cd DeFiFlow
copy .env.example .env
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix web ci
.\.venv\Scripts\python.exe demo.py
```

Then open http://127.0.0.1:3000/playground. More detail is in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

**Environment variables:** all optional. Values stay in your own `.env`, which is never committed. Users sign in their wallet extension. Only the optional guardian uses a key on the server.

| Variable | Required | What it is for |
|---|---|---|
| `ANTHROPIC_API_KEY` | For the agent | Turns on the Claude agent. Without it the chat is off |
| `ANTHROPIC_MODEL` | No | Claude model name. Default `claude-opus-5-5` |
| `GUARDIAN_PRIVATE_KEY` | No | Fresh Fuji-only wallet of the guardian, made by `python scripts/create_guardian.py`. Without it the guardian only watches |
| `TELEGRAM_BOT_TOKEN` | No | Telegram alerts |
| `TELEGRAM_CHAT_ID` | No | Chat that receives the alerts |
| `CHAT_PER_HOUR`, `CHAT_PER_DAY` | No | Agent messages per visitor and in total, 20 and 200 by default |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | On Vercel | Upstash Redis, the hosted guardian's memory. Added by the Vercel integration |
| `DEFIFLOW_API_URL` | On Vercel | API address for the web app's `/api` proxy, set in the web app's environment. Default `http://127.0.0.1:8000` |

**Tests:** `python -m pytest -q` covers the stress test, the backtest, the guardian, the Aave reader (against a scripted RPC), flow validation, agent, budget gate, alerts and rule conversion (needs `pip install pytest`). `npm.cmd --prefix web run test:contract` covers every contract function that moves funds, including failure paths, on a local fork of Fuji (it needs internet access), and the wallet code.

## 12. Project structure

```text
.
├── backend/         FastAPI: tests, agent, budget gate, on-chain rules, guardian, Telegram
├── contracts/       AaveGuard.sol, ReportRegistry.sol, v1/ and v2/ (sources of the retired prototypes)
├── tests/           Python tests
├── web/             Next.js app, contract build and contract tests
├── server.py        Vercel entry point of the API
├── scripts/         check-submission.mjs from the template, live agent check, price download, guardian wallet
├── docs/            development notes, participant guide, screenshots
├── demo.py          starts the API and the web app locally
└── hackathon.json   facts for the jury and the judge tool
```

## 13. What works, what does not

| Feature | Status | Notes |
|---|---|---|
| Stress test and backtest* on a real Aave v3 loan | ✅ Working | Loaded by address from mainnet or Fuji, read-only. Needs AVAX or sAVAX collateral and a dollar stablecoin debt. The public RPC can refuse requests when busy, and the app then says so |
| `AaveGuard`: approve, protect, withdraw on a real Aave v3 loan | 🟡 Partial | Approve and protect ran on Fuji, see section 3.2. Withdraw and the add-collateral rule are tested on a local fork with the real Aave code |
| Supply AVAX and borrow USDC on Aave Fuji in the app | ✅ Working | Transactions in section 3.2 |
| Contract rejects unapproved or over-budget protection | ✅ Working | Local fork tests |
| Flow editor, budget gate, run history | ✅ Working | Run history is stored in the browser |
| Telegram message after a protection | ✅ Working | Receipt checked on Fuji first. Sent for both protections in section 3.2 |
| Alert block on Telegram | ✅ Working | The guardian sends it when the live health factor newly reaches the block. Received on 3 Dec 2026 for the loan in section 3.2. All messages go to one chat set on the server. Tests in the app send nothing |
| Claude agent | ✅ Working | Builds, revises and answers through the live Claude API, see section 10. Limited per visitor and per day |
| Backtest on real prices | ✅ Working | Hourly AVAX/USDT: five crises, and the last 7, 30 and 90 days up to the download date, scored separately. Prices are scaled so each window opens at the loan's AVAX price |
| Automatic triggering (guardian) | ✅ Working | Sent a protection on Fuji for a real Aave loan, section 3.2. Its own process checks every 6 seconds. On Vercel it checks while a page is open or a timer calls it; that mode is tested against a scripted chain and store |
| Live loan in the playground | ✅ Working | Opens with our own loan on Aave v3 Fuji, read from the chain. If it cannot be read, the app says so and asks for a loan instead of showing made-up numbers |
| Sample plan on the home and backtest pages | 🧪 Mocked | Uses an example loan, labelled EXAMPLE LOAN: 100 AVAX at 15 USD with 876 USD of debt, health factor 1.25. The prices it is replayed on are real* |
| Protection on mainnet | ❌ Not started | Needs a security review first |
| Trading or swaps | ❌ Not started | Plans only repay debt or add collateral |
| Wishlist for the full version | ✅ Working | Home page. Stores an email and the wanted features on the server, in Redis when hosted, and emails each signup to the team when Resend is configured. No endpoint reads it back |
| Public live demo | ✅ Working | [https://web-defiflow.vercel.app](https://web-defiflow.vercel.app). Web and API on Vercel, state in Redis. On Vercel the guardian checks while a page that shows it is open; an outside once-a-minute timer is not set up yet |

\* The stress test is a what-if calculation on the chosen loan, not a forecast. The backtest uses real hourly AVAX/USDT prices. Interest, gas, slippage and partial liquidation are not included.

**Backtest limits:** prices come from one exchange. The replay uses the loan's current liquidation threshold (73% for AVAX on mainnet, 86% on Fuji) and Aave's 9% mainnet penalty, read on 2 December 2026, also for earlier years. A liquidated loan is closed in full at health factor 1, which [Aave allows](https://aave.com/help/borrowing/liquidations) for loans under 2,000 USD. Partial liquidation of larger loans, interest, gas and slippage are not modelled, and the flow acts on hourly closes. Avoiding liquidation does not always leave the owner richer: in the FTX window the sample plan avoids a 79 USD penalty and still ends 86 USD behind, because AVAX stayed low. The numbers here are for the example loan (100 AVAX at 15 USD, 876 USD debt). The sample plan (240 USD and 30 AVAX) survives 2 of 5 crises against 0 of 5 without a plan, and 3 of 3 recent periods against 2 of 3 without one. Its settings were chosen by searching the five crises and the last 90 days, so this is a hindsight result. The recent periods overlap and end at the download date, 2 December 2026. May 2021, Terra/LUNA and 10 October 2025 still end in liquidation. Agent results differ between runs: with a 120 USD and 20 AVAX budget it found plans that survive 1 to 3 of the earlier six windows (five crises and the last 90 days).

**Known limitations:** the contract source is not verified on the explorer, a repay rule works only for a USDC debt, USDC is treated as one dollar, and the API's alert and guardian enrolment endpoints have no login. Enrolment needs a plan approved on-chain and an alert needs a real protection transaction, but the 25 watch places are shared by all visitors.

**Next steps:**

1. Talk to the first ten AVAX borrowers and set the subscription price.
2. Support loans with several collaterals, alerts in each user's own Telegram, and a "sell AVAX and repay" block, then trading workflows.
3. Get a security review, then protect loans on mainnet.

## 14. Team

| Name | Role in this project | GitHub | Contact (X / LinkedIn) |
|---|---|---|---|
| Ahmet Selim Uğur | Solo builder: product, contract, agent, backend and frontend | [@Aselimu](https://github.com/Aselimu) | [LinkedIn](https://www.linkedin.com/in/ahmet-selim-u%C4%9Fur-98499b2a0/) |

**After the hackathon:** DeFiFlow is built by one person, who plans to keep going if users ask for it. The first ten conversations decide what gets built next.

## 15. Anything else

The contract test forks Fuji at a live block and runs the deployed Aave v3 code: a stranger's `protect` call repays a real Aave loan from the approved reserve, and the owner gets the rest back.

## 16. License

MIT, see [LICENSE](LICENSE).

---

<sub>Built at the DeFi Hackathon by 4Vision × Team1 Türkiye. Uses the structure of the <a href="https://github.com/Zireaelst/defi-hackathon-template">DeFi Hackathon template</a>, based on the <a href="https://github.com/Team1-Turkiye/hackathon-template">Team1 Türkiye hackathon template</a>.</sub>

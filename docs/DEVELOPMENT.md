# DeFiFlow

A visual playground for protecting an AVAX loan on Aave v3. You load a real loan or type one, build a flow on a canvas (or describe it to the agent), test it against price falls and real crashes, get a fix proposed within a budget the server enforces, and approve the plan on Avalanche Fuji, where `AaveGuard` enforces it on your own Aave loan.

Tests are what-if calculations. The contract moves test AVAX and Circle's test USDC on Fuji. It is unaudited: never use it with real funds.

## Run the demo locally

Use Python 3.11+ and Node.js 22.13+. In Windows PowerShell, from the project root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix web ci
.\.venv\Scripts\python.exe demo.py
```

This opens the [landing page](http://127.0.0.1:3000), the [playground](http://127.0.0.1:3000/playground), the [backtest](http://127.0.0.1:3000/backtest), the [on-chain page](http://127.0.0.1:3000/onchain), the [run history](http://127.0.0.1:3000/runs) and the [interactive API docs](http://127.0.0.1:8000/docs). Stop both services with Ctrl+C.

## Host the demo

Both parts run on Vercel, as two projects from the same repository.

1. **API project:** import the repository and keep the root as Root Directory. `vercel.json` selects FastAPI and `server.py` is the entry point. In **Storage**, create a Redis database and connect it. Upstash adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`, Redis Cloud a `redis://` address such as `KV_REDIS_URL`; `backend/store.py` finds either, under any prefix. Enter `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `GUARDIAN_PRIVATE_KEY` as environment variables. Redeploy, then open `/health` and `/guardian`.
2. **Web project:** import the same repository again with **Root Directory** `web`, and set `DEFIFLOW_API_URL` to the https address of the API project. It needs no secret. Redeploy after changing the address, because it is read at build time.
3. **Timer:** let a service such as cron-job.org open `https://<api project>/guardian` once a minute. Vercel's own timer runs once a day on the Hobby plan.
4. Run only one guardian per key. When the host is live, empty `GUARDIAN_PRIVATE_KEY` in the local `.env`: two guardians could trigger the same rule twice.

Vercel runs code only during requests, so there is no background loop. `backend/hosted.py` does one check per status request, at most every 6 seconds, with a lock and its state in Redis. The pages that show the guardian ask every few seconds. When nobody is there, only the timer does. Locally the guardian is one process that checks every 6 seconds.

The agent accepts `CHAT_PER_HOUR` messages per visitor and `CHAT_PER_DAY` in total, 20 and 200 by default. The visitor is a random id from the browser, so only the daily total is a hard ceiling. Also set a spending limit in the Anthropic Console.

## Playground

The canvas fills the screen; the cards float above it.

- **Loan bar** (top) shows the loan under test. Click it to load an Aave v3 loan by address (mainnet or Fuji, read-only) or from your Fuji wallet, or to type numbers. When the new loan is at least twice as large or small, the amounts and the budget are resized to it.
- **Left dock** adds blocks: Start, Read position, Health check, Alert, Repay debt, Add collateral and Result. Drag blocks, connect their outputs, and click a block to edit it in the **Block settings** card.
- **Stress test** card (top right) runs the flow on the loan after AVAX falls 10%, 20% and 30%. The path each scenario takes is drawn on the canvas, and the card shows the resulting health factor against the 1.05 target.
- **Time machine** card replays the flow over a real AVAX crash and lights up the blocks it uses each hour.
- **Strategy agent** chat (bottom) builds a flow from a goal, changes the one on the canvas (“Lower the repayment to 80 USD”) or answers questions about it, in the language you write in. It shows each draft it tested. A new flow goes to the canvas; a revision is a before and after proposal you choose to apply. Typing just `run` skips the agent.
- **Telegram alerts** card shows the connected bot. Only on-chain events are sent.
- **On-chain protection** card opens an Aave loan on Fuji if you have none, approves the tested plan for it and runs protection.

Try this: click the loan bar, type a debt of 1.02 on the live Fuji loan and run the sample flow. On 3 Dec 2026, AVAX −30% failed the 1.05 target. Press **Revise from traces** and the agent looks for a fix within the budget.

### The agent and the budget gate

Claude works in a tool loop (`backend/agent.py`): it drafts a flow, the server validates it, applies the budget gate and simulates it, and rejected drafts go back with the reason. Only an accepted draft can be presented. Without an `ANTHROPIC_API_KEY` the chat is off and says so.

The Claude agent has three more tools. `compare_plans` spends the full budget three ways (repay, add, both) and replays each on the backtest. `read_market` and `read_aave_position` read Aave v3 and Chainlink on Avalanche mainnet through the public RPC (`backend/aave.py`), always at one block. An address is looked up only when the user wrote it in the chat. Nothing is signed or sent, and reading a wallet in the chat does not change the loan under test. The distance to liquidation in AVAX price is given only when all collateral is AVAX or sAVAX and none of the debt is, because only then one price decides it. For sAVAX this assumes its rate to AVAX stays the same.

The budget in the chat header (`repay_usd`, `add_avax`) is checked on the server for every draft, and again before a backtest or an approval. Each path also allows only one intervention, and the server rejects loops, missing connections and unreachable blocks.

## Backtest

`backend/backtest.py` replays a flow over the hourly candles in `backend/data/avax_hourly.json`: five historic crises, and the last 7, 30 and 90 days before the download date. The 7 and 30 day periods are cut from the 90 day candles. Crises and periods are scored separately, because the periods overlap. Each window is scaled to open at the loan's AVAX price. In every hour the low is checked for liquidation first, then the flow runs on the close. The budget is one reserve for the whole window, as in `AaveGuard.protect`, and a block only fires when the reserve covers its full amount. The same loan without a plan is replayed next to it.

Liquidation uses the loan's own threshold and Aave v3's AVAX penalty on Avalanche (`PENALTY` in the code names the source). A liquidated loan is closed in full at health factor 1. Each window reports the penalty and what the owner holds at the end, unspent budget included, with and without the plan. Not modelled: partial liquidation of loans above 2,000 USD, interest, gas and slippage. `python scripts/fetch_prices.py` downloads the candles again.

The home page shows the example loan (100 AVAX at 15 USD, 876 USD debt) with a sample plan whose settings were chosen by searching these same windows. The interface says so. The **Backtest** page tests the flow and loan saved in the playground, and a goal typed on the home page is handed to the playground agent through `sessionStorage`, never through a link.

## Run history

The [Runs](http://127.0.0.1:3000/runs) page keeps every playground run in this browser. It charts the worst-case health factor of each run against the 1.05 target, compares any two runs scenario by scenario with the flow changes between them, and marks which plans were approved on Fuji. **Open** puts a run's flow back on the canvas.

## Telegram alerts

Alerts are sent by the API server with the bot token in `.env`; the token never reaches the browser.

1. In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot`, and copy the token into `TELEGRAM_BOT_TOKEN` (copy `.env.example` to `.env` first).
2. Open your new bot and send it `/start` or any message.
3. Restart `demo.py`. The playground's Telegram alerts card shows the bot as Connected.

Without `TELEGRAM_CHAT_ID`, the server sends to the last chat that messaged the bot. Telegram only keeps those messages for 24 hours, so set `TELEGRAM_CHAT_ID` before a demo.

Three things are sent, all about the chain: a protection after its receipt was checked on Fuji, an Alert block of the approved flow that the live health factor newly reached, and a guardian problem that needs the owner. Sends are limited to one every 10 seconds.

## Protecting a loan on Fuji

You need an EVM wallet extension (Core or MetaMask) and about 1.5 test AVAX from the [Builder Console faucet](https://build.avax.network/console/primary-network/faucet). Test USDC can be borrowed in the app or comes from the [Circle faucet](https://faucet.circle.com).

1. With `registryAddress` set to `null` in `web/public/fuji.json`, press **Deploy contract**. The app compares the on-chain code with the build output. Put the address in `registryAddress` there and in `backend/data/fuji.json`: other browsers read the first, the API and the guardian the second, because a host like Vercel ships only the backend folder. A test checks that both match.
2. Without an Aave loan, **Supply AVAX** (through Aave's gateway) and **Borrow USDC**. The suggested amount starts at health factor 1.3. The loan is in your own Aave account.
3. **Test on this loan**, run the flow, then **Approve plan and lock reserve**. The wallet first approves the exact USDC reserve, then `approvePlan` stores the rules and locks the reserve.
4. **Run protection** executes the approved rule for the current health factor. Anyone may call it, but the caller chooses neither action nor amount. To see it without a market fall, approve a rule whose threshold is above the current health factor.
5. **End plan and withdraw reserve** returns the rest of the reserve. The Aave loan is not touched.

After a protection, the server reads the receipt from Fuji, checks that the event came from a contract running exactly this code, and sends the result to Telegram.

Known limits: a repay rule works only for a USDC debt, the guardian only acts while the API runs, and a plan cannot help after its reserve is spent.

`npm.cmd --prefix web run contract` regenerates the ABI and bytecode. [Fuji network details](https://build.avax.network/docs/primary-network)

## Guardian agent

`backend/guardian.py` runs inside the API. Every 6 seconds it reads the plan and rules of each enrolled wallet and its health factor on Aave, works out what `AaveGuard.protect` would do, and calls it when a rule matches. Enrol with **Let the guardian watch this loan** in the on-chain card. The browser sends the approved flow along, and the server accepts it only if its hash is the one approved on-chain. Its Alert blocks then send Telegram messages. The list is kept in `backend/data/guardian_watch.json`.

Without `GUARDIAN_PRIVATE_KEY` it is watch-only. To activate it:

1. Run `python scripts/create_guardian.py`. It writes a fresh key to `.env` and prints only the address.
2. Send that address about 0.05 test AVAX on Fuji. Never use a wallet that holds real funds.
3. Restart `demo.py`. The On-chain page shows **Active on Fuji**.

It signs only `protect(owner)` with value 0 on chain 43113, after checking that the contract runs our build and that the call would succeed. If the reserve is too low or no rule covers the risk, it asks the owner for help on Telegram. Claude writes a short review after such events and never decides. Enrol again after approving a new plan.

## Architecture

```text
Next.js / TypeScript    playground canvas, chat, report and receipt cards
        │ same-origin /api
FastAPI                 /loan/...            → Aave v3 loan by address, live example terms
                        /playground/run      → graph validation → stress test → report
                        /playground/chat     → agent loop → steps and result, one JSON per line
                        /playground/backtest → budget gate → replay over real prices
                        /vault/plan          → budget gate → on-chain rules
                        /guardian, /guardian/watch → guardian status and enrolment
                        /vault/notify        → Fuji receipt check → Telegram
        │ report and flow hashes
Browser / viem          wallet approval
        └ Fuji          AaveGuard → rules, reserve, report hash → Aave v3 loan
```

| Component | Role |
| --- | --- |
| `backend/playground.py` | Workflow schema, graph validation, conditional execution and scenario traces. |
| `backend/designer.py` | Budget model, the budget gate check and the plan shapes the agent compares. |
| `backend/alerts.py` | Telegram delivery. Errors never include the bot token. |
| `backend/simulator.py` | The loan model and the three price falls, in Decimal arithmetic. |
| `backend/backtest.py` | Replay over saved real prices, also used by the agent's `backtest_flow` tool. |
| `backend/agent.py` | Claude tool loop behind the chat, with its limits and error messages. |
| `backend/aave.py` | Read-only Aave v3 and Chainlink reads, mainnet and Fuji. |
| `backend/agents.py` | Claude client. |
| `backend/vault.py` | Turns a tested flow into contract rules, and verifies protection receipts on Fuji. |
| `backend/guardian.py` | Background agent that triggers approved rules and sends alerts. |
| `backend/hosted.py`, `backend/store.py` | The guardian without a background process, and its Redis memory. |
| `backend/wishlist.py` | Home page wishlist. Locally in `backend/data/wishlist.json`, hosted in the Redis hash `defiflow:wishlist`. With `RESEND_API_KEY` and `WISHLIST_EMAIL_TO` set, each signup is also emailed to the owner. |
| `backend/limits.py` | Message limits of the agent. |
| `contracts/AaveGuard.sol` | Stores the rules and the reserve for a loan in Aave v3, and repays or supplies for its owner. Extends `ReportRegistry.sol`, which logs the report and plan hashes. |
| `web/` | Landing page, playground, backtest, on-chain page and run history. Run history lives in the browser's local storage. |

The playground opens with `demoLoan` in `web/lib/loan.ts`, our own loan on Aave v3 Fuji, read live. The sample flow and budget are resized to it. The sample plan on the home and backtest pages uses an example loan: 100 AVAX at 15 USD, 876 USD of debt, health factor 1.25 under the 73% mainnet threshold. Target health factor 1.05.

The visual flow, block validation and execution-trace ideas build on [FlowForge](https://github.com/try-flowforge).

## Checks

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe scripts\check_agent.py   # live Claude API, costs a little
npm.cmd --prefix web run test:contract
npm.cmd --prefix web run build
```

To verify a downloaded report, compare `Get-FileHash -Algorithm SHA256 defiflow-report.json` with the report hash in the app. The hashed input is UTF-8 JSON with sorted keys and no whitespace.

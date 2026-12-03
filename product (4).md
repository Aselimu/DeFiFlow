# DeFiFlow — Product.md

> **Version:** 0.2 · **Date:** 23 November 2026  
> **Context:** 4Vision × Team1 Avalanche Hackathon · **Build time:** 6 hours  
> **Status:** Hackathon MVP specification · **Chain:** Avalanche Fuji Testnet (C-Chain, chain ID 43113)

## 1. Product in one sentence

**DeFiFlow** is an AI-native DeFi agent workbench that turns a user's goal into alternative workflow strategies, **simulates stress scenarios**, critiques failures, replans once, and produces a transparent **test report** before any approved on-chain action.

**Tagline:** *Plan. Stress-test. Explain. Approve.*

The hackathon demo uses **Avalanche Fuji**, not Solana. Solaris AI Flow is a Solana competitor, not our network dependency. Longer-term multi-chain support (e.g., Avalanche, EVM chains, Solana) is optional and explicitly **not** part of this MVP.

## 2. Problem & differentiation

DeFi automation builders can generate workflows and execute trades. The harder question: **What does an AI-designed workflow do when market conditions, liquidity or data quality deteriorate?** A wrong automated financial action can be costly.

**Our wedge:** make agent reasoning and the *failure behaviour of whole workflows* inspectable: proposed plans → deterministic scenarios → critique/replan → reproducible report. This is a positioning hypothesis, **not** a proven unique feature; competitors already offer elements of building, simulation and execution.

**Initial buyer hypothesis (post-hackathon):** developers of DeFi agents, protocol teams and treasury automation teams. A generic retail yield bot is not the target.

## 3. Six-hour MVP: one clear demo

**User prompt:** “Monitor a demo AVAX lending position. If AVAX drops sharply, evaluate how to reduce liquidation risk. Compare alternatives and show what can go wrong.”

**Demo flow:**

1. User enters the goal; the **Planner Agent** returns **two structured alternatives** (e.g., repay part of a demo debt vs add demo collateral).
2. A **deterministic Python Simulator** tests each plan under **three scenarios**: AVAX −10%, AVAX −30%, and a liquidity/slippage stress case. Figures use *declared synthetic assumptions*, not live protocol execution.
3. **Critic Agent** reads outcomes, points out failure cases and asks for **at most one replan** where appropriate.
4. **Policy checks** reject any unsupported or out-of-bounds action independently of the LLM.
5. UI displays **plan comparison + pass/fail test report** with assumptions and a node-by-node trace.
6. User explicitly approves a **Fuji testnet receipt** recording the chosen plan/report hash via a small Solidity contract. Show the real transaction hash and explorer link.

**Truth boundary:** The strategies, shocks and financial effects are simulated; the Fuji write is a **real testnet transaction recording a report**, **not** a real lending protection, swap, repayment or proof of financial success.

### Definition of done (P0)

- [ ] Natural-language goal yields two valid JSON plans from a fixed tool/action catalog.
- [ ] Each plan runs through **3 reproducible scenarios** with clear assumptions.
- [ ] Critic compares failures and can trigger **maximum one** replan.
- [ ] Report shows scenario, result, risk flags, reason and trace; user can compare plans.
- [ ] A simple workflow graph shows the chosen plan; no full drag-and-drop editor required.
- [ ] Wallet connects to Fuji and signs a receipt-only contract write.
- [ ] UI shows confirmed transaction hash/explorer link and clearly labels testnet/synthetic outputs.
- [ ] End-to-end presentation works in **2 minutes**.

### Explicitly out of scope

Real money, real swaps/lending execution, live 24/7 triggers, advanced agent memory, unrestricted wallet control, historical backtesting, mainnet forks, custom-script nodes, marketplace, multi-chain, database/account system, five-agent orchestration and prediction claims.

## 4. Agentic architecture (minimal, real behaviour)

```text
User goal
   ↓
Planner Agent (LLM): 2 allowlisted action plans
   ↓
Simulator (deterministic Python): 3 stress scenarios per plan
   ↓
Critic Agent (LLM): analyse traces / identify failed assumptions
   ├─ failed / improvable → 1 bounded replan → simulate again
   └─ acceptable → compare and explain
   ↓
Policy Engine (code): schema + action + numeric limits
   ↓
Test Report → user approval → Avalanche Fuji receipt transaction
```

- **Planner and Critic** may be two roles implemented with the *same LLM API*. Avoid a heavyweight orchestration framework.
- **Simulator is code, not an LLM.** A demonstration model with explicit formulas and mock parameters; do not claim calibrated risk.
- **Policy Engine is authoritative.** LLM agents cannot change permission limits or bypass approval.
- Bound execution: **2 initial plans; max 1 replan; fixed scenario count; max tool/LLM calls**. Store trace for auditability.

### Allowed plan actions (MVP)

`READ_DEMO_POSITION`, `REPAY_DEMO_DEBT`, `ADD_DEMO_COLLATERAL`, `NO_ACTION`, `REQUEST_APPROVAL`, `RECORD_TESTNET_REPORT`. These are **simulation actions** except the final consented receipt recording.

### Stress scenario report (example format; values illustrative)

| Scenario | Plan A: repay demo debt | Plan B: add demo collateral | Report |
|---|---|---|---|
| AVAX −10% | Pass | Pass | Expected health factor trend |
| AVAX −30% | Pass/Fail per model | Pass/Fail per model | Breach or buffer explained |
| Thin liquidity / high slippage | Pass/Fail per rules | Pass/Fail per rules | Execution feasibility warning |

Report includes `scenario_id`, `assumptions`, `plan_id`, `metrics`, `pass_fail`, `failure_reason`, `replan_reason`, `trace[]`, `model_version`, and `SIMULATED` label. **Never fabricate protocol safety guarantees.**

## 5. User experience — one screen, three panels

1. **Goal + Plan:** text input; two strategies; simple five-node visual trace.
2. **Stress Tests:** 3 preset scenarios, per-plan results, agent critique and optional revised plan.
3. **Reliability Report + Fuji:** pass/fail summary, explanations, assumptions, approve testnet receipt, transaction link.

**Demo script (120 seconds):** 0–20 goal → 20–45 two plans → 45–75 stress results → 75–95 critique/replan → 95–120 test report + verified Fuji transaction.

## 6. Stack and implementation

| Layer | Language / tools | Responsibility |
|---|---|---|
| Frontend | **TypeScript**, Next.js, Tailwind, React Flow (lightweight) | Goal, plans, reports, trace |
| Backend | **Python**, FastAPI, Pydantic | Typed plans, policy, simulation |
| AI | LLM structured-output API | Planner + Critic only |
| Blockchain | **Solidity**, Remix, Avalanche Fuji | `ReportRegistry.sol`, on-chain report hash |
| Wallet integration | **TypeScript**, viem (wagmi optional) | Wallet confirmation and explorer receipt |
| Data | JSON / in-memory | No database needed |

**API (minimal):** `POST /plan`, `POST /test` (simulates, critiques and optionally replans); optional `GET /report/{id}` with process-local data. On-chain signing happens in the browser wallet, not in the backend.

**Contract:** `recordReport(bytes32 reportHash, bytes32 planHash)` emits `ReportRecorded(address owner, bytes32 reportHash, bytes32 planHash, uint256 timestamp)`. Receipt hash attests that bytes were recorded by the signer, **not** that simulation is accurate. Never request a seed phrase or store private keys.

**No need:** LangGraph, Redis, Postgres, real oracle integration, custom keeper, Docker deployment pipeline or bespoke financial protocol. Add only if the demo is already stable.

## 7. Six-hour team plan (parallel work)

| Time | AI/backend | Frontend | Blockchain |
|---|---|---|---|
| 0:00–1:00 | Typed plan schema, mock scenario rules | Single-screen layout, plan cards | Fuji wallet setup, deploy receipt contract |
| 1:00–2:15 | Planner, 2 plan outputs | Goal → plans integration | Wallet/viem transaction call |
| 2:15–3:30 | Deterministic 3-scenario simulator | Scenario comparison and trace | Receipt/error UI integration |
| 3:30–4:30 | Critic + one replan + test report | Report visualization | Transaction confirmation |
| 4:30–5:15 | Full-path integration and QA | Full-path integration and QA | Full-path integration and QA |
| 5:15–6:00 | Demo, pitch, fallback recording | Demo, pitch | Demo verification |

**Cut order if late:** (1) editable graph → static graph; (2) remove replan but keep critique; (3) one predefined user goal; (4) reduce LLM narrative. **Keep:** two plans, three tests, transparent report and real Fuji receipt. Prepare API credentials and a funded Fuji test wallet **before** the timed sprint where permitted.

## 8. Startup direction (post-hackathon, not MVP)

**Positioning:** *Reliability testing for autonomous on-chain financial agents.* A developer can bring an existing workflow/agent, simulate stress conditions, check policy violations, review explainable failure traces, and gate release or execution.

**First product wedge:** `agent/workflow JSON → scenario suite → machine-readable reliability report` via SDK/API. The visual builder becomes optional, rather than competing on number of nodes.

**Potential progression:**

1. **0–1 month:** Interview 15–20 agent/protocol developers; validate willingness to pay; one read-only real protocol adapter.
2. **1–3 months:** Reproducible scenario library, actual chain-state simulation via established tools, CI-style validation and paid design partners.
3. **3–9 months:** Observability, alerting, policy gating, audited permissioned execution adapters; additional EVM networks if demanded.
4. **Later:** Solana support requires separate integration and execution architecture; do not promise automatic portability from Avalanche/EVM.

**Business model hypothesis:** free developer tests, usage-based simulation/API, team reliability suite, enterprise controls. Pricing and valuation cannot be responsibly inferred without buyer interviews or usage data.

## 9. Competitive reality

| Product | Where it overlaps | Our *proposed* distinction |
|---|---|---|
| [Solaris AI Flow](https://flow.solarisai.io/) | Solana visual/natural-language DeFi workflows and automation | Avalanche MVP; longer-term agent behaviour tests, not merely chain choice |
| [FrostyFi](https://frostylabs.ai/) | AI + Web3 visual workflow builder | Test report / scenario-first emphasis |
| [INFINIT](https://docs.infinit.tech/) | AI DeFi strategy, simulation and execution | Developer-facing reliability QA rather than strategy consumption |
| [FlowForge](https://ethglobal.com/showcase/flowforge-ntx18) | Hackathon AI workflow builder | Behavioural failure tests and report as hero feature |
| [Almanak](https://docs.almanak.co/) | Agent strategies, testing/backtesting/execution | Strong overlapping capability; validate specific integration gap |
| [Tenderly](https://tenderly.co/) | Transaction and state simulation | Integrate transaction simulation; focus on *multi-step agent decision* tests |

**Important:** No verified unique moat yet. “Agentic,” “simulation” and “reporting” are not by themselves novel. Prove value by finding specific failures existing tools cannot easily detect, reproducibly, for paying development teams.

## 10. Safety, success and next decision

**Safety:** Synthetic-vs-real labeling, allowlisted actions, deterministic policy gates, wallet-signed testnet-only write, no arbitrary LLM code execution, no custody, no live-money claims. Production would require audits, oracle checks, slippage/gas limits, revocable permissions, emergency stops, replay/reorg handling and relevant legal review.

**Hackathon success:** 2 plans + 3 repeatable stress cases + useful failure explanation/replan + clear report + verified Fuji receipt, presented in ≤2 minutes.

**Startup validation:** interview 15–20 developers, secure 3–5 design partners, measure repeated tests and whether teams would pay for release-gating / failure detection. If this adds no material value over Almanak/Tenderly/other builders, change the wedge.

**Product decision:** **Avalanche-first agentic strategy stress-testing MVP.** Do not build a general DeFi n8n in six hours. The long-term ambition is chain-agnostic reliability infrastructure, not an Avalanche-only consumer trading bot.

### References

- Avalanche developer docs: https://build.avax.network/docs/primary-network
- Team1 hackathon prep: https://github.com/avalancheteam1/workshops/blob/main/workshops/hackathon-prep/en/README.md
- Solaris: https://flow.solarisai.io/
- INFINIT: https://docs.infinit.tech/
- FlowForge: https://ethglobal.com/showcase/flowforge-ntx18
- Almanak: https://docs.almanak.co/
- Tenderly: https://tenderly.co/

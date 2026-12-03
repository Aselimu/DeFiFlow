// Runs our bytecode against Aave's real code and state on Fuji, in a local fork. Nothing is sent to the network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test, { after } from "node:test";
import { createBlock } from "@ethereumjs/block";
import { Common, Mainnet } from "@ethereumjs/common";
import { RPCBlockChain, RPCStateManager } from "@ethereumjs/statemanager";
import {
  bytesToHex,
  createAccount,
  createAddressFromString,
  hexToBytes,
} from "@ethereumjs/util";
import { createVM } from "@ethereumjs/vm";
import {
  createPublicClient,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  keccak256,
  maxUint128,
  maxUint256,
  parseAbi,
  parseEther as e,
  parseEventLogs,
  parseUnits,
} from "viem";

const file = (name) =>
  JSON.parse(readFileSync(new URL("../public/" + name, import.meta.url), "utf8"));
const guardAbi = file("registry-abi.json");
const build = file("registry-build.json");
const RPC = "https://api.avax-test.network/ext/bc/C/rpc";
const POOL = "0x8B9b2AF4afB389b4a70A474dfD4AdCD4a302bb40";
const USDC = "0x5425890298aed601595a70AB815c96711a31Bc65";
const FEED = "0x5498BB86BC934c8D34FDA08E81D444153d0D06aD";
const GATEWAY = "0x3d2ee1AB8C3a597cDf80273C684dE0036481bE3a";
const WAVAX = "0xd00ae08403B9bbb9124bB305C09058E32C39A48c";
const abi = [
  ...guardAbi,
  ...parseAbi([
    "function depositETH(address pool, address onBehalfOf, uint16 ref) payable",
    "function borrow(address asset, uint256 amount, uint256 mode, uint16 ref, address onBehalfOf)",
    "function setUserUseReserveAsCollateral(address asset, bool use)",
    "function getUserAccountData(address) view returns (uint256 collateral, uint256 debt, uint256 available, uint256 threshold, uint256 ltv, uint256 hf)",
    "function supply(address asset, uint256 amount, address onBehalfOf, uint16 ref)",
    "function approve(address, uint256) returns (bool)",
    "function transfer(address, uint256) returns (bool)",
    "function balanceOf(address) view returns (uint256)",
    "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
  ]),
];
const EMPTY_ROOT = "0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421";
const usdc = (x) => parseUnits(x, 6);
const REPAY = 0,
  ADD = 1;
const rule = (hfMin, hfMax, action, amount) => ({
  hfMin: e(hfMin),
  hfMax: e(hfMax),
  action,
  amount,
});
const report = "0x" + "12".repeat(32);
const plan = "0x" + "34".repeat(32);

// Code that answers every call with the words of latestRoundData. Aave calls latestAnswer, so the first is the price too.
const feedCode = (answer, at) =>
  hexToBytes(
    "0x" +
      [answer, answer, at, at, 1n]
        .map(
          (w, i) =>
            "7f" + w.toString(16).padStart(64, "0") + "60" + (i * 32).toString(16).padStart(2, "0") + "52",
        )
        .join("") +
      "60a06000f3",
  );

const chain = createPublicClient({ transport: http(RPC, { retryCount: 5, retryDelay: 800 }) });
const at = await chain.getBlock({ blockTag: "latest" });

// The public RPC has no eth_getProof, which the fork uses to read accounts. This bridge answers it from plain reads,
// and keeps every answer, because the fork stays at one block.
const known = new Map();
async function answer({ method, params }) {
  if (method !== "eth_getProof") return chain.request({ method, params });
  const [address, , block] = params;
  const [balance, nonce, code] = await Promise.all(
    ["eth_getBalance", "eth_getTransactionCount", "eth_getCode"].map((m) =>
      chain.request({ method: m, params: [address, block] }),
    ),
  );
  return { balance, nonce, codeHash: keccak256(code), storageHash: EMPTY_ROOT };
}
const bridge = createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  const call = JSON.parse(body);
  const key = JSON.stringify([call.method, call.params]);
  if (!known.has(key)) known.set(key, answer(call));
  try {
    res.end(JSON.stringify({ jsonrpc: "2.0", id: call.id, result: await known.get(key) }));
  } catch (error) {
    known.delete(key);
    res.end(JSON.stringify({ jsonrpc: "2.0", id: call.id, error: { code: -1, message: String(error) } }));
  }
});
await new Promise((done) => bridge.listen(0, "127.0.0.1", done));
const FORK = "http://127.0.0.1:" + bridge.address().port;
after(() => bridge.close());

async function setup() {
  const common = new Common({ chain: { ...Mainnet, chainId: 43113 }, hardfork: "cancun" });
  const stateManager = new RPCStateManager({ provider: FORK, blockTag: at.number, common });
  const vm = await createVM({
    common,
    stateManager,
    blockchain: new RPCBlockChain(FORK),
  });
  const block = createBlock(
    { header: { number: at.number, timestamp: at.timestamp, gasLimit: 30_000_000n } },
    { common },
  );
  const [owner, other] = ["d1", "d2"].map((x) => createAddressFromString("0x" + x.repeat(20)));
  for (const who of [owner, other])
    await stateManager.putAccount(who, createAccount({ balance: e("100") }));
  const deployed = await vm.evm.runCall({ caller: owner, block, data: hexToBytes(build.bytecode) });
  assert.equal(deployed.execResult.exceptionError, undefined);
  const guard = deployed.createdAddress.toString();
  assert.equal(bytesToHex(await stateManager.getCode(deployed.createdAddress)), build.runtime);

  async function call(caller, to, functionName, args = [], value = 0n) {
    const { execResult: r } = await vm.evm.runCall({
      block,
      caller,
      to: createAddressFromString(to),
      value,
      gasLimit: 8_000_000n,
      data: hexToBytes(encodeFunctionData({ abi, functionName, args })),
    });
    const data = bytesToHex(r.returnValue);
    if (r.exceptionError) {
      assert.equal(r.exceptionError.error, "revert");
      try {
        return { error: decodeErrorResult({ abi: guardAbi, data }) };
      } catch {
        return { error: { errorName: "other", data } };
      }
    }
    return {
      value: decodeFunctionResult({ abi, functionName, data }),
      events: parseEventLogs({
        abi: guardAbi,
        logs: (r.logs ?? []).map(([address, topics, d]) => ({
          address: bytesToHex(address),
          topics: topics.map((t) => bytesToHex(t)),
          data: bytesToHex(d),
        })),
      }),
    };
  }
  const ok = async (...args) => {
    const result = await call(...args);
    assert.equal(result.error, undefined, `${args[2]}: ${result.error?.errorName} ${result.error?.args ?? result.error?.data}`);
    return result;
  };
  const me = owner.toString();
  const hf = async () => (await ok(other, POOL, "getUserAccountData", [me])).value[5];
  const price = async () => (await ok(other, FEED, "latestRoundData")).value[1];
  // A real Aave loan: 2 AVAX in, USDC out until the health factor is close to the target.
  async function borrow(target = 1.25) {
    await ok(owner, GATEWAY, "depositETH", [POOL, me, 0], e("2"));
    const [collateral, , , threshold] = (await ok(other, POOL, "getUserAccountData", [me])).value;
    const debt = (collateral * threshold) / 10_000n / 100n;
    await ok(owner, POOL, "borrow", [USDC, (debt * 100n) / BigInt(Math.round(target * 100)), 2n, 0, me]);
  }
  return {
    call,
    ok,
    hf,
    borrow,
    owner,
    other,
    me,
    guard,
    price,
    setPrice: (value) =>
      stateManager.putCode(createAddressFromString(FEED), feedCode(value, at.timestamp)),
    avax: async (who) => (await stateManager.getAccount(createAddressFromString(who))).balance,
    usdcOf: async (who) => (await ok(other, USDC, "balanceOf", [who])).value,
  };
}
const protectedEvent = (r) => r.events.find((x) => x.eventName === "Protected").args;

test("a stranger can trigger the approved repayment of a real Aave loan, and the rest comes back", async () => {
  const t = await setup();
  await t.borrow();
  const before = await t.hf();
  assert.ok(before > e("1.24") && before < e("1.26"));
  await t.ok(t.owner, USDC, "approve", [t.guard, usdc("3")]);
  const rules = [rule("0", "1.3", REPAY, usdc("1"))];
  const had = await t.usdcOf(t.me);
  const approved = await t.ok(t.owner, t.guard, "approvePlan", [usdc("3"), rules, report, plan]);
  assert.deepEqual(approved.events.map((x) => x.eventName), ["ReportRecorded", "Approved"]);
  assert.equal(await t.usdcOf(t.me), had - usdc("3"));

  const event = protectedEvent(await t.ok(t.other, t.guard, "protect", [t.me]));
  assert.equal(event.amount, usdc("1"));
  assert.equal(event.hfBefore, before);
  assert.equal(event.hfAfter, await t.hf());
  assert.ok(event.hfAfter > before);
  assert.equal(event.planHash, plan);
  // 1 of about 8 USDC repaid lifts the health factor above the rule, so it cannot run again.
  assert.equal((await t.call(t.other, t.guard, "protect", [t.me])).error.errorName, "NoRuleMatches");

  const left = (await t.ok(t.other, t.guard, "getGuard", [t.me])).value.reserveUsdc;
  const wallet = await t.usdcOf(t.me);
  await t.ok(t.owner, t.guard, "withdraw");
  assert.equal(await t.usdcOf(t.me), wallet + left);
  assert.equal(await t.usdcOf(t.guard), 0n);
  for (const name of ["protect", "withdraw"])
    assert.equal(
      (await t.call(t.owner, t.guard, name, name === "protect" ? [t.me] : [])).error.errorName,
      "NoPlan",
    );
});

test("a fall of the Chainlink price that Aave reads triggers the collateral rule", async () => {
  const t = await setup();
  await t.borrow();
  const rules = [rule("0", "1.1", ADD, e("0.5"))];
  await t.ok(t.owner, t.guard, "approvePlan", [0n, rules, report, plan], e("0.7"));
  assert.equal((await t.call(t.other, t.guard, "protect", [t.me])).error.errorName, "NoRuleMatches");
  await t.setPrice(((await t.price()) * 80n) / 100n);
  const event = protectedEvent(await t.ok(t.other, t.guard, "protect", [t.me]));
  assert.ok(event.hfBefore < e("1.01") && event.hfAfter > e("1.2"));
  assert.equal(await t.avax(t.guard), e("0.2"));
  await t.setPrice(((await t.price()) * 80n) / 100n);
  const empty = await t.call(t.other, t.guard, "protect", [t.me]);
  assert.equal(empty.error.errorName, "BudgetExceeded");
  assert.deepEqual(empty.error.args, [e("0.5"), e("0.2")]);
  const wallet = await t.avax(t.me);
  await t.ok(t.owner, t.guard, "withdraw");
  assert.equal(await t.avax(t.me), wallet + e("0.2"));
});

test("invalid plans are refused and other people's reserves stay untouched", async () => {
  const t = await setup();
  const good = [rule("0", "1.3", REPAY, usdc("1"))];
  const refuse = async (who, reserve, rules, name, value) =>
    assert.equal(
      (await t.call(who, t.guard, "approvePlan", [reserve, rules, report, plan], value)).error.errorName,
      name,
    );
  await refuse(t.owner, usdc("1"), good, "NoLoan");
  await t.borrow();
  await refuse(t.owner, usdc("1"), [], "InvalidRule");
  await refuse(t.owner, usdc("1"), Array(9).fill(good[0]), "InvalidRule");
  await refuse(t.owner, usdc("1"), [rule("1", "1", REPAY, 1n)], "InvalidRule");
  await refuse(t.owner, usdc("1"), [{ ...good[0], hfMax: maxUint128, amount: 0n }], "InvalidRule");
  await refuse(t.owner, usdc("0.5"), good, "BudgetExceeded");
  await refuse(t.owner, 0n, [rule("0", "1.3", ADD, e("1"))], "BudgetExceeded", e("0.5"));
  // Without a USDC approval the transfer fails and nothing is stored.
  assert.ok((await t.call(t.owner, t.guard, "approvePlan", [usdc("1"), good, report, plan])).error);
  assert.equal((await t.ok(t.other, t.guard, "getRules", [t.me])).value.length, 0);

  await t.ok(t.owner, USDC, "approve", [t.guard, maxUint256]);
  await t.ok(t.owner, t.guard, "approvePlan", [usdc("1"), good, report, plan]);
  await refuse(t.owner, usdc("1"), good, "PlanExists");
  assert.equal((await t.call(t.other, t.guard, "withdraw")).error.errorName, "NoPlan");
  assert.equal(await t.usdcOf(t.guard), usdc("1"));
});

test("a rule larger than the debt pays only the debt, and a supply that does not help is reverted", async () => {
  const t = await setup();
  await t.borrow(6);
  // The second wallet borrows too and gives the owner more USDC than the owner owes.
  const friend = t.other.toString();
  await t.ok(t.other, GATEWAY, "depositETH", [POOL, friend, 0], e("4"));
  await t.ok(t.other, POOL, "borrow", [USDC, usdc("12"), 2n, 0, friend]);
  await t.ok(t.other, USDC, "transfer", [t.me, usdc("12")]);
  await t.ok(t.owner, USDC, "approve", [t.guard, maxUint256]);
  await t.ok(t.owner, USDC, "approve", [POOL, maxUint256]);

  // AVAX that is switched off as collateral cannot protect anything, so the reserve is not spent on it.
  await t.ok(t.owner, POOL, "supply", [USDC, usdc("6"), t.me, 0]);
  await t.ok(t.owner, POOL, "setUserUseReserveAsCollateral", [WAVAX, false]);
  await t.ok(t.owner, t.guard, "approvePlan", [0n, [rule("0", "10", ADD, e("1"))], report, plan], e("1"));
  assert.equal((await t.call(t.other, t.guard, "protect", [t.me])).error.errorName, "NotImproved");
  assert.equal(await t.avax(t.guard), e("1"));
  await t.ok(t.owner, t.guard, "withdraw");

  const owed = usdc("5") - 1n;
  await t.ok(t.owner, t.guard, "approvePlan", [usdc("5"), [rule("0", "10", REPAY, usdc("5"))], report, plan]);
  const event = protectedEvent(await t.ok(t.other, t.guard, "protect", [t.me]));
  assert.ok(event.amount > 0n && event.amount < owed);
  assert.equal(event.hfAfter, maxUint256);
  assert.equal(await t.usdcOf(t.guard), usdc("5") - event.amount);
  assert.equal((await t.ok(t.other, t.guard, "getGuard", [t.me])).value.reserveUsdc, usdc("5") - event.amount);
  assert.equal((await t.call(t.other, t.guard, "protect", [t.me])).error.errorName, "NoLoan");
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
} from "viem";
import {
  confirm,
  InvalidReceipt,
  loadConfig,
  submitDeployment,
  submitReport,
} from "../lib/fuji.ts";

test("wallet deployment and recording use separate Fuji requests and verify the exact receipt", async (t) => {
  const account = "0x1111111111111111111111111111111111111111";
  const registry = "0x2222222222222222222222222222222222222222";
  const deploymentHash = "0x" + "33".repeat(32);
  const recordHash = "0x" + "44".repeat(32);
  const report = "0x" + "55".repeat(32);
  const plan = "0x" + "66".repeat(32);
  const artifact = (name) =>
    JSON.parse(
      readFileSync(new URL("../public/" + name, import.meta.url), "utf8"),
    );
  const abi = artifact("registry-abi.json");
  const build = artifact("registry-build.json");
  const config = { registryAddress: null, abiPath: "/custom-abi.json" };
  const log = {
    address: registry,
    topics: encodeEventTopics({
      abi,
      eventName: "ReportRecorded",
      args: { owner: account, reportHash: report, planHash: plan },
    }),
    data: encodeAbiParameters([{ type: "uint256" }], [123n]),
  };
  let currentChain = "0x1";
  const sent = [];
  const provider = {
    request: async ({ method, params }) => {
      switch (method) {
        case "eth_requestAccounts":
          return [account];
        case "eth_chainId":
          return currentChain;
        case "wallet_switchEthereumChain":
          currentChain = params[0].chainId;
          return null;
        case "eth_sendTransaction":
          assert.equal(currentChain.toLowerCase(), "0xa869");
          sent.push(params[0]);
          return params[0].to ? recordHash : deploymentHash;
        default:
          throw Error("Unexpected wallet method " + method);
      }
    },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { origin: "http://localhost" }, ethereum: provider },
  });
  const saved = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      setItem: (k, v) => saved.set(k, v),
      getItem: (k) => saved.get(k) ?? null,
    },
  });
  t.after(() => {
    delete globalThis.window;
    delete globalThis.localStorage;
  });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const path = new URL(url);
    if (path.origin === "http://localhost") {
      const assets = {
        "/fuji.json": config,
        "/custom-abi.json": abi,
        "/registry-build.json": build,
      };
      return Response.json(assets[path.pathname]);
    }
    assert.equal(path.hostname, "api.avax-test.network");
    const { method, params, id } = JSON.parse(init.body);
    let result;
    switch (method) {
      case "eth_getCode":
        result = build.runtime;
        break;
      case "eth_call":
        result = "0x";
        break;
      case "eth_getTransactionReceipt":
        result = {
          status: "0x1",
          from: account,
          to: params[0] === recordHash ? registry : null,
          contractAddress: params[0] === deploymentHash ? registry : null,
          blockNumber: "0x1",
          transactionHash: params[0],
          logs: params[0] === recordHash ? [log] : [],
        };
        break;
      default:
        throw Error("Unexpected RPC read " + method);
    }
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  assert.equal((await loadConfig()).address, null);
  const deployment = await submitDeployment();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data, build.bytecode);
  assert.equal((await confirm(deployment, abi)).address, registry);
  const ready = await loadConfig();
  assert.equal(ready.address, registry);
  const tx = await submitReport(ready, report, plan);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].to, registry);
  assert.equal(
    sent[1].data,
    encodeFunctionData({
      abi,
      functionName: "recordReport",
      args: [report, plan],
    }),
  );
  assert.equal((await confirm(tx, abi)).hash, recordHash);
  await assert.rejects(confirm({ ...tx, plan: report }, abi), InvalidReceipt);
  config.registryAddress = account;
  assert.equal((await loadConfig()).address, account);
  assert.equal(sent.length, 2);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createVM } from "@ethereumjs/vm";
import {
  bytesToHex,
  createAddressFromString,
  hexToBytes,
} from "@ethereumjs/util";
import { decodeEventLog, encodeFunctionData, getAddress, zeroHash } from "viem";

const artifact = (filename) =>
  JSON.parse(
    readFileSync(new URL("../public/" + filename, import.meta.url), "utf8"),
  );
const abi = artifact("registry-abi.json");
const build = artifact("registry-build.json");

test("deployed bytecode emits the approved hashes and rejects empty commitments", async () => {
  const vm = await createVM();
  const caller = createAddressFromString(
    "0x00000000000000000000000000000000000000be",
  );
  const deployment = await vm.evm.runCall({
    caller,
    data: hexToBytes(build.bytecode),
  });
  assert.equal(deployment.execResult.exceptionError, undefined);
  const to = deployment.createdAddress;
  assert.ok(to);
  assert.equal(bytesToHex(await vm.stateManager.getCode(to)), build.runtime);
  const report = "0x" + "12".repeat(32);
  const plan = "0x" + "34".repeat(32);
  const record = (reportHash, planHash) =>
    vm.evm.runCall({
      caller,
      to,
      data: hexToBytes(
        encodeFunctionData({
          abi,
          functionName: "recordReport",
          args: [reportHash, planHash],
        }),
      ),
    });
  const result = await record(report, plan);
  assert.equal(result.execResult.exceptionError, undefined);
  const [[emitter, topics, data]] = result.execResult.logs;
  assert.equal(bytesToHex(emitter), to.toString());
  const event = decodeEventLog({
    abi,
    topics: topics.map((t) => bytesToHex(t)),
    data: bytesToHex(data),
  });
  assert.equal(event.eventName, "ReportRecorded");
  assert.equal(event.args.owner, getAddress(caller.toString()));
  assert.equal(event.args.reportHash, report);
  assert.equal(event.args.planHash, plan);
  for (const [r, p] of [
    [zeroHash, plan],
    [report, zeroHash],
  ]) {
    const invalid = await record(r, p);
    assert.equal(invalid.execResult.exceptionError?.error, "revert");
    assert.equal(invalid.execResult.logs.length, 0);
  }
});

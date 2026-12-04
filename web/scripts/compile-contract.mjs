import { readFileSync, writeFileSync } from "node:fs";
import solc from "solc";
import { toEventSelector } from "viem";

// AaveGuard inherits ReportRegistry, so one deployment serves both.
const files = ["ReportRegistry.sol", "AaveGuard.sol"];
const input = {
  language: "Solidity",
  sources: Object.fromEntries(
    files.map((name) => [
      name,
      {
        // Same bytecode on every machine, whatever line endings the checkout uses.
        content: readFileSync(
          new URL("../../contracts/" + name, import.meta.url),
          "utf8",
        ).replaceAll("\r\n", "\n"),
      },
    ]),
  ),
  settings: {
    evmVersion: "paris",
    optimizer: { enabled: true, runs: 200 },
    outputSelection: {
      "*": {
        "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"],
      },
    },
  },
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = output.errors?.filter((entry) => entry.severity === "error");
if (errors?.length)
  throw Error(errors.map((entry) => entry.formattedMessage).join("\n"));
const { abi, evm } = output.contracts["AaveGuard.sol"].AaveGuard;
for (const [file, data] of Object.entries({
  "registry-abi.json": abi,
  "registry-build.json": {
    compiler: solc.version(),
    protectedTopic: toEventSelector(abi.find((x) => x.name === "Protected")),
    bytecode: "0x" + evm.bytecode.object,
    runtime: "0x" + evm.deployedBytecode.object,
  },
})) {
  writeFileSync(
    new URL("../public/" + file, import.meta.url),
    JSON.stringify(data, null, 2) + "\n",
  );
}
// The API reads its own copy, because a host may ship only the backend folder.
writeFileSync(
  new URL("../../backend/data/registry-build.json", import.meta.url),
  readFileSync(new URL("../public/registry-build.json", import.meta.url)),
);

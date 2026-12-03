import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  http,
  isAddress,
  isAddressEqual,
  parseEventLogs,
  toEventSelector,
  toFunctionSelector,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { avalancheFuji } from "viem/chains";

export const chain = avalancheFuji;
export const explorerTx = (hash: Hex) =>
  "https://testnet.snowtrace.io/tx/" + hash;
export const explorerAddress = (address: Address) =>
  "https://testnet.snowtrace.io/address/" + address;
export const reader = createPublicClient({ chain, transport: http() });
const cacheKey = "defiflow:43113:guard:v3";
export type Config = {
  address: Address | null;
  previous?: Address;
  abi: Abi;
};
export type Pending = {
  kind: "deploy" | "record";
  hash: Hex;
  account: Address;
  registry?: Address;
  report?: Hex;
  plan?: Hex;
};
export class InvalidReceipt extends Error {}

async function asset(path: string) {
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin)
    throw Error("The ABI file must come from the app's own origin.");
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw Error("Could not read the Fuji configuration file.");
  return response.json();
}

export async function loadConfig(): Promise<Config> {
  const config = await asset("/fuji.json");
  const abi: Abi = await asset(config.abiPath);
  const fn = abi.find(
    (x) => x.type === "function" && x.name === "recordReport",
  );
  const event = abi.find(
    (x) => x.type === "event" && x.name === "ReportRecorded",
  );
  if (
    !fn ||
    fn.type !== "function" ||
    toFunctionSelector(fn) !==
      toFunctionSelector("recordReport(bytes32,bytes32)") ||
    !event ||
    event.type !== "event" ||
    toEventSelector(event) !==
      toEventSelector("ReportRecorded(address,bytes32,bytes32,uint256)") ||
    !["owner", "reportHash", "planHash", "timestamp"].every(
      (name, i) =>
        event.inputs[i].name === name && !!event.inputs[i].indexed === i < 3,
    )
  ) {
    throw Error("The ABI does not match the ReportRegistry interface.");
  }
  const address = config.registryAddress ?? localStorage.getItem(cacheKey);
  if (address !== null && !isAddress(address))
    throw Error("Check the Fuji contract address.");
  // The earlier vault held its own test loan. It is kept only so its owner can leave it.
  const previous = isAddress(config.previousAddress ?? "")
    ? getAddress(config.previousAddress)
    : undefined;
  return { abi, address: address && getAddress(address), previous };
}

export async function wallet() {
  const provider = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
  if (!provider)
    throw Error(
      "No EVM wallet found in this browser. Open your wallet extension.",
    );
  const client = createWalletClient({ chain, transport: custom(provider) });
  const [account] = await client.requestAddresses();
  if (!account) throw Error("No wallet account was selected.");
  if ((await client.getChainId()) !== chain.id) {
    try {
      await client.switchChain({ id: chain.id });
    } catch (e) {
      const error = e as { code?: number; cause?: { code?: number } };
      if (error.code !== 4902 && error.cause?.code !== 4902) throw e;
      await client.addChain({ chain });
      await client.switchChain({ id: chain.id });
    }
  }
  if ((await client.getChainId()) !== 43113)
    throw Error("Select the Avalanche Fuji network in your wallet.");
  return { client, account };
}

export async function submitDeployment(): Promise<Pending> {
  const { client, account } = await wallet();
  const build = await asset("/registry-build.json");
  const hash = await client.deployContract({
    abi: [],
    bytecode: build.bytecode,
    account,
  });
  return { kind: "deploy", hash, account };
}

export async function submitReport(
  config: Config,
  report: Hex,
  plan: Hex,
): Promise<Pending> {
  if (!config.address) throw Error("Deploy the Fuji registry contract first.");
  const { client, account } = await wallet();
  if (!(await reader.getCode({ address: config.address })))
    throw Error("No Fuji contract found at this address.");
  const { request } = await reader.simulateContract({
    account,
    address: config.address,
    abi: config.abi,
    functionName: "recordReport",
    args: [report, plan],
  });
  const hash = await client.writeContract(request);
  return {
    kind: "record",
    hash,
    account,
    registry: config.address,
    report,
    plan,
  };
}

export async function confirm(tx: Pending, abi: Abi) {
  const receipt = await reader.waitForTransactionReceipt({
    hash: tx.hash,
    timeout: 60000,
  });
  if (receipt.status !== "success" || !isAddressEqual(receipt.from, tx.account))
    throw new InvalidReceipt(
      "The Fuji transaction failed or the sender changed.",
    );
  if (tx.kind === "deploy") {
    const address = receipt.contractAddress;
    const build = await asset("/registry-build.json");
    if (!address || (await reader.getCode({ address })) !== build.runtime)
      throw new InvalidReceipt(
        "Could not verify the deployed contract's code.",
      );
    localStorage.setItem(cacheKey, address);
    return { address, hash: receipt.transactionHash };
  }
  const events = parseEventLogs({
    abi,
    logs: receipt.logs,
    eventName: "ReportRecorded",
    strict: true,
  });
  const matched = events.some((event) => {
    const args = event.args as {
      owner: Address;
      reportHash: Hex;
      planHash: Hex;
    };
    return (
      tx.registry &&
      isAddressEqual(event.address, tx.registry) &&
      isAddressEqual(args.owner, tx.account) &&
      args.reportHash === tx.report &&
      args.planHash === tx.plan
    );
  });
  if (!matched)
    throw new InvalidReceipt(
      "The receipt does not match the selected report and plan.",
    );
  return { address: tx.registry!, hash: receipt.transactionHash };
}

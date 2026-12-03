# contracts/

- `AaveGuard.sol`: approved rules and the locked reserve for a loan that stays in the owner's Aave v3 account on Fuji.
- `ReportRegistry.sol`: logs report and plan hashes. AaveGuard extends it.
- `v1/`, `v2/`: sources of the retired `GuardedVault` prototypes on Fuji, kept for reference.

Compiled with solc 0.8.30 (optimizer on, 200 runs, EVM version `paris`) and tested in an in-process EVM that forks the real Aave v3 state on Fuji:

```sh
npm --prefix web run test:contract
```

The build output is `web/public/registry-abi.json` and `web/public/registry-build.json`. Changing a contract changes the bytecode, so it must then be redeployed and `web/public/fuji.json`, `hackathon.json` and README section 3 updated.

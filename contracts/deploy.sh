#!/usr/bin/env bash
# Deploy WireLog on Robinhood Chain mainnet. The user runs this.
#   ./deploy.sh          broadcast, verify on Sourcify
#   ./deploy.sh fork     rehearse on a local fork with a throwaway anvil key, nothing leaves the Mac
# Keys live in ../.secrets (deployer.key pays gas; agent.key writes calls, agent.address is its address). Never printed.
set -euo pipefail
cd "$(dirname "$0")"
RPC=https://robinhood-rpc.publicnode.com
CHAIN=4663

if [ "${1:-}" = fork ]; then
  anvil --fork-url "$RPC" --port 8598 --silent >/dev/null 2>&1 &
  ANVIL=$!
  trap 'kill $ANVIL' EXIT
  until cast chain-id --rpc-url http://127.0.0.1:8598 >/dev/null 2>&1; do /bin/sleep 1; done
  # anvil's published test account 0 and 1
  export DEPLOYER_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
  AGENT=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
  export WRITER=$(cast wallet address "$AGENT")
  L=http://127.0.0.1:8598
  forge script script/Deploy.s.sol --rpc-url $L --broadcast >/dev/null
  ADDR=$(jq -r '.receipts[0].contractAddress' broadcast/Deploy.s.sol/$CHAIN/run-latest.json)
  cast send "$ADDR" 'record(bytes8,bool,uint64,bytes32)' "$(cast format-bytes32-string IONQ | cut -c1-18)" true 3130000000 "$(cast keccak rehearsal)" --private-key "$AGENT" --rpc-url $L >/dev/null
  echo "fork ok: $ADDR count=$(cast call "$ADDR" 'count()(uint256)' --rpc-url $L)"
  rm -rf broadcast/Deploy.s.sol/$CHAIN
  exit 0
fi

DEPLOYER_KEY=$(cat ../.secrets/deployer.key)
export DEPLOYER_KEY
# the writer's address is stored next to its key, so the key never appears in a command line
WRITER=$(cat ../.secrets/agent.address)
[[ "$WRITER" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "../.secrets/agent.address is missing or not an address"; exit 1; }
export WRITER
forge script script/Deploy.s.sol --rpc-url "$RPC" --broadcast --slow 2>&1 | grep -viE "private|secret|key" | tail -6
ADDR=$(jq -r '.receipts[0].contractAddress' broadcast/Deploy.s.sol/$CHAIN/run-latest.json)
echo "WireLog $ADDR   writer $WRITER"
forge verify-contract "$ADDR" src/WireLog.sol:WireLog --chain $CHAIN --verifier sourcify --constructor-args "$(cast abi-encode 'c(address)' "$WRITER")" --watch 2>&1 | tail -3 || true

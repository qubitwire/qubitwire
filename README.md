# Qubitwire

Quantum news in, a stock call out.

Qubitwire is an AI agent that reads public headlines about ten quantum computing companies, decides whether each one should move the stock, and publishes a BUY or SELL call on the matching Robinhood Chain stock token. Then it grades itself against the token price at +1 hour and +24 hours.

- Terminal: https://qubitwire.xyz/app
- Docs (rules, data, scoring, proof): https://qubitwire.xyz/docs
- Open API, no key: https://qubitwire.xyz/api/state

## How it decides

Claude Sonnet 5.5 reads each new headline with 48 hours of context, the price move and its own last call, and answers BUY, SELL or PASS with a conviction from 1 to 5, two sentences of reasoning and the main risk. Only a BUY or SELL with conviction 3 or more, resting on a new headline, becomes a call. Guardrails in code (`web/server/server.mjs`, `web/server/rules.mjs`) sit around the model: one company per headline, fresh on arrival, triggered by new news, one story counts once, cooldowns, market hours. If the model is unreachable, the keyword rules make calls on their own and each call says which engine made it.

Every call has a preimage (ticker, side, price, time, headlines, reasoning, model id). Its keccak256 hash is fixed at the moment of the call (`web/server/record.mjs`) and written to the WireLog contract (`contracts/src/WireLog.sol`), live on Robinhood Chain (chain id 4663) at `0xf68da18e75796649d9924933264b5041d86aee76`, source verified on Sourcify.

The agent places no trades and holds no funds. The terminal can swap a stock token on Uniswap v3 from the user's own wallet (`web/src/swap.js`); the user signs every step and Qubitwire adds no fee.

## Layout

| Path | What |
|---|---|
| `web/server/` | Node server: news, prices, the agent, guardrails, scoring, the API |
| `web/src/`, `web/app/`, `web/docs/` | Home page, terminal and docs (Vite) |
| `contracts/` | WireLog (Foundry): an append-only log of call hashes |

## Run

```bash
cd web && npm install && npm run build
OPENROUTER_KEY_FILE=/path/to/key node server/server.mjs   # without a key, the keyword rules run alone
node server/rules.test.mjs
```

```bash
cd contracts && forge install foundry-rs/forge-std && forge test
```

Not financial advice. The scorecard shows whether the calls have worked, including when they have not.

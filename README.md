# n8n-nodes-bitget-public

This is an n8n community node package for reading public market data and receiving real-time price alerts from the [Bitget API v3](https://www.bitget.com/api-doc/common/intro) without requiring API keys or credentials.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

```bash
npm install n8n-nodes-bitget-public
```

## Credentials

No credentials are required. Both nodes in this package only access Bitget public API v3 REST (`https://api.bitget.com/api/v3/market/*`) and WebSocket (`wss://ws.bitget.com/v3/ws/public`) endpoints.

## Included Nodes

1. **Bitget Public** (`bitgetPublic`): Action node for querying current prices and closed candlesticks.
2. **Bitget Public Trigger** (`bitgetPublicTrigger`): Real-time WebSocket trigger node for price alert rules.

All timestamped outputs include both UTC ISO-8601 fields (`*Iso`) and workflow-timezone ISO-8601 fields (`*Workflow`) formatted using the workflow's configured timezone in n8n (via `this.getTimezone()`, defaulting to `UTC`, with millisecond precision and explicit numeric `±HH:MM` offset).

> [!IMPORTANT]
> **Executions view warning (`The value "..." is not supported!`)**: When inspecting past workflow runs in n8n's read-only **Executions** view, dynamically loaded dropdown fields (**Product Type**, **Quote Currency**, and **Asset**) may display a warning icon. This occurs because n8n does not execute `loadOptionsMethod` in the read-only Executions viewer (to avoid making live API calls when reviewing past runs), leaving the dropdown option list empty during UI validation. This warning is purely cosmetic, does **not** affect workflow execution or output data, and disappears when editing the node in the workflow editor.

---

## Bitget Public (Action Node)

### Market

#### Get Current Price

Retrieves the latest traded market price for a selected asset from `/api/v3/market/tickers`, and optionally enriches it in parallel with the high and low price reached so far during the current open candlestick from `/api/v3/market/candles`.

- **Market**: Market category to query (`Crypto` in v1; structured via a market registry to support future asset classes).
- **Product Type**: `Spot` or `Futures`.
- **Quote Currency**: `USDT` or `USDC`.
- **Asset**: Dynamically loaded from `/api/v3/market/instruments` for the selected market, product type, and quote currency. Stores the exact Bitget v3 symbol (for example, `BTCUSDT` on Spot/USDT-Futures and `BTCPERP` on USDC-Futures).
- **Include High & Low**: When enabled, also returns the high, low, and open timestamp of the currently open candle for the selected timeframe.
- **Current Timeframe** (shown when **Include High & Low** is enabled): `15 Minutes` (`15m`), `30 Minutes` (`30m`), `1 Hour` (`1H`), `4 Hours` (`4H`), `1 Day` (`1Dutc`), `1 Week` (`1Wutc`), or `1 Month` (`1Mutc`).

##### Output Fields

| Field                    | Type             | Condition                              | Description                                                                              |
| ------------------------ | ---------------- | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `symbol`                 | `string`         | Always                                 | Bitget v3 symbol (e.g. `BTCUSDT`, `BTCPERP`)                                             |
| `category`               | `string`         | Always                                 | Bitget v3 category (`SPOT`, `USDT-FUTURES`, `USDC-FUTURES`)                              |
| `market`                 | `string`         | Always                                 | Selected market key (e.g. `crypto`)                                                      |
| `price`                  | `number`         | Always                                 | Latest traded price (`lastPrice`)                                                        |
| `timestamp`              | `number`         | Always                                 | Ticker timestamp in Unix milliseconds                                                    |
| `timestampIso`           | `string`         | Always                                 | Ticker timestamp in ISO 8601 UTC format                                                  |
| `timestampWorkflow`      | `string`         | Always                                 | Ticker timestamp in the workflow's configured timezone (`±HH:MM`)                        |
| `timeframe`              | `string`         | When **Include High & Low** is enabled | Selected timeframe key (e.g. `15m`, `1H`, `1D`)                                          |
| `bitgetInterval`         | `string`         | When **Include High & Low** is enabled | Interval sent to Bitget API v3 (e.g. `15m`, `1H`, `1Dutc`)                               |
| `high`                   | `number \| null` | When **Include High & Low** is enabled | Highest price reached in the current open candle (`null` if no candle is currently open) |
| `low`                    | `number \| null` | When **Include High & Low** is enabled | Lowest price reached in the current open candle (`null` if no candle is currently open)  |
| `candleOpenTime`         | `number \| null` | When **Include High & Low** is enabled | Current open candle start timestamp in Unix milliseconds                                 |
| `candleOpenTimeIso`      | `string \| null` | When **Include High & Low** is enabled | Current open candle start timestamp in ISO 8601 UTC format                               |
| `candleOpenTimeWorkflow` | `string \| null` | When **Include High & Low** is enabled | Current open candle start timestamp in the workflow's configured timezone (`±HH:MM`)     |

#### Get Many Current Prices

Retrieves the latest traded market prices for up to **10 assets** in a single batch call to `/api/v3/market/tickers`, and optionally enriches each asset with its current open candle high and low via bounded concurrency (`5` concurrent requests) and automatic exponential backoff retries (`3` attempts on transient `429` / `5xx` / network errors).

- **Rate Limit Protection**: Capped at **10 assets per request** to stay safely within Bitget API's `20 req/s` rate limit (selecting more than 10 assets returns a clear validation error).
- **Per-Asset Availability**: Returns **one n8n output item per requested asset** in selection order. If an individual asset is missing or its candle lookup fails after retries, that item is returned with `available: false` and a descriptive `message` without aborting the remaining assets.

- **Market**: Market category to query (`Crypto` in v1).
- **Product Type**: `Spot` or `Futures`.
- **Quote Currency**: `USDT` or `USDC`.
- **Asset Names or IDs**: Multi-select list (or comma-separated expression) of up to 10 assets.
- **Include High & Low**: When enabled, fetches each asset's current open candle high and low.
- **Current Timeframe** (shown when **Include High & Low** is enabled): `15 Minutes` (`15m`), `30 Minutes` (`30m`), `1 Hour` (`1H`), `4 Hours` (`4H`), `1 Day` (`1Dutc`), `1 Week` (`1Wutc`), or `1 Month` (`1Mutc`).

##### Output Fields (per item)

| Field                    | Type             | Condition                                                    | Description                                                                          |
| ------------------------ | ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `symbol`                 | `string`         | Always                                                       | Requested Bitget v3 symbol                                                           |
| `category`               | `string`         | Always                                                       | Bitget v3 category (`SPOT`, `USDT-FUTURES`, `USDC-FUTURES`)                          |
| `market`                 | `string`         | Always                                                       | Selected market key (e.g. `crypto`)                                                  |
| `available`              | `boolean`        | Always                                                       | `true` if market data was retrieved, `false` if unavailable                          |
| `message`                | `string`         | When `available: false`                                      | Reason the asset could not be retrieved                                              |
| `price`                  | `number`         | When `available: true`                                       | Latest traded price (`lastPrice`)                                                    |
| `timestamp`              | `number`         | When `available: true`                                       | Ticker timestamp in Unix milliseconds                                                |
| `timestampIso`           | `string`         | When `available: true`                                       | Ticker timestamp in ISO 8601 UTC format                                              |
| `timestampWorkflow`      | `string`         | When `available: true`                                       | Ticker timestamp in the workflow's configured timezone (`±HH:MM`)                    |
| `timeframe`              | `string`         | When `available: true` and **Include High & Low** is enabled | Selected timeframe key                                                               |
| `bitgetInterval`         | `string`         | When `available: true` and **Include High & Low** is enabled | Interval sent to Bitget API v3                                                       |
| `high`                   | `number \| null` | When `available: true` and **Include High & Low** is enabled | Highest price reached in the current open candle                                     |
| `low`                    | `number \| null` | When `available: true` and **Include High & Low** is enabled | Lowest price reached in the current open candle                                      |
| `candleOpenTime`         | `number \| null` | When `available: true` and **Include High & Low** is enabled | Current open candle start timestamp in Unix milliseconds                             |
| `candleOpenTimeIso`      | `string \| null` | When `available: true` and **Include High & Low** is enabled | Current open candle start timestamp in ISO 8601 UTC format                           |
| `candleOpenTimeWorkflow` | `string \| null` | When `available: true` and **Include High & Low** is enabled | Current open candle start timestamp in the workflow's configured timezone (`±HH:MM`) |

#### Get Last Closed Candle

Retrieves the most recently **closed** OHLCV candlestick for a selected asset and timeframe, automatically filtering out any still-open in-progress candle based on Bitget server time (`requestTime`).

- **Market**: Market category to query (`Crypto` in v1; structured via a market registry to support future asset classes).
- **Product Type**: `Spot` or `Futures`.
- **Quote Currency**: `USDT` or `USDC`.
- **Asset**: Dynamically loaded from `/api/v3/market/instruments` for the selected market, product type, and quote currency. Stores the exact Bitget v3 symbol (for example, `BTCUSDT` on Spot/USDT-Futures and `BTCPERP` on USDC-Futures).
- **Timeframe**: `15 Minutes` (`15m`), `30 Minutes` (`30m`), `1 Hour` (`1H`), `4 Hours` (`4H`), `1 Day` (`1Dutc`), `1 Week` (`1Wutc`), or `1 Month` (`1Mutc`).

##### Output Fields

| Field               | Type     | Description                                                             |
| ------------------- | -------- | ----------------------------------------------------------------------- |
| `symbol`            | `string` | Bitget v3 symbol (e.g. `BTCUSDT`, `BTCPERP`)                            |
| `category`          | `string` | Bitget v3 category (`SPOT`, `USDT-FUTURES`, `USDC-FUTURES`)             |
| `market`            | `string` | Selected market key (e.g. `crypto`)                                     |
| `timeframe`         | `string` | Selected timeframe key (e.g. `15m`, `1H`, `1D`)                         |
| `bitgetInterval`    | `string` | Interval sent to Bitget API v3 (e.g. `15m`, `1H`, `1Dutc`)              |
| `openTime`          | `number` | Candle open timestamp in Unix milliseconds                              |
| `closeTime`         | `number` | Candle close timestamp in Unix milliseconds (`nextOpenTime - 1`)        |
| `openTimeIso`       | `string` | Candle open timestamp in ISO 8601 UTC format                            |
| `closeTimeIso`      | `string` | Candle close timestamp in ISO 8601 UTC format                           |
| `openTimeWorkflow`  | `string` | Candle open timestamp in the workflow's configured timezone (`±HH:MM`)  |
| `closeTimeWorkflow` | `string` | Candle close timestamp in the workflow's configured timezone (`±HH:MM`) |
| `open`              | `number` | Opening price                                                           |
| `high`              | `number` | Highest price                                                           |
| `low`               | `number` | Lowest price                                                            |
| `close`             | `number` | Closing price                                                           |
| `baseVolume`        | `number` | Trading volume in base currency                                         |
| `quoteVolume`       | `number` | Trading volume in quote currency                                        |

---

## Bitget Public Trigger (Real-Time WebSocket Trigger Node)

Monitors up to **20 price alert rules** in real time over a single Bitget API v3 public WebSocket connection (`wss://ws.bitget.com/v3/ws/public`) with automatic heartbeat (`ping`/`pong`) and exponential backoff reconnection.

### Configuration

- **Market**: Market category to monitor (`Crypto` in v1).
- **Product Type**: `Spot` or `Futures`.
- **Quote Currency**: `USDT` or `USDC`.
- **Price Alerts** (up to 20 rules per trigger):
  - **Enabled**: Toggle a rule on or off without deleting it. Disabled rules are ignored when subscribing.
  - **Asset Name or ID**: Asset to monitor (dynamically loaded for the selected Market, Product Type, and Quote Currency).
  - **Condition**: `Crosses Above (>=)` or `Crosses Below (<=)`.
  - **Target Price**: Positive numeric price threshold (up to 8 decimal places).
  - **Trigger Mode**:
    - **Crossing**: Establishes a baseline from the first live tick, then triggers each time the price crosses the target from the opposite side, respecting **Cooldown (Seconds)**.
    - **Once**: Triggers as soon as the price satisfies the condition, then marks the rule complete until the workflow is saved or reactivated. Automatically unsubscribes symbols with no remaining active rules and closes the stream once all enabled rules complete.
  - **Cooldown (Seconds)** (shown in **Crossing** mode): Minimum number of seconds before the same rule can trigger again (minimum `1` second, default `60`).

### Output Fields

| Field               | Type     | Description                                                     |
| ------------------- | -------- | --------------------------------------------------------------- |
| `ruleId`            | `string` | Rule identifier (e.g. `alert-1`)                                |
| `symbol`            | `string` | Bitget v3 symbol that triggered the alert                       |
| `category`          | `string` | Bitget v3 category (`SPOT`, `USDT-FUTURES`, `USDC-FUTURES`)     |
| `market`            | `string` | Selected market key (e.g. `crypto`)                             |
| `condition`         | `string` | Triggered condition (`above` or `below`)                        |
| `targetPrice`       | `number` | Configured target price threshold                               |
| `price`             | `number` | Live price that triggered the alert                             |
| `triggerMode`       | `string` | Trigger mode (`crossing` or `once`)                             |
| `timestamp`         | `number` | Tick timestamp in Unix milliseconds                             |
| `timestampIso`      | `string` | Tick timestamp in ISO 8601 UTC format                           |
| `timestampWorkflow` | `string` | Tick timestamp in the workflow's configured timezone (`±HH:MM`) |

## Compatibility

- Built for n8n 3.0+ with `@n8n/node-cli` and `n8nNodesApiVersion: 1`.
- Action node supports `usableAsTool: true` for AI agent workflows.
- Zero external runtime dependencies (uses Node's native `WebSocket` and `Intl.DateTimeFormat`).

## Development

```bash
# Install dependencies
npm install

# Run local n8n instance with live reload (requires Docker or Podman)
npm run dev

# Lint with official n8n community node rules
npm run lint

# Auto-fix lint issues
npm run lint:fix

# Build TypeScript and copy node assets into dist/
npm run build

# Run unit tests
npm test
```

## Architecture

- `nodes/BitgetPublic/BitgetPublic.node.ts`: Action node entry point.
- `nodes/BitgetPublic/BitgetPublicTrigger.node.ts`: Real-time WebSocket price alert trigger node.
- `nodes/BitgetPublic/config/markets.ts`: Extensible market registry mapping markets, product types, quote currencies, Bitget categories, and candle interval mappings.
- `nodes/BitgetPublic/transport/bitgetApi.ts`: Thin Bitget v3 REST transport layer using `this.helpers.httpRequest` and `NodeApiError`.
- `nodes/BitgetPublic/transport/bitgetWs.ts`: Bitget v3 public WebSocket ticker stream with heartbeat, dynamic unsubscription, and exponential backoff reconnect.
- `nodes/BitgetPublic/methods/loadOptions.ts`: Dynamic dropdown loaders (`getProductTypes`, `getQuoteCoins`, `getAssets`).
- `nodes/BitgetPublic/utils/async.ts`: Reusable bounded concurrency (`mapWithConcurrency`) and exponential backoff retry (`withRetry`, `isTransientBitgetError`) helpers.
- `nodes/BitgetPublic/utils/candles.ts`: Pure candle boundary, open/closed selection, and parsing utilities.
- `nodes/BitgetPublic/utils/priceAlerts.ts`: Pure price alert rule evaluator (`Crossing`, `Once`, cooldowns, symbol completion tracking).
- `nodes/BitgetPublic/utils/timezone.ts`: Native `Intl.DateTimeFormat` workflow timezone formatter.
- `nodes/BitgetPublic/actions/market/`: Resource, shared market-asset selector fields (`sharedFields.ts`), and per-operation modules (`index.ts`, `getCurrentPrice.operation.ts`, `getManyCurrentPrices.operation.ts`, `getLastClosedCandle.operation.ts`).
- `nodes/BitgetPublic/actions/router.ts`: Centralized execution router with `continueOnFail` and paired item metadata support.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Bitget API v3 documentation](https://www.bitget.com/api-doc/common/intro)

## License

[MIT](https://github.com/junforever/n8n-nodes-bitget-public/blob/main/LICENSE.md)

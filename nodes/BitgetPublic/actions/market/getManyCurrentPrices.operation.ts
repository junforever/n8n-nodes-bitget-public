import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { TIMEFRAME_OPTIONS, type BitgetInterval, type TimeframeKey } from '../../config/markets';
import { fetchCandles, fetchTickers, type BitgetTicker } from '../../transport/bitgetApi';
import { isTransientBitgetError, mapWithConcurrency, withRetry } from '../../utils/async';
import { parseOpenCandleRange, selectCurrentOpenCandle } from '../../utils/candles';
import { formatTimestampInTimezone } from '../../utils/timezone';
import { createMarketAssetsFields, readMarketAssetsParams } from './sharedFields';

const MAX_ASSETS = 10;
const CANDLE_CONCURRENCY = 5;
const MAX_RETRY_ATTEMPTS = 3;
const INITIAL_RETRY_DELAY_MS = 300;

export const description: INodeProperties[] = [
	...createMarketAssetsFields(['getManyCurrentPrices'], MAX_ASSETS),
	{
		displayName: 'Include High & Low',
		name: 'includeHighLow',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: {
				resource: ['market'],
				operation: ['getManyCurrentPrices'],
			},
		},
		description:
			'Whether to include the highest and lowest price reached during the current open candle',
	},
	{
		displayName: 'Current Timeframe',
		name: 'timeframe',
		type: 'options',
		noDataExpression: true,
		options: TIMEFRAME_OPTIONS,
		default: '1H',
		required: true,
		displayOptions: {
			show: {
				resource: ['market'],
				operation: ['getManyCurrentPrices'],
				includeHighLow: [true],
			},
		},
		description:
			'In-progress candlestick timeframe used to retrieve the current high and low prices',
	},
];

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	const { marketConfig, category, symbols } = readMarketAssetsParams.call(
		this,
		itemIndex,
		MAX_ASSETS,
	);
	const includeHighLow = this.getNodeParameter('includeHighLow', itemIndex) as boolean;
	const timezone = this.getTimezone();

	let timeframe: TimeframeKey | undefined;
	let bitgetInterval: BitgetInterval | undefined;

	if (includeHighLow) {
		timeframe = this.getNodeParameter('timeframe', itemIndex) as TimeframeKey;
		bitgetInterval = marketConfig.intervalMap[timeframe];
		if (!bitgetInterval) {
			throw new NodeOperationError(
				this.getNode(),
				`Unsupported timeframe '${timeframe}' for market '${marketConfig.displayName}'`,
				{
					description: 'Select a valid timeframe from the list.',
					itemIndex,
				},
			);
		}
	}

	const tickersResponse = await withRetry(() => fetchTickers.call(this, category), {
		maxAttempts: MAX_RETRY_ATTEMPTS,
		initialDelayMs: INITIAL_RETRY_DELAY_MS,
		shouldRetry: isTransientBitgetError,
	});

	const tickerMap = new Map<string, BitgetTicker>();
	for (const ticker of tickersResponse.data) {
		tickerMap.set(ticker.symbol, ticker);
	}

	if (!includeHighLow) {
		const results: IDataObject[] = symbols.map((symbol) => {
			const ticker = tickerMap.get(symbol);
			const price = ticker ? Number(ticker.lastPrice) : Number.NaN;

			if (!ticker || !Number.isFinite(price)) {
				return {
					symbol,
					category,
					market: marketConfig.key,
					available: false,
					message: `Asset '${symbol}' is not available in ${category}`,
				};
			}

			const parsedTs = Number(ticker.ts);
			const timestamp =
				Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : tickersResponse.requestTime;

			return {
				symbol,
				category,
				market: marketConfig.key,
				available: true,
				price,
				timestamp,
				timestampIso: new Date(timestamp).toISOString(),
				timestampWorkflow: formatTimestampInTimezone(timestamp, timezone),
			};
		});

		return this.helpers.returnJsonArray(results);
	}

	const resolvedInterval = bitgetInterval as BitgetInterval;
	const resolvedTimeframe = timeframe as TimeframeKey;

	const results = await mapWithConcurrency<string, IDataObject>(
		symbols,
		CANDLE_CONCURRENCY,
		async (symbol) => {
			const ticker = tickerMap.get(symbol);
			const price = ticker ? Number(ticker.lastPrice) : Number.NaN;

			if (!ticker || !Number.isFinite(price)) {
				return {
					symbol,
					category,
					market: marketConfig.key,
					available: false,
					message: `Asset '${symbol}' is not available in ${category}`,
				};
			}

			const parsedTs = Number(ticker.ts);
			const timestamp =
				Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : tickersResponse.requestTime;

			try {
				const candlesResponse = await withRetry(
					() =>
						fetchCandles.call(this, {
							category,
							symbol,
							interval: resolvedInterval,
							limit: 2,
						}),
					{
						maxAttempts: MAX_RETRY_ATTEMPTS,
						initialDelayMs: INITIAL_RETRY_DELAY_MS,
						shouldRetry: isTransientBitgetError,
					},
				);

				const openCandle = selectCurrentOpenCandle(
					candlesResponse.data,
					resolvedInterval,
					candlesResponse.requestTime,
				);

				const rangeFields: IDataObject = openCandle
					? (parseOpenCandleRange(openCandle, timezone) as unknown as IDataObject)
					: {
							high: null,
							low: null,
							candleOpenTime: null,
							candleOpenTimeIso: null,
							candleOpenTimeWorkflow: null,
						};

				return {
					symbol,
					category,
					market: marketConfig.key,
					available: true,
					price,
					timestamp,
					timestampIso: new Date(timestamp).toISOString(),
					timestampWorkflow: formatTimestampInTimezone(timestamp, timezone),
					timeframe: resolvedTimeframe,
					bitgetInterval: resolvedInterval,
					...rangeFields,
				};
			} catch (error) {
				const errMsg = error instanceof Error ? error.message : String(error);
				return {
					symbol,
					category,
					market: marketConfig.key,
					available: false,
					message: `Asset '${symbol}' is not available: ${errMsg}`,
				};
			}
		},
	);

	return this.helpers.returnJsonArray(results);
}

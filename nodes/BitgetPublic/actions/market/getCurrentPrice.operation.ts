import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { TIMEFRAME_OPTIONS, type BitgetInterval, type TimeframeKey } from '../../config/markets';
import { fetchCandles, fetchTicker } from '../../transport/bitgetApi';
import { parseOpenCandleRange, selectCurrentOpenCandle } from '../../utils/candles';
import { formatTimestampInTimezone } from '../../utils/timezone';
import { createMarketAssetFields, readMarketAssetParams } from './sharedFields';

export const description: INodeProperties[] = [
	...createMarketAssetFields(['getCurrentPrice']),
	{
		displayName: 'Include High & Low',
		name: 'includeHighLow',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: {
				resource: ['market'],
				operation: ['getCurrentPrice'],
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
				operation: ['getCurrentPrice'],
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
	const { marketConfig, category, symbol } = readMarketAssetParams.call(this, itemIndex);
	const includeHighLow = this.getNodeParameter('includeHighLow', itemIndex) as boolean;
	const timezone = this.getTimezone();

	if (!includeHighLow) {
		const tickerResponse = await fetchTicker.call(this, { category, symbol });
		const price = Number(tickerResponse.data.lastPrice);
		if (!Number.isFinite(price)) {
			throw new NodeOperationError(
				this.getNode(),
				`Bitget returned a non-numeric price for '${symbol}'`,
				{
					description: 'Verify that the selected asset is actively traded on Bitget.',
					itemIndex,
				},
			);
		}

		const parsedTs = Number(tickerResponse.data.ts);
		const timestamp =
			Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : tickerResponse.requestTime;

		const result: IDataObject = {
			symbol,
			category,
			market: marketConfig.key,
			price,
			timestamp,
			timestampIso: new Date(timestamp).toISOString(),
			timestampWorkflow: formatTimestampInTimezone(timestamp, timezone),
		};

		return this.helpers.returnJsonArray(result);
	}

	const timeframe = this.getNodeParameter('timeframe', itemIndex) as TimeframeKey;
	const bitgetInterval: BitgetInterval | undefined = marketConfig.intervalMap[timeframe];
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

	const [tickerResponse, candlesResponse] = await Promise.all([
		fetchTicker.call(this, { category, symbol }),
		fetchCandles.call(this, {
			category,
			symbol,
			interval: bitgetInterval,
			limit: 2,
		}),
	]);

	const price = Number(tickerResponse.data.lastPrice);
	if (!Number.isFinite(price)) {
		throw new NodeOperationError(
			this.getNode(),
			`Bitget returned a non-numeric price for '${symbol}'`,
			{
				description: 'Verify that the selected asset is actively traded on Bitget.',
				itemIndex,
			},
		);
	}

	const parsedTs = Number(tickerResponse.data.ts);
	const timestamp =
		Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : tickerResponse.requestTime;

	try {
		const openCandle = selectCurrentOpenCandle(
			candlesResponse.data,
			bitgetInterval,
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

		const result: IDataObject = {
			symbol,
			category,
			market: marketConfig.key,
			price,
			timestamp,
			timestampIso: new Date(timestamp).toISOString(),
			timestampWorkflow: formatTimestampInTimezone(timestamp, timezone),
			timeframe,
			bitgetInterval,
			...rangeFields,
		};

		return this.helpers.returnJsonArray(result);
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{
				description:
					'Verify that the selected asset is actively traded and has candlestick data for this timeframe.',
				itemIndex,
			},
		);
	}
}

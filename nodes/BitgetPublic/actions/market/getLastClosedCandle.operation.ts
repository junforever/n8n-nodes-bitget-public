import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { TIMEFRAME_OPTIONS, type TimeframeKey } from '../../config/markets';
import { fetchCandles } from '../../transport/bitgetApi';
import { parseCandle, selectLastClosedCandle } from '../../utils/candles';
import { createMarketAssetFields, readMarketAssetParams } from './sharedFields';

export const description: INodeProperties[] = [
	...createMarketAssetFields(['getLastClosedCandle']),
	{
		displayName: 'Timeframe',
		name: 'timeframe',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['market'],
				operation: ['getLastClosedCandle'],
			},
		},
		options: TIMEFRAME_OPTIONS,
		default: '1H',
		required: true,
		description: 'Candlestick interval to query',
	},
];

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	const { marketConfig, category, symbol } = readMarketAssetParams.call(this, itemIndex);
	const timeframe = this.getNodeParameter('timeframe', itemIndex) as TimeframeKey;
	const bitgetInterval = marketConfig.intervalMap[timeframe];

	if (!bitgetInterval) {
		throw new NodeOperationError(
			this.getNode(),
			`Unsupported timeframe '${timeframe}' for market '${marketConfig.displayName}'`,
			{
				description: 'Select one of the supported candlestick timeframes.',
				itemIndex,
			},
		);
	}

	const response = await fetchCandles.call(this, {
		category,
		symbol,
		interval: bitgetInterval,
		limit: 3,
	});

	try {
		const closedCandle = selectLastClosedCandle(
			response.data,
			bitgetInterval,
			response.requestTime,
		);
		const parsed = parseCandle(closedCandle, {
			symbol,
			category,
			market: marketConfig.key,
			timeframe,
			bitgetInterval,
			timezone: this.getTimezone(),
		});

		return this.helpers.returnJsonArray(parsed as unknown as IDataObject);
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{
				description:
					'Verify that the selected asset is actively traded and has closed candlestick data for this timeframe.',
				itemIndex,
			},
		);
	}
}

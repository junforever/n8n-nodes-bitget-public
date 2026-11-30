import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';

import * as getCurrentPrice from './getCurrentPrice.operation';
import * as getLastClosedCandle from './getLastClosedCandle.operation';
import * as getManyCurrentPrices from './getManyCurrentPrices.operation';

export type MarketOperationHandler = (
	this: IExecuteFunctions,
	itemIndex: number,
) => Promise<INodeExecutionData[]>;

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['market'],
			},
		},
		options: [
			{
				name: 'Get Current Price',
				value: 'getCurrentPrice',
				action: 'Get current price',
				description:
					'Retrieve the current market price of an asset and optionally the current timeframe high and low',
			},
			{
				name: 'Get Last Closed Candle',
				value: 'getLastClosedCandle',
				action: 'Get last closed candle',
				description: 'Retrieve OHLCV data for the latest closed candle of an asset',
			},
			{
				name: 'Get Many Current Prices',
				value: 'getManyCurrentPrices',
				action: 'Get many current prices',
				description:
					'Retrieve current market prices for up to 10 assets, optionally including current timeframe high and low',
			},
		],
		default: 'getLastClosedCandle',
	},
	...getCurrentPrice.description,
	...getLastClosedCandle.description,
	...getManyCurrentPrices.description,
];

export const operations: Record<string, MarketOperationHandler> = {
	getCurrentPrice: getCurrentPrice.execute,
	getLastClosedCandle: getLastClosedCandle.execute,
	getManyCurrentPrices: getManyCurrentPrices.execute,
};

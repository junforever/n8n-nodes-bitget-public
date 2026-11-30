import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';

import * as getLastClosedCandle from './getLastClosedCandle.operation';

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
				name: 'Get Last Closed Candle',
				value: 'getLastClosedCandle',
				action: 'Get last closed candle',
				description: 'Retrieve OHLCV data for the latest closed candle of an asset',
			},
		],
		default: 'getLastClosedCandle',
	},
	...getLastClosedCandle.description,
];

export const operations: Record<string, MarketOperationHandler> = {
	getLastClosedCandle: getLastClosedCandle.execute,
};

import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	getMarketConfig,
	MARKET_OPTIONS,
	resolveBitgetCategory,
	TIMEFRAME_OPTIONS,
	type BitgetCategory,
	type BitgetInterval,
	type MarketConfig,
	type MarketKey,
	type ProductType,
	type QuoteCoin,
	type TimeframeKey,
} from '../../config/markets';
import { fetchCandles } from '../../transport/bitgetApi';
import { parseCandle, selectLastClosedCandle } from '../../utils/candles';

const displayOptions = {
	show: {
		resource: ['market'],
		operation: ['getLastClosedCandle'],
	},
};

export const description: INodeProperties[] = [
	{
		displayName: 'Market',
		name: 'market',
		type: 'options',
		noDataExpression: true,
		displayOptions,
		options: MARKET_OPTIONS,
		default: 'crypto',
		description: 'Market to query',
	},
	{
		displayName: 'Product Type Name or ID',
		name: 'productType',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getProductTypes',
			loadOptionsDependsOn: ['market'],
		},
		displayOptions,
		default: '',
		required: true,
		description:
			'Spot or Futures market to query. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Quote Currency Name or ID',
		name: 'quoteCoin',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getQuoteCoins',
			loadOptionsDependsOn: ['market', 'productType'],
		},
		displayOptions,
		default: '',
		required: true,
		description:
			'Quote currency for the trading pair. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Asset Name or ID',
		name: 'symbol',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getAssets',
			loadOptionsDependsOn: ['market', 'productType', 'quoteCoin'],
		},
		displayOptions,
		default: '',
		required: true,
		description:
			'Base asset to query. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Timeframe',
		name: 'timeframe',
		type: 'options',
		noDataExpression: true,
		displayOptions,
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
	const market = this.getNodeParameter('market', itemIndex) as MarketKey;
	const productType = this.getNodeParameter('productType', itemIndex) as ProductType;
	const quoteCoin = this.getNodeParameter('quoteCoin', itemIndex) as QuoteCoin;
	const symbol = (this.getNodeParameter('symbol', itemIndex) as string).trim();
	const timeframe = this.getNodeParameter('timeframe', itemIndex) as TimeframeKey;

	if (!symbol) {
		throw new NodeOperationError(this.getNode(), "The 'Asset' parameter must not be empty", {
			description: 'Select an asset from the list or provide a valid Bitget symbol.',
			itemIndex,
		});
	}

	let marketConfig: MarketConfig;
	let category: BitgetCategory;
	let bitgetInterval: BitgetInterval;

	try {
		marketConfig = getMarketConfig(market);
		category = resolveBitgetCategory(marketConfig.key, productType, quoteCoin);
		bitgetInterval = marketConfig.intervalMap[timeframe];
		if (!bitgetInterval) {
			throw new Error(
				`Unsupported timeframe '${timeframe}' for market '${marketConfig.displayName}'`,
			);
		}
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{
				description: 'Check the selected market, product type, quote currency, and timeframe.',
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

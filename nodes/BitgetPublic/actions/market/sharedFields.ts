import type { IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	getMarketConfig,
	MARKET_OPTIONS,
	resolveBitgetCategory,
	type BitgetCategory,
	type MarketConfig,
	type MarketKey,
	type ProductType,
	type QuoteCoin,
} from '../../config/markets';

export interface ResolvedMarketScopeParams {
	marketConfig: MarketConfig;
	category: BitgetCategory;
	productType: ProductType;
	quoteCoin: QuoteCoin;
}

export interface ResolvedMarketAssetParams extends ResolvedMarketScopeParams {
	symbol: string;
}

export interface ResolvedMarketAssetsParams extends ResolvedMarketScopeParams {
	symbols: string[];
}

export function createMarketScopeFields(operations: string[]): INodeProperties[] {
	const displayOptions = {
		show: {
			resource: ['market'],
			operation: operations,
		},
	};

	return [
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
	];
}

export function createMarketAssetFields(operations: string[]): INodeProperties[] {
	return [
		...createMarketScopeFields(operations),
		{
			displayName: 'Asset Name or ID',
			name: 'symbol',
			type: 'options',
			typeOptions: {
				loadOptionsMethod: 'getAssets',
				loadOptionsDependsOn: ['market', 'productType', 'quoteCoin'],
			},
			displayOptions: {
				show: {
					resource: ['market'],
					operation: operations,
				},
			},
			default: '',
			required: true,
			description:
				'Base asset to query. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		},
	];
}

export function createMarketAssetsFields(
	operations: string[],
	maxAssets = 10,
): INodeProperties[] {
	return [
		...createMarketScopeFields(operations),
		{
			displayName: 'Asset Names or IDs',
			name: 'symbols',
			type: 'multiOptions',
			typeOptions: {
				loadOptionsMethod: 'getAssets',
				loadOptionsDependsOn: ['market', 'productType', 'quoteCoin'],
			},
			displayOptions: {
				show: {
					resource: ['market'],
					operation: operations,
				},
			},
			default: [],
			required: true,
			description: `Select up to ${maxAssets} assets to stay within Bitget API's 20 req/s rate limit. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.`,
		},
	];
}

function readMarketScopeParams(
	this: IExecuteFunctions,
	itemIndex: number,
): ResolvedMarketScopeParams {
	const market = this.getNodeParameter('market', itemIndex) as MarketKey;
	const productType = this.getNodeParameter('productType', itemIndex) as ProductType;
	const quoteCoin = this.getNodeParameter('quoteCoin', itemIndex) as QuoteCoin;

	try {
		const marketConfig = getMarketConfig(market);
		const category = resolveBitgetCategory(marketConfig.key, productType, quoteCoin);

		return {
			marketConfig,
			category,
			productType,
			quoteCoin,
		};
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{
				description: 'Check the selected market, product type, quote currency, and asset.',
				itemIndex,
			},
		);
	}
}

export function readMarketAssetParams(
	this: IExecuteFunctions,
	itemIndex: number,
): ResolvedMarketAssetParams {
	const symbol = (this.getNodeParameter('symbol', itemIndex) as string).trim();

	if (!symbol) {
		throw new NodeOperationError(this.getNode(), "The 'Asset' parameter must not be empty", {
			description: 'Select an asset from the list or provide a valid Bitget symbol.',
			itemIndex,
		});
	}

	const scope = readMarketScopeParams.call(this, itemIndex);
	return {
		...scope,
		symbol,
	};
}

export function readMarketAssetsParams(
	this: IExecuteFunctions,
	itemIndex: number,
	maxAssets = 10,
): ResolvedMarketAssetsParams {
	const rawSymbols = this.getNodeParameter('symbols', itemIndex) as string[] | string;
	const parsed = Array.isArray(rawSymbols)
		? rawSymbols.map((entry) => String(entry).trim())
		: typeof rawSymbols === 'string'
			? rawSymbols.split(',').map((entry) => entry.trim())
			: [];

	const symbols = Array.from(new Set(parsed.filter((entry) => entry.length > 0)));

	if (symbols.length === 0) {
		throw new NodeOperationError(
			this.getNode(),
			"The 'Asset Names or IDs' parameter must contain at least one asset",
			{
				description: 'Select at least one asset from the list or provide valid Bitget symbols.',
				itemIndex,
			},
		);
	}

	if (symbols.length > maxAssets) {
		throw new NodeOperationError(
			this.getNode(),
			`You selected ${symbols.length} assets, but the maximum allowed is ${maxAssets} assets per request`,
			{
				description: `Select up to ${maxAssets} assets to stay within Bitget API's 20 req/s rate limit.`,
				itemIndex,
			},
		);
	}

	const scope = readMarketScopeParams.call(this, itemIndex);
	return {
		...scope,
		symbols,
	};
}

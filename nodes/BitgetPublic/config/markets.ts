import type { INodePropertyOptions } from 'n8n-workflow';

/**
 * Supported market keys.
 * New markets (e.g. 'stock', 'etf', 'metal', 'energy', 'fx', 'index') can be
 * added here and registered in MARKET_REGISTRY without modifying core logic.
 */
export type MarketKey = 'crypto';

export type ProductType = 'spot' | 'futures';

export type QuoteCoin = 'USDT' | 'USDC';

export type BitgetCategory = 'SPOT' | 'USDT-FUTURES' | 'USDC-FUTURES';

export type TimeframeKey = '15m' | '30m' | '1H' | '4H' | '1D' | '1W' | '1M';

export type BitgetInterval =
	| '15m'
	| '30m'
	| '1H'
	| '4H'
	| '1D'
	| '1W'
	| '1M'
	| '1Dutc'
	| '1Wutc'
	| '1Mutc';

export interface MarketConfig {
	key: MarketKey;
	displayName: string;
	instrumentType: string;
	supportedProductTypes: ProductType[];
	supportedQuoteCoins: Record<ProductType, QuoteCoin[]>;
	candleCloseMode: 'utc' | 'utc+8';
	intervalMap: Record<TimeframeKey, BitgetInterval>;
}

export const PRODUCT_TYPE_DISPLAY_NAMES: Record<ProductType, string> = {
	spot: 'Spot',
	futures: 'Futures',
};

export const MARKET_REGISTRY: Record<MarketKey, MarketConfig> = {
	crypto: {
		key: 'crypto',
		displayName: 'Crypto',
		instrumentType: 'crypto',
		supportedProductTypes: ['spot', 'futures'],
		supportedQuoteCoins: {
			spot: ['USDT', 'USDC'],
			futures: ['USDT', 'USDC'],
		},
		candleCloseMode: 'utc',
		intervalMap: {
			'15m': '15m',
			'30m': '30m',
			'1H': '1H',
			'4H': '4H',
			'1D': '1Dutc',
			'1W': '1Wutc',
			'1M': '1Mutc',
		},
	},
};

export function getMarketConfig(market: string): MarketConfig {
	const config = MARKET_REGISTRY[market as MarketKey];
	if (!config) {
		const supported = Object.keys(MARKET_REGISTRY).join(', ');
		throw new Error(`Unsupported market '${market}'. Supported markets: ${supported}`);
	}
	return config;
}

export function resolveBitgetCategory(
	market: MarketKey,
	productType: ProductType,
	quoteCoin: QuoteCoin,
): BitgetCategory {
	const config = getMarketConfig(market);

	if (!config.supportedProductTypes.includes(productType)) {
		throw new Error(
			`Product type '${productType}' is not supported for market '${config.displayName}'`,
		);
	}

	const allowedQuoteCoins = config.supportedQuoteCoins[productType] ?? [];
	if (!allowedQuoteCoins.includes(quoteCoin)) {
		throw new Error(
			`Quote currency '${quoteCoin}' is not supported for ${config.displayName} ${productType}`,
		);
	}

	if (productType === 'spot') {
		return 'SPOT';
	}

	if (productType === 'futures' && quoteCoin === 'USDT') {
		return 'USDT-FUTURES';
	}

	if (productType === 'futures' && quoteCoin === 'USDC') {
		return 'USDC-FUTURES';
	}

	throw new Error(
		`Unable to resolve Bitget category for market '${market}', product type '${productType}', quote currency '${quoteCoin}'`,
	);
}

export const MARKET_OPTIONS: INodePropertyOptions[] = Object.values(MARKET_REGISTRY).map(
	(market) => ({
		name: market.displayName,
		value: market.key,
	}),
);

export const TIMEFRAME_OPTIONS: INodePropertyOptions[] = [
	{ name: '15 Minutes', value: '15m' },
	{ name: '30 Minutes', value: '30m' },
	{ name: '1 Hour', value: '1H' },
	{ name: '4 Hours', value: '4H' },
	{ name: '1 Day', value: '1D' },
	{ name: '1 Week', value: '1W' },
	{ name: '1 Month', value: '1M' },
];

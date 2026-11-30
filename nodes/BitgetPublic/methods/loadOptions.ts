import type { ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';

import {
	getMarketConfig,
	PRODUCT_TYPE_DISPLAY_NAMES,
	resolveBitgetCategory,
	type ProductType,
	type QuoteCoin,
} from '../config/markets';
import { fetchInstruments } from '../transport/bitgetApi';

export const loadOptions = {
	async getProductTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const marketConfig = getMarketConfig(market);

		return marketConfig.supportedProductTypes.map((productType) => ({
			name: PRODUCT_TYPE_DISPLAY_NAMES[productType] ?? productType,
			value: productType,
		}));
	},

	async getQuoteCoins(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const productType = this.getCurrentNodeParameter('productType') as ProductType | undefined;

		if (!productType) {
			return [];
		}

		const marketConfig = getMarketConfig(market);
		const quoteCoins = marketConfig.supportedQuoteCoins[productType] ?? [];

		return quoteCoins.map((quoteCoin) => ({
			name: quoteCoin,
			value: quoteCoin,
		}));
	},

	async getAssets(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const productType = this.getCurrentNodeParameter('productType') as ProductType | undefined;
		const quoteCoin = this.getCurrentNodeParameter('quoteCoin') as QuoteCoin | undefined;

		if (!productType || !quoteCoin) {
			return [];
		}

		const marketConfig = getMarketConfig(market);
		const category = resolveBitgetCategory(marketConfig.key, productType, quoteCoin);
		const instruments = await fetchInstruments.call(this, category);

		const options: INodePropertyOptions[] = instruments
			.filter((inst) => {
				const instrumentType = (inst.instrumentType ?? inst.symbolType ?? '').toLowerCase();
				return (
					inst.status === 'online' &&
					inst.quoteCoin === quoteCoin &&
					instrumentType === marketConfig.instrumentType.toLowerCase()
				);
			})
			.map((inst) => ({
				name: inst.fullName ? `${inst.baseCoin} (${inst.fullName})` : inst.baseCoin,
				value: inst.symbol,
			}));

		options.sort((a, b) => a.name.localeCompare(b.name));
		return options;
	},
};

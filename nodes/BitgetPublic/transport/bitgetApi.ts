import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

import type { BitgetCategory, BitgetInterval } from '../config/markets';

export const BITGET_V3_BASE_URL = 'https://api.bitget.com';

export interface BitgetApiResponse<T> {
	code: string;
	msg: string;
	requestTime: number;
	data: T;
}

export interface BitgetInstrument {
	symbol: string;
	category: string;
	baseCoin: string;
	quoteCoin: string;
	instrumentType?: string;
	symbolType?: string;
	fullName?: string;
	status: string;
}

export type RawBitgetCandle = [string, string, string, string, string, string, string];

export interface BitgetTicker {
	symbol: string;
	category: string;
	ts: string;
	lastPrice: string;
	openPrice24h?: string;
	highPrice24h?: string;
	lowPrice24h?: string;
	ask1Price?: string;
	bid1Price?: string;
	bid1Size?: string;
	ask1Size?: string;
	price24hPcnt?: string;
	volume24h?: string;
	turnover24h?: string;
	indexPrice?: string;
	markPrice?: string;
	fundingRate?: string;
	openInterest?: string;
}

export async function bitgetPublicRequest<T>(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	endpoint: string,
	qs?: IDataObject,
): Promise<BitgetApiResponse<T>> {
	const options: IHttpRequestOptions = {
		method: 'GET',
		url: `${BITGET_V3_BASE_URL}${endpoint}`,
		qs,
		json: true,
	};

	let rawResponse: BitgetApiResponse<T>;
	try {
		rawResponse = (await this.helpers.httpRequest(options)) as BitgetApiResponse<T>;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: `Bitget API request to '${endpoint}' could not be completed`,
			description: 'Verify network connectivity and request parameters, then try again.',
		});
	}

	if (!rawResponse || rawResponse.code !== '00000') {
		const code = rawResponse?.code ?? 'unknown';
		const msg = rawResponse?.msg ?? 'Unexpected response from Bitget API';
		throw new NodeApiError(this.getNode(), (rawResponse ?? {}) as unknown as JsonObject, {
			message: `Bitget API returned status code ${code}: ${msg}`,
			description: 'Check the selected market, product type, quote currency, asset, and timeframe.',
		});
	}

	const parsedRequestTime = Number(rawResponse.requestTime);
	return {
		...rawResponse,
		requestTime: Number.isFinite(parsedRequestTime) ? parsedRequestTime : Date.now(),
	};
}

export async function fetchInstruments(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	category: BitgetCategory,
): Promise<BitgetInstrument[]> {
	const response = await bitgetPublicRequest.call(this, '/api/v3/market/instruments', {
		category,
	});
	const data = response.data as BitgetInstrument[] | undefined;
	return Array.isArray(data) ? data : [];
}

export async function fetchCandles(
	this: IExecuteFunctions,
	params: {
		category: BitgetCategory;
		symbol: string;
		interval: BitgetInterval;
		limit?: number;
	},
): Promise<BitgetApiResponse<RawBitgetCandle[]>> {
	const qs: IDataObject = {
		category: params.category,
		symbol: params.symbol,
		interval: params.interval,
	};

	if (params.limit !== undefined) {
		qs.limit = params.limit;
	}

	return bitgetPublicRequest.call(this, '/api/v3/market/candles', qs) as Promise<
		BitgetApiResponse<RawBitgetCandle[]>
	>;
}

export async function fetchTicker(
	this: IExecuteFunctions,
	params: {
		category: BitgetCategory;
		symbol: string;
	},
): Promise<BitgetApiResponse<BitgetTicker>> {
	const response = (await bitgetPublicRequest.call(this, '/api/v3/market/tickers', {
		category: params.category,
		symbol: params.symbol,
	})) as BitgetApiResponse<BitgetTicker[]>;

	const ticker = Array.isArray(response.data) ? response.data[0] : undefined;
	if (!ticker) {
		throw new NodeApiError(this.getNode(), response as unknown as JsonObject, {
			message: `No ticker data returned for symbol '${params.symbol}' in '${params.category}'`,
			description: 'Verify that the selected asset is online and actively traded on Bitget.',
		});
	}

	return {
		...response,
		data: ticker,
	};
}

export async function fetchTickers(
	this: IExecuteFunctions,
	category: BitgetCategory,
): Promise<BitgetApiResponse<BitgetTicker[]>> {
	const response = (await bitgetPublicRequest.call(this, '/api/v3/market/tickers', {
		category,
	})) as BitgetApiResponse<BitgetTicker[]>;

	return {
		...response,
		data: Array.isArray(response.data) ? response.data : [],
	};
}

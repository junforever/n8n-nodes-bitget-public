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

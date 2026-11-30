import type {
	BitgetCategory,
	BitgetInterval,
	MarketKey,
	TimeframeKey,
} from '../config/markets';
import type { RawBitgetCandle } from '../transport/bitgetApi';
import { formatTimestampInTimezone } from './timezone';

export interface ClosedCandleResult {
	symbol: string;
	category: BitgetCategory;
	market: MarketKey;
	timeframe: TimeframeKey;
	bitgetInterval: BitgetInterval;
	openTime: number;
	closeTime: number;
	openTimeIso: string;
	closeTimeIso: string;
	openTimeWorkflow: string;
	closeTimeWorkflow: string;
	open: number;
	high: number;
	low: number;
	close: number;
	baseVolume: number;
	quoteVolume: number;
}

export interface CandleMetadata {
	symbol: string;
	category: BitgetCategory;
	market: MarketKey;
	timeframe: TimeframeKey;
	bitgetInterval: BitgetInterval;
	timezone?: string;
}

export interface OpenCandleRange {
	high: number;
	low: number;
	candleOpenTime: number;
	candleOpenTimeIso: string;
	candleOpenTimeWorkflow: string;
}

const UTC_PLUS_8_OFFSET_MS = 8 * 3_600_000;

const FIXED_INTERVAL_DURATION_MS: Partial<Record<BitgetInterval, number>> = {
	'15m': 900_000,
	'30m': 1_800_000,
	'1H': 3_600_000,
	'4H': 14_400_000,
	'1D': 86_400_000,
	'1Dutc': 86_400_000,
	'1W': 604_800_000,
	'1Wutc': 604_800_000,
};

export function parseFiniteNumber(rawValue: string, fieldName: string): number {
	if (typeof rawValue !== 'string' || rawValue.trim() === '') {
		throw new Error(`Invalid numeric value for '${fieldName}': '${String(rawValue)}'`);
	}
	const parsed = Number(rawValue);
	if (!Number.isFinite(parsed)) {
		throw new Error(`Invalid numeric value for '${fieldName}': '${rawValue}'`);
	}
	return parsed;
}

export function getCandleNextOpenTimeMs(openTimeMs: number, interval: BitgetInterval): number {
	if (!Number.isFinite(openTimeMs)) {
		throw new Error(`Invalid candle open timestamp: ${String(openTimeMs)}`);
	}

	const fixedDuration = FIXED_INTERVAL_DURATION_MS[interval];
	if (fixedDuration !== undefined) {
		return openTimeMs + fixedDuration;
	}

	if (interval === '1Mutc') {
		const date = new Date(openTimeMs);
		return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0, 0);
	}

	if (interval === '1M') {
		const shifted = new Date(openTimeMs + UTC_PLUS_8_OFFSET_MS);
		return (
			Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 1, 0, 0, 0, 0) -
			UTC_PLUS_8_OFFSET_MS
		);
	}

	throw new Error(`Unsupported Bitget interval '${String(interval)}'`);
}

export function selectLastClosedCandle(
	candles: RawBitgetCandle[],
	interval: BitgetInterval,
	serverTimeMs: number,
): RawBitgetCandle {
	if (!Number.isFinite(serverTimeMs)) {
		throw new Error(`Invalid server timestamp: ${String(serverTimeMs)}`);
	}

	if (!Array.isArray(candles) || candles.length === 0) {
		throw new Error('No candlestick data returned by Bitget API');
	}

	const sorted = candles
		.map((candle) => ({
			candle,
			openTime: parseFiniteNumber(candle[0], 'openTime'),
		}))
		.sort((a, b) => a.openTime - b.openTime);

	const closed = sorted.filter(
		({ openTime }) => getCandleNextOpenTimeMs(openTime, interval) <= serverTimeMs,
	);

	if (closed.length === 0) {
		throw new Error(
			`No closed candle available for interval '${interval}' at server time ${new Date(serverTimeMs).toISOString()}`,
		);
	}

	return closed[closed.length - 1].candle;
}

export function selectCurrentOpenCandle(
	candles: RawBitgetCandle[],
	interval: BitgetInterval,
	serverTimeMs: number,
): RawBitgetCandle | null {
	if (!Number.isFinite(serverTimeMs)) {
		throw new Error(`Invalid server timestamp: ${String(serverTimeMs)}`);
	}

	if (!Array.isArray(candles) || candles.length === 0) {
		return null;
	}

	const sorted = candles
		.map((candle) => ({
			candle,
			openTime: parseFiniteNumber(candle[0], 'openTime'),
		}))
		.sort((a, b) => a.openTime - b.openTime);

	const openCandles = sorted.filter(
		({ openTime }) =>
			openTime <= serverTimeMs && serverTimeMs < getCandleNextOpenTimeMs(openTime, interval),
	);

	if (openCandles.length === 0) {
		return null;
	}

	return openCandles[openCandles.length - 1].candle;
}

export function parseCandle(raw: RawBitgetCandle, meta: CandleMetadata): ClosedCandleResult {
	const openTime = parseFiniteNumber(raw[0], 'openTime');
	const closeTime = getCandleNextOpenTimeMs(openTime, meta.bitgetInterval) - 1;

	return {
		symbol: meta.symbol,
		category: meta.category,
		market: meta.market,
		timeframe: meta.timeframe,
		bitgetInterval: meta.bitgetInterval,
		openTime,
		closeTime,
		openTimeIso: new Date(openTime).toISOString(),
		closeTimeIso: new Date(closeTime).toISOString(),
		openTimeWorkflow: formatTimestampInTimezone(openTime, meta.timezone),
		closeTimeWorkflow: formatTimestampInTimezone(closeTime, meta.timezone),
		open: parseFiniteNumber(raw[1], 'open'),
		high: parseFiniteNumber(raw[2], 'high'),
		low: parseFiniteNumber(raw[3], 'low'),
		close: parseFiniteNumber(raw[4], 'close'),
		baseVolume: parseFiniteNumber(raw[5], 'baseVolume'),
		quoteVolume: parseFiniteNumber(raw[6], 'quoteVolume'),
	};
}

export function parseOpenCandleRange(raw: RawBitgetCandle, timezone?: string): OpenCandleRange {
	const candleOpenTime = parseFiniteNumber(raw[0], 'openTime');

	return {
		high: parseFiniteNumber(raw[2], 'high'),
		low: parseFiniteNumber(raw[3], 'low'),
		candleOpenTime,
		candleOpenTimeIso: new Date(candleOpenTime).toISOString(),
		candleOpenTimeWorkflow: formatTimestampInTimezone(candleOpenTime, timezone),
	};
}

// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { registerHooks } from 'node:module';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import type { RawBitgetCandle } from '../nodes/BitgetPublic/transport/bitgetApi.ts';
import type * as CandlesModule from '../nodes/BitgetPublic/utils/candles.ts';

// Allow Node's native TS runner to resolve extensionless relative TS imports inside nodes/.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (
			(specifier.startsWith('./') || specifier.startsWith('../')) &&
			!/\.[a-z]+$/i.test(specifier)
		) {
			return nextResolve(`${specifier}.ts`, context);
		}
		return nextResolve(specifier, context);
	},
});

const {
	getCandleNextOpenTimeMs,
	parseCandle,
	parseOpenCandleRange,
	selectCurrentOpenCandle,
	selectLastClosedCandle,
} = (await import('../nodes/BitgetPublic/utils/candles.ts')) as typeof CandlesModule;

function makeCandle(
	openIso: string,
	ohlcv: [string, string, string, string, string, string] = [
		'100',
		'110',
		'95',
		'105',
		'12.5',
		'1312.5',
	],
): RawBitgetCandle {
	return [String(Date.parse(openIso)), ...ohlcv];
}

describe('getCandleNextOpenTimeMs', () => {
	it('computes fixed intervals accurately (15m, 30m, 1H, 4H, 1D/1Dutc, 1W/1Wutc)', () => {
		const base = Date.parse('2025-11-30T12:00:00.000Z');
		assert.equal(getCandleNextOpenTimeMs(base, '15m'), Date.parse('2025-11-30T12:15:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '30m'), Date.parse('2025-11-30T12:30:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '1H'), Date.parse('2025-11-30T13:00:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '4H'), Date.parse('2025-11-30T16:00:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '1D'), Date.parse('2025-12-01T12:00:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '1Dutc'), Date.parse('2025-12-01T12:00:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '1W'), Date.parse('2025-12-07T12:00:00.000Z'));
		assert.equal(getCandleNextOpenTimeMs(base, '1Wutc'), Date.parse('2025-12-07T12:00:00.000Z'));
	});

	it('handles 1Mutc calendar month boundaries including leap years and year rollover', () => {
		// 31-day month: Jan -> Feb
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2025-01-01T00:00:00.000Z'), '1Mutc'),
			Date.parse('2025-02-01T00:00:00.000Z'),
		);
		// Non-leap Feb (28 days): Feb 2025 -> Mar 2025
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2025-02-01T00:00:00.000Z'), '1Mutc'),
			Date.parse('2025-03-01T00:00:00.000Z'),
		);
		// Leap Feb (29 days): Feb 2024 -> Mar 2024
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2024-02-01T00:00:00.000Z'), '1Mutc'),
			Date.parse('2024-03-01T00:00:00.000Z'),
		);
		// 30-day month: Nov -> Dec
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2025-11-01T00:00:00.000Z'), '1Mutc'),
			Date.parse('2025-12-01T00:00:00.000Z'),
		);
		// Year rollover: Dec -> Jan
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2025-12-01T00:00:00.000Z'), '1Mutc'),
			Date.parse('2026-01-01T00:00:00.000Z'),
		);
	});

	it('handles 1M UTC+8 anchored calendar months including leap Feb and year rollover', () => {
		// Feb 2024 in UTC+8 opens at 2024-01-31T16:00:00.000Z (29 days -> 2024-02-29T16:00:00.000Z)
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2024-01-31T16:00:00.000Z'), '1M'),
			Date.parse('2024-02-29T16:00:00.000Z'),
		);
		// Dec 2025 in UTC+8 opens at 2025-11-30T16:00:00.000Z -> Jan 2026 at 2025-12-31T16:00:00.000Z
		assert.equal(
			getCandleNextOpenTimeMs(Date.parse('2025-11-30T16:00:00.000Z'), '1M'),
			Date.parse('2025-12-31T16:00:00.000Z'),
		);
	});
});

describe('selectLastClosedCandle', () => {
	it('selects 12:00..12:14:59.999 for 15m at 12:22', () => {
		const candles = [
			makeCandle('2025-11-30T11:45:00.000Z'),
			makeCandle('2025-11-30T12:00:00.000Z'),
			makeCandle('2025-11-30T12:15:00.000Z'),
		];
		const serverTime = Date.parse('2025-11-30T12:22:00.000Z');
		const selected = selectLastClosedCandle(candles, '15m', serverTime);
		const parsed = parseCandle(selected, {
			symbol: 'BTCUSDT',
			category: 'SPOT',
			market: 'crypto',
			timeframe: '15m',
			bitgetInterval: '15m',
		});

		assert.equal(parsed.openTimeIso, '2025-11-30T12:00:00.000Z');
		assert.equal(parsed.closeTimeIso, '2025-11-30T12:14:59.999Z');
	});

	it('selects closed candles for 30m, 1H (12:03 -> 11:00..11:59:59.999), and 4H', () => {
		// 30m at 12:45 -> 12:00..12:29:59.999
		const c30 = selectLastClosedCandle(
			[
				makeCandle('2025-11-30T11:30:00.000Z'),
				makeCandle('2025-11-30T12:00:00.000Z'),
				makeCandle('2025-11-30T12:30:00.000Z'),
			],
			'30m',
			Date.parse('2025-11-30T12:45:00.000Z'),
		);
		assert.equal(Number(c30[0]), Date.parse('2025-11-30T12:00:00.000Z'));

		// 1H at 12:03 -> 11:00..11:59:59.999
		const c1h = selectLastClosedCandle(
			[
				makeCandle('2025-11-30T10:00:00.000Z'),
				makeCandle('2025-11-30T11:00:00.000Z'),
				makeCandle('2025-11-30T12:00:00.000Z'),
			],
			'1H',
			Date.parse('2025-11-30T12:03:00.000Z'),
		);
		const parsed1h = parseCandle(c1h, {
			symbol: 'BTCUSDT',
			category: 'USDT-FUTURES',
			market: 'crypto',
			timeframe: '1H',
			bitgetInterval: '1H',
		});
		assert.equal(parsed1h.openTimeIso, '2025-11-30T11:00:00.000Z');
		assert.equal(parsed1h.closeTimeIso, '2025-11-30T11:59:59.999Z');

		// 4H at 15:59 -> 08:00..11:59:59.999
		const c4h = selectLastClosedCandle(
			[
				makeCandle('2025-11-30T04:00:00.000Z'),
				makeCandle('2025-11-30T08:00:00.000Z'),
				makeCandle('2025-11-30T12:00:00.000Z'),
			],
			'4H',
			Date.parse('2025-11-30T15:59:59.000Z'),
		);
		assert.equal(Number(c4h[0]), Date.parse('2025-11-30T08:00:00.000Z'));
	});

	it('selects Sunday Nov 29 for 1Dutc on Monday Nov 30 UTC', () => {
		const candles = [
			makeCandle('2026-11-28T00:00:00.000Z'),
			makeCandle('2026-11-29T00:00:00.000Z'),
			makeCandle('2026-11-30T00:00:00.000Z'),
		];
		const selected = selectLastClosedCandle(
			candles,
			'1Dutc',
			Date.parse('2026-11-30T08:15:00.000Z'),
		);
		const parsed = parseCandle(selected, {
			symbol: 'BTCPERP',
			category: 'USDC-FUTURES',
			market: 'crypto',
			timeframe: '1D',
			bitgetInterval: '1Dutc',
		});

		assert.equal(parsed.openTimeIso, '2026-11-29T00:00:00.000Z');
		assert.equal(parsed.closeTimeIso, '2026-11-29T23:59:59.999Z');
	});

	it('selects prior completed week for 1Wutc across Monday UTC boundary', () => {
		const candles = [
			makeCandle('2026-11-16T00:00:00.000Z'),
			makeCandle('2026-11-23T00:00:00.000Z'),
			makeCandle('2026-11-30T00:00:00.000Z'),
		];
		const selected = selectLastClosedCandle(
			candles,
			'1Wutc',
			Date.parse('2026-11-30T00:00:05.000Z'),
		);
		const parsed = parseCandle(selected, {
			symbol: 'BTCUSDT',
			category: 'USDT-FUTURES',
			market: 'crypto',
			timeframe: '1W',
			bitgetInterval: '1Wutc',
		});

		assert.equal(parsed.openTimeIso, '2026-11-23T00:00:00.000Z');
		assert.equal(parsed.closeTimeIso, '2026-11-29T23:59:59.999Z');
	});

	it('selects prior completed month for 1Mutc on leap Feb and year rollover', () => {
		const leapSelected = selectLastClosedCandle(
			[
				makeCandle('2024-01-01T00:00:00.000Z'),
				makeCandle('2024-02-01T00:00:00.000Z'),
				makeCandle('2024-03-01T00:00:00.000Z'),
			],
			'1Mutc',
			Date.parse('2024-03-01T00:01:00.000Z'),
		);
		const leapParsed = parseCandle(leapSelected, {
			symbol: 'BTCUSDT',
			category: 'USDT-FUTURES',
			market: 'crypto',
			timeframe: '1M',
			bitgetInterval: '1Mutc',
		});
		assert.equal(leapParsed.openTimeIso, '2024-02-01T00:00:00.000Z');
		assert.equal(leapParsed.closeTimeIso, '2024-02-29T23:59:59.999Z');

		const rolloverSelected = selectLastClosedCandle(
			[
				makeCandle('2025-11-01T00:00:00.000Z'),
				makeCandle('2025-12-01T00:00:00.000Z'),
				makeCandle('2026-01-01T00:00:00.000Z'),
			],
			'1Mutc',
			Date.parse('2026-01-02T10:00:00.000Z'),
		);
		const rolloverParsed = parseCandle(rolloverSelected, {
			symbol: 'BTCUSDT',
			category: 'USDT-FUTURES',
			market: 'crypto',
			timeframe: '1M',
			bitgetInterval: '1Mutc',
		});
		assert.equal(rolloverParsed.openTimeIso, '2025-12-01T00:00:00.000Z');
		assert.equal(rolloverParsed.closeTimeIso, '2025-12-31T23:59:59.999Z');
	});

	it('handles unsorted input arrays defensively', () => {
		const candles = [
			makeCandle('2025-11-30T12:00:00.000Z'), // open
			makeCandle('2025-11-30T10:00:00.000Z'), // older closed
			makeCandle('2025-11-30T11:00:00.000Z'), // latest closed
		];
		const selected = selectLastClosedCandle(
			candles,
			'1H',
			Date.parse('2025-11-30T12:05:00.000Z'),
		);
		assert.equal(Number(selected[0]), Date.parse('2025-11-30T11:00:00.000Z'));
	});

	it('returns latest candle when all returned candles are already closed (TradFi weekend scenario)', () => {
		// Market closed Friday; querying on Saturday returns Thu & Fri candles, both closed
		const candles = [
			makeCandle('2026-11-26T00:00:00.000Z'),
			makeCandle('2026-11-27T00:00:00.000Z'),
		];
		const selected = selectLastClosedCandle(
			candles,
			'1Dutc',
			Date.parse('2026-11-28T14:00:00.000Z'),
		);
		assert.equal(Number(selected[0]), Date.parse('2026-11-27T00:00:00.000Z'));
	});

	it('treats exact close boundary (nextOpenTime === serverTimeMs) as closed', () => {
		const candles = [
			makeCandle('2025-11-30T10:00:00.000Z'),
			makeCandle('2025-11-30T11:00:00.000Z'),
		];
		const exactBoundary = Date.parse('2025-11-30T12:00:00.000Z');
		const selectedAtBoundary = selectLastClosedCandle(candles, '1H', exactBoundary);
		assert.equal(Number(selectedAtBoundary[0]), Date.parse('2025-11-30T11:00:00.000Z'));

		const oneMsBefore = exactBoundary - 1;
		const selectedBefore = selectLastClosedCandle(candles, '1H', oneMsBefore);
		assert.equal(Number(selectedBefore[0]), Date.parse('2025-11-30T10:00:00.000Z'));
	});

	it('throws when input is empty or contains only open candles', () => {
		assert.throws(
			() => selectLastClosedCandle([], '1H', Date.parse('2025-11-30T12:10:00.000Z')),
			/No candlestick data/,
		);

		assert.throws(
			() =>
				selectLastClosedCandle(
					[makeCandle('2025-11-30T12:00:00.000Z')],
					'1H',
					Date.parse('2025-11-30T12:10:00.000Z'),
				),
			/No closed candle available/,
		);
	});
});

describe('selectCurrentOpenCandle', () => {
	it('returns the currently open candle when present', () => {
		const candles = [
			makeCandle('2026-11-30T11:00:00.000Z'),
			makeCandle('2026-11-30T12:00:00.000Z'),
		];
		const selected = selectCurrentOpenCandle(
			candles,
			'1H',
			Date.parse('2026-11-30T12:03:00.000Z'),
		);
		assert.ok(selected !== null);
		assert.equal(Number(selected[0]), Date.parse('2026-11-30T12:00:00.000Z'));
	});

	it('handles unsorted input arrays defensively', () => {
		const candles = [
			makeCandle('2026-11-30T12:00:00.000Z'),
			makeCandle('2026-11-30T11:00:00.000Z'),
		];
		const selected = selectCurrentOpenCandle(
			candles,
			'1H',
			Date.parse('2026-11-30T12:45:00.000Z'),
		);
		assert.ok(selected !== null);
		assert.equal(Number(selected[0]), Date.parse('2026-11-30T12:00:00.000Z'));
	});

	it('returns null when only closed candles exist or input is empty', () => {
		const closedOnly = [
			makeCandle('2026-11-26T00:00:00.000Z'),
			makeCandle('2026-11-27T00:00:00.000Z'),
		];
		assert.equal(
			selectCurrentOpenCandle(closedOnly, '1Dutc', Date.parse('2026-11-28T14:00:00.000Z')),
			null,
		);
		assert.equal(
			selectCurrentOpenCandle([], '1H', Date.parse('2026-11-30T12:10:00.000Z')),
			null,
		);
	});

	it('treats exact open boundary as open and exact close boundary as not open', () => {
		const candles = [makeCandle('2026-11-30T12:00:00.000Z')];
		const exactOpen = Date.parse('2026-11-30T12:00:00.000Z');
		const exactClose = Date.parse('2026-11-30T13:00:00.000Z');

		const atOpen = selectCurrentOpenCandle(candles, '1H', exactOpen);
		assert.ok(atOpen !== null);
		assert.equal(Number(atOpen[0]), exactOpen);

		const atClose = selectCurrentOpenCandle(candles, '1H', exactClose);
		assert.equal(atClose, null);
	});
});

describe('parseCandle', () => {
	it('parses OHLCV numeric values, ISO timestamps, and workflow timezone timestamps accurately', () => {
		const raw = makeCandle('2025-11-30T11:00:00.000Z', [
			'91234.5',
			'92000.25',
			'90800.1',
			'91500.75',
			'123.456',
			'11298765.43',
		]);
		const result = parseCandle(raw, {
			symbol: 'BTCUSDT',
			category: 'SPOT',
			market: 'crypto',
			timeframe: '1H',
			bitgetInterval: '1H',
		});

		assert.deepEqual(result, {
			symbol: 'BTCUSDT',
			category: 'SPOT',
			market: 'crypto',
			timeframe: '1H',
			bitgetInterval: '1H',
			openTime: Date.parse('2025-11-30T11:00:00.000Z'),
			closeTime: Date.parse('2025-11-30T11:59:59.999Z'),
			openTimeIso: '2025-11-30T11:00:00.000Z',
			closeTimeIso: '2025-11-30T11:59:59.999Z',
			openTimeWorkflow: '2025-11-30T11:00:00.000+00:00',
			closeTimeWorkflow: '2025-11-30T11:59:59.999+00:00',
			open: 91234.5,
			high: 92000.25,
			low: 90800.1,
			close: 91500.75,
			baseVolume: 123.456,
			quoteVolume: 11298765.43,
		});

		const bogotaResult = parseCandle(raw, {
			symbol: 'BTCUSDT',
			category: 'SPOT',
			market: 'crypto',
			timeframe: '1H',
			bitgetInterval: '1H',
			timezone: 'America/Bogota',
		});
		assert.equal(bogotaResult.openTimeWorkflow, '2025-11-30T06:00:00.000-05:00');
		assert.equal(bogotaResult.closeTimeWorkflow, '2025-11-30T06:59:59.999-05:00');
	});

	it('throws on non-finite or empty numeric strings', () => {
		const meta = {
			symbol: 'BTCUSDT',
			category: 'SPOT' as const,
			market: 'crypto' as const,
			timeframe: '1H' as const,
			bitgetInterval: '1H' as const,
		};

		assert.throws(
			() =>
				parseCandle(
					makeCandle('2025-11-30T11:00:00.000Z', ['NaN', '110', '95', '105', '10', '1000']),
					meta,
				),
			/Invalid numeric value for 'open'/,
		);

		assert.throws(
			() =>
				parseCandle(
					makeCandle('2025-11-30T11:00:00.000Z', ['100', '110', '95', '', '10', '1000']),
					meta,
				),
			/Invalid numeric value for 'close'/,
		);
	});
});

describe('parseOpenCandleRange', () => {
	it('parses high, low, open timestamp, ISO, and workflow timezone timestamp', () => {
		const raw = makeCandle('2026-11-30T15:00:00.000Z', [
			'91000',
			'92500.5',
			'90400.25',
			'91800',
			'50',
			'4550000',
		]);

		assert.deepEqual(parseOpenCandleRange(raw, 'America/Bogota'), {
			high: 92500.5,
			low: 90400.25,
			candleOpenTime: Date.parse('2026-11-30T15:00:00.000Z'),
			candleOpenTimeIso: '2026-11-30T15:00:00.000Z',
			candleOpenTimeWorkflow: '2026-11-30T10:00:00.000-05:00',
		});

		assert.equal(
			parseOpenCandleRange(raw).candleOpenTimeWorkflow,
			'2026-11-30T15:00:00.000+00:00',
		);
	});

	it('throws on invalid high or low values', () => {
		const badHigh = makeCandle('2026-11-30T15:00:00.000Z', [
			'100',
			'NaN',
			'90',
			'95',
			'10',
			'1000',
		]);
		assert.throws(() => parseOpenCandleRange(badHigh), /Invalid numeric value for 'high'/);
	});
});

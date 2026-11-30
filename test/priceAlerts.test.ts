// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { registerHooks } from 'node:module';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import type * as PriceAlertsModule from '../nodes/BitgetPublic/utils/priceAlerts.ts';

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

const { MAX_PRICE_ALERT_RULES, MIN_COOLDOWN_SECONDS, PriceAlertEvaluator } = (await import(
	'../nodes/BitgetPublic/utils/priceAlerts.ts'
)) as typeof PriceAlertsModule;

const BASE_META = {
	category: 'USDT-FUTURES' as const,
	market: 'crypto' as const,
	timezone: 'America/Bogota',
};

describe('PriceAlertEvaluator', () => {
	it('exports MAX_PRICE_ALERT_RULES = 20 and MIN_COOLDOWN_SECONDS = 1', () => {
		assert.equal(MAX_PRICE_ALERT_RULES, 20);
		assert.equal(MIN_COOLDOWN_SECONDS, 1);
	});

	it('triggers Crossing above on exact sequence 5000 -> 5002 -> 5003 -> 5002 -> 5000 -> 5002 without previousPrice', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-1',
				enabled: true,
				symbol: 'ETHUSDT',
				condition: 'above',
				targetPrice: 5001,
				triggerMode: 'crossing',
				cooldownSeconds: 1,
			},
		]);

		const t0 = Date.parse('2026-11-30T15:00:00.000Z');
		const sequence = [5000, 5002, 5003, 5002, 5000, 5002];
		const fired: Array<{ step: number; price: number }> = [];

		sequence.forEach((price, idx) => {
			const res = evaluator.evaluateTick('ETHUSDT', price, t0 + idx * 1000, BASE_META);
			assert.deepEqual(res.unsubscribedSymbols, []);
			assert.equal(res.allRulesCompleted, false);
			for (const ev of res.events) {
				assert.equal('previousPrice' in ev, false);
				fired.push({ step: idx, price: ev.price });
			}
		});

		assert.deepEqual(fired, [
			{ step: 1, price: 5002 },
			{ step: 5, price: 5002 },
		]);
	});

	it('triggers Crossing below accurately and ignores initial tick baseline even when already below target', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-1',
				enabled: true,
				symbol: 'ETHUSDT',
				condition: 'below',
				targetPrice: 3000,
				triggerMode: 'crossing',
				cooldownSeconds: 1,
			},
		]);

		const t0 = Date.parse('2026-11-30T15:00:00.000Z');

		// Initial tick already below target -> baseline only, must NOT fire
		const r0 = evaluator.evaluateTick('ETHUSDT', 2900, t0, BASE_META);
		assert.equal(r0.events.length, 0);

		// Moves above target -> no fire, arms for crossing below
		const r1 = evaluator.evaluateTick('ETHUSDT', 3050, t0 + 1000, BASE_META);
		assert.equal(r1.events.length, 0);

		// Crosses below (exact equality <= target) -> fires
		const r2 = evaluator.evaluateTick('ETHUSDT', 3000, t0 + 2000, BASE_META);
		assert.equal(r2.events.length, 1);
		assert.equal(r2.events[0].condition, 'below');
		assert.equal(r2.events[0].price, 3000);
		assert.equal('previousPrice' in r2.events[0], false);

		// Stays below -> no fire
		const r3 = evaluator.evaluateTick('ETHUSDT', 2950, t0 + 3000, BASE_META);
		assert.equal(r3.events.length, 0);
	});

	it('does NOT fire on initial tick in Crossing above mode when already above target', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-1',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'above',
				targetPrice: 50000,
				triggerMode: 'crossing',
				cooldownSeconds: 60,
			},
		]);

		const r0 = evaluator.evaluateTick(
			'BTCUSDT',
			95000,
			Date.parse('2026-11-30T15:00:00.000Z'),
			BASE_META,
		);
		assert.equal(r0.events.length, 0);
	});

	it('enforces Cooldown suppression and re-arms once cooldown elapses (1s and 60s)', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-1',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'above',
				targetPrice: 90000,
				triggerMode: 'crossing',
				cooldownSeconds: 60,
			},
		]);

		const t0 = Date.parse('2026-11-30T15:00:00.000Z');

		assert.equal(evaluator.evaluateTick('BTCUSDT', 89900, t0, BASE_META).events.length, 0);
		// Cross #1 at t0 + 10s -> fires
		assert.equal(
			evaluator.evaluateTick('BTCUSDT', 90100, t0 + 10_000, BASE_META).events.length,
			1,
		);
		// Drops below at t0 + 20s
		assert.equal(
			evaluator.evaluateTick('BTCUSDT', 89900, t0 + 20_000, BASE_META).events.length,
			0,
		);
		// Cross #2 at t0 + 50s (only 40s elapsed < 60s) -> suppressed
		assert.equal(
			evaluator.evaluateTick('BTCUSDT', 90200, t0 + 50_000, BASE_META).events.length,
			0,
		);
		// Drops below at t0 + 65s
		assert.equal(
			evaluator.evaluateTick('BTCUSDT', 89950, t0 + 65_000, BASE_META).events.length,
			0,
		);
		// Cross #3 at t0 + 70s (60s elapsed >= 60s) -> fires!
		const rFinal = evaluator.evaluateTick('BTCUSDT', 90050, t0 + 70_000, BASE_META);
		assert.equal(rFinal.events.length, 1);
		assert.equal('previousPrice' in rFinal.events[0], false);

		// Also verify 1s minimum cooldown boundary
		const fastEval = new PriceAlertEvaluator([
			{
				id: 'alert-fast',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'above',
				targetPrice: 100,
				triggerMode: 'crossing',
				cooldownSeconds: MIN_COOLDOWN_SECONDS,
			},
		]);
		assert.equal(fastEval.evaluateTick('BTCUSDT', 99, t0, BASE_META).events.length, 0);
		assert.equal(fastEval.evaluateTick('BTCUSDT', 101, t0 + 100, BASE_META).events.length, 1);
		assert.equal(fastEval.evaluateTick('BTCUSDT', 99, t0 + 500, BASE_META).events.length, 0);
		// Only 800ms elapsed (< 1000ms) -> suppressed
		assert.equal(fastEval.evaluateTick('BTCUSDT', 101, t0 + 900, BASE_META).events.length, 0);
		assert.equal(fastEval.evaluateTick('BTCUSDT', 99, t0 + 1050, BASE_META).events.length, 0);
		// 1000ms elapsed since t0 + 100 -> fires
		assert.equal(fastEval.evaluateTick('BTCUSDT', 101, t0 + 1100, BASE_META).events.length, 1);
	});

	it('fires Once immediately, never repeats, omits previousPrice, returns unsubscribedSymbols and allRulesCompleted', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-1',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'above',
				targetPrice: 90000,
				triggerMode: 'once',
				cooldownSeconds: 1,
			},
		]);

		assert.deepEqual(evaluator.getActiveSymbols(), ['BTCUSDT']);

		const ts = Date.parse('2026-11-30T15:30:00.500Z');
		const r1 = evaluator.evaluateTick('BTCUSDT', 91000, ts, BASE_META);
		assert.equal(r1.events.length, 1);
		assert.equal('previousPrice' in r1.events[0], false);
		assert.deepEqual(r1.events[0], {
			ruleId: 'alert-1',
			symbol: 'BTCUSDT',
			category: 'USDT-FUTURES',
			market: 'crypto',
			condition: 'above',
			targetPrice: 90000,
			price: 91000,
			triggerMode: 'once',
			timestamp: ts,
			timestampIso: '2026-11-30T15:30:00.500Z',
			timestampWorkflow: '2026-11-30T10:30:00.500-05:00',
		});
		assert.deepEqual(r1.unsubscribedSymbols, ['BTCUSDT']);
		assert.equal(r1.allRulesCompleted, true);
		assert.deepEqual(evaluator.getActiveSymbols(), []);

		// Subsequent ticks do not repeat and do not re-emit unsubscribedSymbols
		const r2 = evaluator.evaluateTick('BTCUSDT', 92000, ts + 5000, BASE_META);
		assert.equal(r2.events.length, 0);
		assert.deepEqual(r2.unsubscribedSymbols, []);
		assert.equal(r2.allRulesCompleted, true);
	});

	it('does NOT unsubscribe symbol when a mixed Once + Crossing rule shares the same symbol', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-1',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'above',
				targetPrice: 90000,
				triggerMode: 'once',
				cooldownSeconds: 1,
			},
			{
				id: 'alert-2',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'below',
				targetPrice: 88000,
				triggerMode: 'crossing',
				cooldownSeconds: 60,
			},
		]);

		assert.deepEqual(evaluator.getActiveSymbols(), ['BTCUSDT']);

		const r1 = evaluator.evaluateTick(
			'BTCUSDT',
			91000,
			Date.parse('2026-11-30T15:00:00.000Z'),
			BASE_META,
		);
		assert.equal(r1.events.length, 1);
		assert.equal(r1.events[0].ruleId, 'alert-1');
		assert.equal('previousPrice' in r1.events[0], false);
		assert.deepEqual(r1.unsubscribedSymbols, []);
		assert.equal(r1.allRulesCompleted, false);
		assert.deepEqual(evaluator.getActiveSymbols(), ['BTCUSDT']);
	});

	it('ignores disabled rules and routes multi-symbol ticks with workflow timezone formatting', () => {
		const evaluator = new PriceAlertEvaluator([
			{
				id: 'alert-disabled',
				enabled: false,
				symbol: 'SOLUSDT',
				condition: 'above',
				targetPrice: 1,
				triggerMode: 'once',
				cooldownSeconds: 1,
			},
			{
				id: 'alert-btc',
				enabled: true,
				symbol: 'BTCUSDT',
				condition: 'above',
				targetPrice: 90000,
				triggerMode: 'once',
				cooldownSeconds: 1,
			},
			{
				id: 'alert-eth',
				enabled: true,
				symbol: 'ETHUSDT',
				condition: 'below',
				targetPrice: 3000,
				triggerMode: 'once',
				cooldownSeconds: 1,
			},
		]);

		assert.deepEqual(evaluator.getActiveSymbols(), ['BTCUSDT', 'ETHUSDT']);

		const ts = Date.parse('2026-11-30T18:00:00.000Z');
		// Disabled symbol produces no events
		assert.equal(evaluator.evaluateTick('SOLUSDT', 200, ts, BASE_META).events.length, 0);

		// BTC fires -> unsubscribes BTC only, ETH still active
		const rBtc = evaluator.evaluateTick('BTCUSDT', 90500, ts, BASE_META);
		assert.equal(rBtc.events.length, 1);
		assert.equal(rBtc.events[0].ruleId, 'alert-btc');
		assert.equal(rBtc.events[0].timestampWorkflow, '2026-11-30T13:00:00.000-05:00');
		assert.equal('previousPrice' in rBtc.events[0], false);
		assert.deepEqual(rBtc.unsubscribedSymbols, ['BTCUSDT']);
		assert.equal(rBtc.allRulesCompleted, false);
		assert.deepEqual(evaluator.getActiveSymbols(), ['ETHUSDT']);

		// ETH fires -> unsubscribes ETH, all rules completed
		const rEth = evaluator.evaluateTick('ETHUSDT', 2950, ts + 1000, BASE_META);
		assert.equal(rEth.events.length, 1);
		assert.equal(rEth.events[0].ruleId, 'alert-eth');
		assert.equal(rEth.events[0].timestampWorkflow, '2026-11-30T13:00:01.000-05:00');
		assert.equal('previousPrice' in rEth.events[0], false);
		assert.deepEqual(rEth.unsubscribedSymbols, ['ETHUSDT']);
		assert.equal(rEth.allRulesCompleted, true);
		assert.deepEqual(evaluator.getActiveSymbols(), []);
	});
});

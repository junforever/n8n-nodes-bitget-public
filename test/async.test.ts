// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { registerHooks } from 'node:module';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import type * as AsyncModule from '../nodes/BitgetPublic/utils/async.ts';

// n8n-workflow's ESM entry omits file extensions; redirect it to its CJS entry for direct Node TS tests.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier === 'n8n-workflow') {
			return nextResolve('n8n-workflow/dist/cjs/index.js', context);
		}
		return nextResolve(specifier, context);
	},
});

const { isTransientBitgetError, mapWithConcurrency, withRetry } = (await import(
	'../nodes/BitgetPublic/utils/async.ts'
)) as typeof AsyncModule;

describe('mapWithConcurrency', () => {
	it('preserves input order even when later items resolve faster', async () => {
		const delays = [30, 5, 20, 1, 10];
		const results = await mapWithConcurrency(delays, 3, async (delay, index) => {
			await new Promise<void>((resolve) => {
				// eslint-disable-next-line @n8n/community-nodes/no-restricted-globals
				setTimeout(resolve, delay);
			});
			return `item-${index}-${delay}`;
		});

		assert.deepEqual(results, [
			'item-0-30',
			'item-1-5',
			'item-2-20',
			'item-3-1',
			'item-4-10',
		]);
	});

	it('never exceeds the specified concurrency limit', async () => {
		let inFlight = 0;
		let maxInFlight = 0;
		const items = Array.from({ length: 10 }, (_, idx) => idx);

		const results = await mapWithConcurrency(items, 5, async (item) => {
			inFlight += 1;
			maxInFlight = Math.max(maxInFlight, inFlight);
			await new Promise<void>((resolve) => {
				// eslint-disable-next-line @n8n/community-nodes/no-restricted-globals
				setTimeout(resolve, 10);
			});
			inFlight -= 1;
			return item * 2;
		});

		assert.ok(maxInFlight <= 5, `Expected maxInFlight <= 5, got ${maxInFlight}`);
		assert.equal(maxInFlight, 5);
		assert.deepEqual(results, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
	});

	it('handles empty list and items.length < concurrency', async () => {
		const empty = await mapWithConcurrency([], 5, async (x) => x);
		assert.deepEqual(empty, []);

		const small = await mapWithConcurrency(['BTC', 'ETH'], 5, async (sym) => sym.toLowerCase());
		assert.deepEqual(small, ['btc', 'eth']);
	});

	it('throws when concurrency < 1 or non-integer', async () => {
		await assert.rejects(() => mapWithConcurrency([1], 0, async (x) => x), /positive integer/);
		await assert.rejects(() => mapWithConcurrency([1], -2, async (x) => x), /positive integer/);
		await assert.rejects(() => mapWithConcurrency([1], 1.5, async (x) => x), /positive integer/);
	});
});

describe('withRetry', () => {
	it('succeeds on attempt 1 with 0 sleeps', async () => {
		const delays: number[] = [];
		const attempts: number[] = [];

		const value = await withRetry(
			async (attempt) => {
				attempts.push(attempt);
				return 'ok';
			},
			{
				sleepFn: async (ms) => {
					delays.push(ms);
				},
			},
		);

		assert.equal(value, 'ok');
		assert.deepEqual(attempts, [1]);
		assert.deepEqual(delays, []);
	});

	it('retries transient errors with exact exponential backoff delays [300, 600] and succeeds on attempt 2 or 3', async () => {
		const delays2: number[] = [];
		let count2 = 0;
		const res2 = await withRetry(
			async (attempt) => {
				count2 = attempt;
				if (attempt < 2) {
					throw Object.assign(new Error('Rate limited'), { httpCode: '429' });
				}
				return 'recovered-2';
			},
			{
				shouldRetry: isTransientBitgetError,
				sleepFn: async (ms) => {
					delays2.push(ms);
				},
			},
		);
		assert.equal(res2, 'recovered-2');
		assert.equal(count2, 2);
		assert.deepEqual(delays2, [300]);

		const delays3: number[] = [];
		let count3 = 0;
		const res3 = await withRetry(
			async (attempt) => {
				count3 = attempt;
				if (attempt < 3) {
					throw Object.assign(new Error('Service Unavailable'), { httpCode: '503' });
				}
				return 'recovered-3';
			},
			{
				shouldRetry: isTransientBitgetError,
				sleepFn: async (ms) => {
					delays3.push(ms);
				},
			},
		);
		assert.equal(res3, 'recovered-3');
		assert.equal(count3, 3);
		assert.deepEqual(delays3, [300, 600]);
	});

	it('throws the last error after exhausting 3 attempts', async () => {
		const delays: number[] = [];
		let attempts = 0;

		await assert.rejects(
			() =>
				withRetry(
					async (attempt) => {
						attempts = attempt;
						throw Object.assign(new Error(`Attempt ${attempt} failed`), { httpCode: '502' });
					},
					{
						shouldRetry: isTransientBitgetError,
						sleepFn: async (ms) => {
							delays.push(ms);
						},
					},
				),
			/Attempt 3 failed/,
		);

		assert.equal(attempts, 3);
		assert.deepEqual(delays, [300, 600]);
	});

	it('stops immediately (1 attempt, 0 sleeps) when shouldRetry returns false', async () => {
		const delays: number[] = [];
		let attempts = 0;

		await assert.rejects(
			() =>
				withRetry(
					async (attempt) => {
						attempts = attempt;
						throw Object.assign(
							new Error('Bitget API returned status code 25100: Trading pair does not exist'),
							{ httpCode: '400' },
						);
					},
					{
						shouldRetry: isTransientBitgetError,
						sleepFn: async (ms) => {
							delays.push(ms);
						},
					},
				),
			/25100/,
		);

		assert.equal(attempts, 1);
		assert.deepEqual(delays, []);
	});
});

describe('isTransientBitgetError', () => {
	it('returns true for HTTP 429, 5xx, and network/timeout errors', () => {
		assert.equal(isTransientBitgetError({ httpCode: '429' }), true);
		assert.equal(isTransientBitgetError({ status: 429 }), true);
		assert.equal(isTransientBitgetError({ httpCode: '502' }), true);
		assert.equal(isTransientBitgetError({ statusCode: 503 }), true);
		assert.equal(isTransientBitgetError({ response: { status: 504 } }), true);
		assert.equal(isTransientBitgetError({ code: 'ETIMEDOUT' }), true);
		assert.equal(isTransientBitgetError({ code: 'ECONNRESET' }), true);
		assert.equal(isTransientBitgetError({ code: 'ENOTFOUND' }), true);
		assert.equal(isTransientBitgetError({ code: 'EAI_AGAIN' }), true);
		assert.equal(isTransientBitgetError({ code: 'UND_ERR_CONNECT_TIMEOUT' }), true);
		assert.equal(isTransientBitgetError(new Error('socket hang up')), true);
		assert.equal(
			isTransientBitgetError(new Error('Request failed', { cause: { code: 'ECONNRESET' } })),
			true,
		);
	});

	it('returns false for definitive 4xx and Bitget business errors', () => {
		assert.equal(isTransientBitgetError({ httpCode: '400' }), false);
		assert.equal(isTransientBitgetError({ status: 404 }), false);
		assert.equal(
			isTransientBitgetError({ code: '25100', msg: 'Trading pair does not exist' }),
			false,
		);
		assert.equal(
			isTransientBitgetError(
				new Error('Bitget API returned status code 25100: Trading pair does not exist'),
			),
			false,
		);
		assert.equal(
			isTransientBitgetError(new Error('Bitget API returned status code 400171: Invalid param')),
			false,
		);
		assert.equal(isTransientBitgetError(null), false);
	});
});

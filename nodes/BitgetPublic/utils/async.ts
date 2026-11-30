import { sleep } from 'n8n-workflow';

export interface RetryOptions {
	maxAttempts?: number;
	initialDelayMs?: number;
	backoffFactor?: number;
	shouldRetry?: (error: unknown, attempt: number) => boolean;
	sleepFn?: (ms: number) => Promise<void>;
}

const TRANSIENT_ERROR_CODES = new Set([
	'ECONNRESET',
	'ETIMEDOUT',
	'ENOTFOUND',
	'EAI_AGAIN',
	'ECONNABORTED',
	'ECONNREFUSED',
	'EPIPE',
]);

const TRANSIENT_MESSAGE_PATTERN =
	/\b(?:econnreset|etimedout|enotfound|eai_again|socket hang up|timeout|timed out|und_err_[a-z0-9_]+)\b/i;

const TRANSIENT_STATUS_MESSAGE_PATTERN =
	/\b(?:http(?:\s+status)?|status(?:\s+code)?)\s*[:=]?\s*(429|5\d{2})\b/i;

function extractHttpStatus(obj: Record<string, unknown>): number | null {
	const response =
		typeof obj.response === 'object' && obj.response !== null
			? (obj.response as Record<string, unknown>)
			: undefined;

	const candidates = [
		obj.httpCode,
		obj.statusCode,
		obj.status,
		response?.status,
		response?.statusCode,
	];

	for (const candidate of candidates) {
		if (candidate === null || candidate === undefined || candidate === '') {
			continue;
		}
		const numeric = Number(candidate);
		if (Number.isInteger(numeric) && numeric >= 100 && numeric <= 599) {
			return numeric;
		}
	}

	return null;
}

export function isTransientBitgetError(error: unknown): boolean {
	let current: unknown = error;
	const seen = new Set<unknown>();

	for (let depth = 0; depth < 5 && current !== null && current !== undefined; depth++) {
		if (seen.has(current)) {
			break;
		}
		seen.add(current);

		if (typeof current === 'string') {
			if (
				TRANSIENT_MESSAGE_PATTERN.test(current) ||
				TRANSIENT_STATUS_MESSAGE_PATTERN.test(current)
			) {
				return true;
			}
			break;
		}

		if (typeof current !== 'object') {
			break;
		}

		const obj = current as Record<string, unknown>;

		const status = extractHttpStatus(obj);
		if (status !== null) {
			if (status === 429 || (status >= 500 && status <= 599)) {
				return true;
			}
			if (status >= 400 && status < 500) {
				return false;
			}
		}

		if (typeof obj.code === 'string') {
			const upperCode = obj.code.toUpperCase();
			if (TRANSIENT_ERROR_CODES.has(upperCode) || upperCode.startsWith('UND_ERR_')) {
				return true;
			}
		}

		for (const field of [obj.message, obj.description]) {
			if (
				typeof field === 'string' &&
				(TRANSIENT_MESSAGE_PATTERN.test(field) || TRANSIENT_STATUS_MESSAGE_PATTERN.test(field))
			) {
				return true;
			}
		}

		current = obj.cause;
	}

	return false;
}

export async function withRetry<T>(
	fn: (attempt: number) => Promise<T>,
	options: RetryOptions = {},
): Promise<T> {
	const maxAttempts = options.maxAttempts ?? 3;
	const initialDelayMs = options.initialDelayMs ?? 300;
	const backoffFactor = options.backoffFactor ?? 2;
	const shouldRetry = options.shouldRetry ?? (() => true);
	const sleepFn = options.sleepFn ?? sleep;

	if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
		throw new Error(`maxAttempts must be a positive integer, received ${String(maxAttempts)}`);
	}

	let lastError: unknown;

	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			return await fn(attempt);
		} catch (error) {
			lastError = error;
			if (attempt >= maxAttempts || !shouldRetry(error, attempt)) {
				break;
			}
			const delayMs = initialDelayMs * Math.pow(backoffFactor, attempt - 1);
			await sleepFn(delayMs);
		}
	}

	throw lastError;
}

export async function mapWithConcurrency<T, R>(
	items: readonly T[],
	concurrency: number,
	mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	if (!Number.isInteger(concurrency) || concurrency < 1) {
		throw new Error(`concurrency must be a positive integer, received ${String(concurrency)}`);
	}

	if (items.length === 0) {
		return [];
	}

	const results = new Array<R>(items.length);
	let nextIndex = 0;
	const workerCount = Math.min(concurrency, items.length);

	const worker = async (): Promise<void> => {
		while (nextIndex < items.length) {
			const currentIndex = nextIndex;
			nextIndex += 1;
			results[currentIndex] = await mapper(items[currentIndex], currentIndex);
		}
	};

	await Promise.all(Array.from({ length: workerCount }, () => worker()));
	return results;
}

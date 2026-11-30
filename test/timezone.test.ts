// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import { formatTimestampInTimezone } from '../nodes/BitgetPublic/utils/timezone.ts';

describe('formatTimestampInTimezone', () => {
	it('formats UTC timestamps with explicit +00:00 offset and defaults blank/undefined timezone to UTC', () => {
		const ts = Date.parse('2026-11-30T15:59:59.999Z');
		assert.equal(formatTimestampInTimezone(ts, 'UTC'), '2026-11-30T15:59:59.999+00:00');
		assert.equal(formatTimestampInTimezone(ts), '2026-11-30T15:59:59.999+00:00');
		assert.equal(formatTimestampInTimezone(ts, '   '), '2026-11-30T15:59:59.999+00:00');
	});

	it('formats fixed negative and half-hour positive offsets accurately', () => {
		const ts = Date.parse('2026-11-30T15:59:59.999Z');
		assert.equal(
			formatTimestampInTimezone(ts, 'America/Bogota'),
			'2026-11-30T10:59:59.999-05:00',
		);
		assert.equal(
			formatTimestampInTimezone(ts, 'America/Argentina/Buenos_Aires'),
			'2026-11-30T12:59:59.999-03:00',
		);
		assert.equal(
			formatTimestampInTimezone(ts, 'Asia/Kolkata'),
			'2026-11-30T21:29:59.999+05:30',
		);
	});

	it('handles DST summer and winter offsets for America/New_York', () => {
		// Summer (EDT, UTC-4)
		assert.equal(
			formatTimestampInTimezone(Date.parse('2026-07-15T16:30:00.123Z'), 'America/New_York'),
			'2026-07-15T12:30:00.123-04:00',
		);
		// Winter (EST, UTC-5)
		assert.equal(
			formatTimestampInTimezone(Date.parse('2026-01-15T16:30:00.123Z'), 'America/New_York'),
			'2026-01-15T11:30:00.123-05:00',
		);
	});

	it('formats midnight as 00:00:00.000 (never 24:) and end-of-day as 23:59:59.999', () => {
		// Midnight in America/Bogota (05:00:00.000Z)
		assert.equal(
			formatTimestampInTimezone(Date.parse('2026-11-30T05:00:00.000Z'), 'America/Bogota'),
			'2026-11-30T00:00:00.000-05:00',
		);
		// Midnight in UTC
		assert.equal(
			formatTimestampInTimezone(Date.parse('2026-11-30T00:00:00.000Z'), 'UTC'),
			'2026-11-30T00:00:00.000+00:00',
		);
		// End of day in America/Bogota (04:59:59.999Z next UTC day)
		assert.equal(
			formatTimestampInTimezone(Date.parse('2026-12-01T04:59:59.999Z'), 'America/Bogota'),
			'2026-11-30T23:59:59.999-05:00',
		);
		// End of day in UTC
		assert.equal(
			formatTimestampInTimezone(Date.parse('2026-11-30T23:59:59.999Z'), 'UTC'),
			'2026-11-30T23:59:59.999+00:00',
		);
	});

	it('throws a descriptive error for non-finite timestamps', () => {
		assert.throws(() => formatTimestampInTimezone(Number.NaN, 'UTC'), /Invalid timestamp/);
		assert.throws(
			() => formatTimestampInTimezone(Number.POSITIVE_INFINITY, 'America/Bogota'),
			/Invalid timestamp/,
		);
	});
});

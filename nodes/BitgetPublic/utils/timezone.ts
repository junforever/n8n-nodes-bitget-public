function pad2(value: number): string {
	return String(value).padStart(2, '0');
}

function pad3(value: number): string {
	return String(value).padStart(3, '0');
}

export function formatTimestampInTimezone(timestampMs: number, timezone?: string): string {
	if (!Number.isFinite(timestampMs)) {
		throw new Error(`Invalid timestamp: ${String(timestampMs)}`);
	}

	const resolvedTimezone = timezone?.trim() || 'UTC';
	const truncatedUtcMs = Math.floor(timestampMs / 1000) * 1000;
	const milliseconds = Math.round(timestampMs - truncatedUtcMs);
	const date = new Date(truncatedUtcMs);

	const formatter = new Intl.DateTimeFormat('en-CA', {
		timeZone: resolvedTimezone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	});

	const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
	for (const part of formatter.formatToParts(date)) {
		parts[part.type] = part.value;
	}

	const year = parts.year ?? '1970';
	const month = parts.month ?? '01';
	const day = parts.day ?? '01';
	const hour = parts.hour === '24' ? '00' : (parts.hour ?? '00');
	const minute = parts.minute ?? '00';
	const second = parts.second ?? '00';

	const asUtcMs = Date.UTC(
		Number(year),
		Number(month) - 1,
		Number(day),
		Number(hour),
		Number(minute),
		Number(second),
	);
	const offsetMinutes = Math.round((asUtcMs - truncatedUtcMs) / 60_000);
	const sign = offsetMinutes >= 0 ? '+' : '-';
	const absMinutes = Math.abs(offsetMinutes);
	const offsetHours = Math.floor(absMinutes / 60);
	const offsetMins = absMinutes % 60;

	return `${year}-${month}-${day}T${hour}:${minute}:${second}.${pad3(milliseconds)}${sign}${pad2(offsetHours)}:${pad2(offsetMins)}`;
}

import { sleep } from 'n8n-workflow';

import type { BitgetCategory } from '../config/markets';

export const BITGET_V3_PUBLIC_WS_URL = 'wss://ws.bitget.com/v3/ws/public';

export type BitgetWsInstType = 'spot' | 'usdt-futures' | 'usdc-futures';

export interface BitgetWsTickerTick {
	instType: string;
	symbol: string;
	lastPrice: number;
	timestamp: number;
}

export interface BitgetTickerStreamOptions {
	instType: BitgetWsInstType;
	symbols: readonly string[];
	onTick: (tick: BitgetWsTickerTick) => void;
	onError?: (error: Error) => void;
	url?: string;
	heartbeatIntervalMs?: number;
	initialReconnectDelayMs?: number;
	maxReconnectDelayMs?: number;
}

interface NativeWebSocketMessageEvent {
	data: unknown;
}

interface NativeWebSocket {
	readonly readyState: number;
	send(data: string): void;
	close(): void;
	addEventListener(type: 'open' | 'close', listener: () => void): void;
	addEventListener(type: 'message', listener: (event: NativeWebSocketMessageEvent) => void): void;
	addEventListener(type: 'error', listener: (event: unknown) => void): void;
}

declare const WebSocket: {
	readonly CONNECTING: number;
	readonly OPEN: number;
	new (url: string): NativeWebSocket;
};

interface RawWsTickerMessage {
	action?: string;
	arg?: {
		instType?: string;
		topic?: string;
		symbol?: string;
	};
	data?: Array<{
		symbol?: string;
		lastPrice?: string;
		ts?: string | number;
	}>;
	ts?: string | number;
}

const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;
const DEFAULT_INITIAL_RECONNECT_DELAY_MS = 1_000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;

export function categoryToWsInstType(category: BitgetCategory): BitgetWsInstType {
	switch (category) {
		case 'SPOT':
			return 'spot';
		case 'USDT-FUTURES':
			return 'usdt-futures';
		case 'USDC-FUTURES':
			return 'usdc-futures';
		default:
			throw new Error(`Unsupported Bitget category '${String(category)}'`);
	}
}

export class BitgetTickerStream {
	private readonly instType: BitgetWsInstType;
	private readonly activeSymbols: Set<string>;
	private readonly onTick: (tick: BitgetWsTickerTick) => void;
	private readonly onError?: (error: Error) => void;
	private readonly url: string;
	private readonly heartbeatIntervalMs: number;
	private readonly initialReconnectDelayMs: number;
	private readonly maxReconnectDelayMs: number;

	private ws: NativeWebSocket | null = null;
	private closed = false;
	private reconnectAttempts = 0;
	private heartbeatController: AbortController | null = null;
	private reconnectController: AbortController | null = null;

	constructor(options: BitgetTickerStreamOptions) {
		this.instType = options.instType;
		this.activeSymbols = new Set(options.symbols.filter((s) => s.trim().length > 0));
		this.onTick = options.onTick;
		this.onError = options.onError;
		this.url = options.url ?? BITGET_V3_PUBLIC_WS_URL;
		this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
		this.initialReconnectDelayMs =
			options.initialReconnectDelayMs ?? DEFAULT_INITIAL_RECONNECT_DELAY_MS;
		this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS;
	}

	start(): void {
		if (this.closed || this.activeSymbols.size === 0 || this.ws !== null) {
			return;
		}
		this.connect();
	}

	unsubscribe(symbols: readonly string[]): void {
		const removed: string[] = [];
		for (const symbol of symbols) {
			if (this.activeSymbols.delete(symbol)) {
				removed.push(symbol);
			}
		}

		if (removed.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
			this.sendSubscription('unsubscribe', removed);
		}
	}

	close(): void {
		this.closed = true;
		this.stopHeartbeat();
		this.stopReconnect();

		if (this.ws) {
			const socket = this.ws;
			this.ws = null;
			if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
				socket.close();
			}
		}
	}

	private connect(): void {
		if (this.closed || this.activeSymbols.size === 0) {
			return;
		}

		const socket = new WebSocket(this.url);
		this.ws = socket;

		socket.addEventListener('open', () => {
			if (this.closed || this.ws !== socket) {
				socket.close();
				return;
			}
			this.reconnectAttempts = 0;
			const symbols = Array.from(this.activeSymbols);
			if (symbols.length > 0) {
				this.sendSubscription('subscribe', symbols);
			}
			this.startHeartbeat(socket);
		});

		socket.addEventListener('message', (event) => {
			if (this.closed || this.ws !== socket) {
				return;
			}
			this.handleMessage(event.data);
		});

		socket.addEventListener('error', (event) => {
			if (this.closed || !this.onError) {
				return;
			}
			const detail =
				typeof event === 'object' && event !== null && 'message' in event
					? String((event as { message?: unknown }).message ?? '')
					: '';
			this.onError(
				new Error(
					detail ? `Bitget WebSocket error: ${detail}` : 'Bitget WebSocket connection error',
				),
			);
		});

		socket.addEventListener('close', () => {
			if (this.ws === socket) {
				this.ws = null;
			}
			this.stopHeartbeat();

			if (!this.closed && this.activeSymbols.size > 0) {
				this.scheduleReconnect();
			}
		});
	}

	private sendSubscription(op: 'subscribe' | 'unsubscribe', symbols: readonly string[]): void {
		if (!this.ws || this.ws.readyState !== WebSocket.OPEN || symbols.length === 0) {
			return;
		}

		const payload = {
			op,
			args: symbols.map((symbol) => ({
				instType: this.instType,
				topic: 'ticker',
				symbol,
			})),
		};

		this.ws.send(JSON.stringify(payload));
	}

	private handleMessage(rawData: unknown): void {
		const text = typeof rawData === 'string' ? rawData : String(rawData ?? '');
		if (text.trim() === 'pong') {
			return;
		}

		let parsed: RawWsTickerMessage;
		try {
			parsed = JSON.parse(text) as RawWsTickerMessage;
		} catch {
			return;
		}

		if (parsed.arg?.topic !== 'ticker' || !Array.isArray(parsed.data)) {
			return;
		}

		const instType = parsed.arg.instType ?? this.instType;
		const fallbackSymbol = parsed.arg.symbol;

		for (const item of parsed.data) {
			const symbol = item.symbol ?? fallbackSymbol;
			const lastPrice = Number(item.lastPrice);
			if (!symbol || !Number.isFinite(lastPrice)) {
				continue;
			}

			const rawTs = item.ts ?? parsed.ts;
			const parsedTs = rawTs !== undefined && rawTs !== '' ? Number(rawTs) : Number.NaN;
			const timestamp = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();

			this.onTick({
				instType,
				symbol,
				lastPrice,
				timestamp,
			});
		}
	}

	private startHeartbeat(socket: NativeWebSocket): void {
		this.stopHeartbeat();
		const controller = new AbortController();
		this.heartbeatController = controller;
		const { signal } = controller;

		void (async () => {
			while (!signal.aborted && !this.closed && this.ws === socket) {
				try {
					await sleep(this.heartbeatIntervalMs, signal);
				} catch {
					return;
				}
				if (signal.aborted || this.closed || this.ws !== socket) {
					return;
				}
				if (socket.readyState === WebSocket.OPEN) {
					socket.send('ping');
				}
			}
		})();
	}

	private stopHeartbeat(): void {
		if (this.heartbeatController) {
			this.heartbeatController.abort();
			this.heartbeatController = null;
		}
	}

	private scheduleReconnect(): void {
		this.stopReconnect();
		const delayMs = Math.min(
			this.initialReconnectDelayMs * Math.pow(2, this.reconnectAttempts),
			this.maxReconnectDelayMs,
		);
		this.reconnectAttempts += 1;

		const controller = new AbortController();
		this.reconnectController = controller;
		const { signal } = controller;

		void (async () => {
			try {
				await sleep(delayMs, signal);
			} catch {
				return;
			}
			if (!signal.aborted && !this.closed && this.activeSymbols.size > 0) {
				this.connect();
			}
		})();
	}

	private stopReconnect(): void {
		if (this.reconnectController) {
			this.reconnectController.abort();
			this.reconnectController = null;
		}
	}
}

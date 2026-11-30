import type { BitgetCategory, MarketKey } from '../config/markets';
import { formatTimestampInTimezone } from './timezone';

export const MAX_PRICE_ALERT_RULES = 20;

export const MIN_COOLDOWN_SECONDS = 1;

export type PriceAlertCondition = 'above' | 'below';

export type PriceAlertTriggerMode = 'crossing' | 'once';

export interface PriceAlertRule {
	id: string;
	enabled: boolean;
	symbol: string;
	condition: PriceAlertCondition;
	targetPrice: number;
	triggerMode: PriceAlertTriggerMode;
	cooldownSeconds: number;
}

export interface PriceAlertEvent {
	ruleId: string;
	symbol: string;
	category: BitgetCategory;
	market: MarketKey;
	condition: PriceAlertCondition;
	targetPrice: number;
	price: number;
	triggerMode: PriceAlertTriggerMode;
	timestamp: number;
	timestampIso: string;
	timestampWorkflow: string;
}

export interface EvaluateTickMeta {
	category: BitgetCategory;
	market: MarketKey;
	timezone: string;
}

export interface EvaluateTickResult {
	events: PriceAlertEvent[];
	unsubscribedSymbols: string[];
	allRulesCompleted: boolean;
}

interface RuleState {
	rule: PriceAlertRule;
	lastPrice: number | null;
	lastTriggeredAtMs: number | null;
	firedOnce: boolean;
}

export class PriceAlertEvaluator {
	private readonly states: RuleState[];

	constructor(rules: readonly PriceAlertRule[]) {
		this.states = rules
			.filter((rule) => rule.enabled)
			.map((rule) => ({
				rule,
				lastPrice: null,
				lastTriggeredAtMs: null,
				firedOnce: false,
			}));
	}

	getActiveSymbols(): string[] {
		const symbols = new Set<string>();
		for (const state of this.states) {
			if (!state.firedOnce) {
				symbols.add(state.rule.symbol);
			}
		}
		return Array.from(symbols);
	}

	evaluateTick(
		symbol: string,
		price: number,
		timestampMs: number,
		meta: EvaluateTickMeta,
	): EvaluateTickResult {
		if (!Number.isFinite(price) || !Number.isFinite(timestampMs)) {
			return {
				events: [],
				unsubscribedSymbols: [],
				allRulesCompleted: this.areAllRulesCompleted(),
			};
		}

		const matchingStates = this.states.filter((state) => state.rule.symbol === symbol);
		const hadActiveRule = matchingStates.some((state) => !state.firedOnce);
		const events: PriceAlertEvent[] = [];

		for (const state of matchingStates) {
			const { rule } = state;
			const previousPrice = state.lastPrice;

			if (rule.triggerMode === 'once') {
				if (!state.firedOnce) {
					const matched =
						(rule.condition === 'above' && price >= rule.targetPrice) ||
						(rule.condition === 'below' && price <= rule.targetPrice);

					if (matched) {
						state.firedOnce = true;
						state.lastTriggeredAtMs = timestampMs;
						events.push({
							ruleId: rule.id,
							symbol,
							category: meta.category,
							market: meta.market,
							condition: rule.condition,
							targetPrice: rule.targetPrice,
							price,
							triggerMode: rule.triggerMode,
							timestamp: timestampMs,
							timestampIso: new Date(timestampMs).toISOString(),
							timestampWorkflow: formatTimestampInTimezone(timestampMs, meta.timezone),
						});
					}
				}
			} else if (previousPrice !== null) {
				const crossed =
					(rule.condition === 'above' &&
						previousPrice < rule.targetPrice &&
						price >= rule.targetPrice) ||
					(rule.condition === 'below' &&
						previousPrice > rule.targetPrice &&
						price <= rule.targetPrice);

				const cooldownMs = rule.cooldownSeconds * 1000;
				const cooldownOk =
					state.lastTriggeredAtMs === null || timestampMs - state.lastTriggeredAtMs >= cooldownMs;

				if (crossed && cooldownOk) {
					state.lastTriggeredAtMs = timestampMs;
					events.push({
						ruleId: rule.id,
						symbol,
						category: meta.category,
						market: meta.market,
						condition: rule.condition,
						targetPrice: rule.targetPrice,
						price,
						triggerMode: rule.triggerMode,
						timestamp: timestampMs,
						timestampIso: new Date(timestampMs).toISOString(),
						timestampWorkflow: formatTimestampInTimezone(timestampMs, meta.timezone),
					});
				}
			}

			state.lastPrice = price;
		}

		const hasActiveRule = matchingStates.some((state) => !state.firedOnce);
		const unsubscribedSymbols = hadActiveRule && !hasActiveRule ? [symbol] : [];

		return {
			events,
			unsubscribedSymbols,
			allRulesCompleted: this.areAllRulesCompleted(),
		};
	}

	private areAllRulesCompleted(): boolean {
		return this.states.every((state) => state.firedOnce);
	}
}

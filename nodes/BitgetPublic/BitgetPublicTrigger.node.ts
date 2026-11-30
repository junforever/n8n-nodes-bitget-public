import type {
	IDataObject,
	INodeType,
	INodeTypeDescription,
	ITriggerFunctions,
	ITriggerResponse,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	getMarketConfig,
	MARKET_OPTIONS,
	resolveBitgetCategory,
	type BitgetCategory,
	type MarketConfig,
	type MarketKey,
	type ProductType,
	type QuoteCoin,
} from './config/markets';
import { loadOptions } from './methods/loadOptions';
import { BitgetTickerStream, categoryToWsInstType } from './transport/bitgetWs';
import {
	MAX_PRICE_ALERT_RULES,
	MIN_COOLDOWN_SECONDS,
	PriceAlertEvaluator,
	type PriceAlertCondition,
	type PriceAlertRule,
	type PriceAlertTriggerMode,
} from './utils/priceAlerts';

interface RawAlertRule {
	enabled?: boolean;
	symbol?: string;
	condition?: PriceAlertCondition;
	targetPrice?: number;
	triggerMode?: PriceAlertTriggerMode;
	cooldownSeconds?: number;
}

export class BitgetPublicTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bitget Public Trigger',
		name: 'bitgetPublicTrigger',
		icon: { light: 'file:bitget.svg', dark: 'file:bitget.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle:
			'={{$parameter["productType"] ? $parameter["productType"] + " (" + $parameter["quoteCoin"] + ")" : "Price Alerts"}}',
		description:
			'Triggers a workflow in real time when Bitget public prices match configured alert rules',
		defaults: {
			name: 'Bitget Public Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		properties: [
			{
				displayName: 'Market',
				name: 'market',
				type: 'options',
				noDataExpression: true,
				options: MARKET_OPTIONS,
				default: 'crypto',
				description: 'Market to monitor',
			},
			{
				displayName: 'Product Type Name or ID',
				name: 'productType',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getProductTypes',
					loadOptionsDependsOn: ['market'],
				},
				default: '',
				required: true,
				description:
					'Spot or Futures market to monitor. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Quote Currency Name or ID',
				name: 'quoteCoin',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getQuoteCoins',
					loadOptionsDependsOn: ['market', 'productType'],
				},
				default: '',
				required: true,
				description:
					'Quote currency for the trading pairs. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Price Alerts',
				name: 'alerts',
				type: 'fixedCollection',
				typeOptions: {
					multipleValues: true,
				},
				placeholder: 'Add Price Alert',
				default: {},
				description:
					'Configure up to 20 real-time price alert rules monitored over a single Bitget WebSocket connection',
				options: [
					{
						name: 'alertValues',
						displayName: 'Alert',
						// eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
						values: [
							{
								displayName: 'Asset Name or ID',
								name: 'symbol',
								type: 'options',
								typeOptions: {
									loadOptionsMethod: 'getAssets',
									loadOptionsDependsOn: ['market', 'productType', 'quoteCoin'],
								},
								default: '',
								required: true,
								description:
									'Asset to monitor. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
							},
							{
								displayName: 'Condition',
								name: 'condition',
								type: 'options',
								options: [
									{
										name: 'Crosses Above (>=)',
										value: 'above',
									},
									{
										name: 'Crosses Below (<=)',
										value: 'below',
									},
								],
								default: 'above',
								description: 'Price condition that triggers the alert',
							},
							{
								displayName: 'Target Price',
								name: 'targetPrice',
								type: 'number',
								typeOptions: {
									numberPrecision: 8,
								},
								default: 0,
								required: true,
								description: 'Target price threshold for the alert',
							},
							{
								displayName: 'Trigger Mode',
								name: 'triggerMode',
								type: 'options',
								options: [
									{
										name: 'Crossing',
										value: 'crossing',
										description:
											'Trigger whenever the price crosses the target from the opposite side, respecting cooldown',
									},
									{
										name: 'Once',
										value: 'once',
										description:
											'Trigger a single time until the workflow is saved or reactivated',
									},
								],
								default: 'crossing',
								description: 'How the alert behaves after triggering',
							},
							{
								displayName: 'Cooldown (Seconds)',
								name: 'cooldownSeconds',
								type: 'number',
								typeOptions: {
									minValue: 1,
								},
								default: 60,
								displayOptions: {
									show: {
										triggerMode: ['crossing'],
									},
								},
								description:
									'Minimum number of seconds before this rule can trigger again (minimum 1 second)',
							},
							{
								displayName: 'Enabled',
								name: 'enabled',
								type: 'boolean',
								default: true,
								description: 'Whether this alert rule is active',
							},
						],
					},
				],
			},
		],
	};

	methods = {
		loadOptions,
	};

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const market = this.getNodeParameter('market') as MarketKey;
		const productType = this.getNodeParameter('productType') as ProductType;
		const quoteCoin = this.getNodeParameter('quoteCoin') as QuoteCoin;

		let marketConfig: MarketConfig;
		let category: BitgetCategory;

		try {
			marketConfig = getMarketConfig(market);
			category = resolveBitgetCategory(marketConfig.key, productType, quoteCoin);
		} catch (error) {
			throw new NodeOperationError(
				this.getNode(),
				error instanceof Error ? error.message : String(error),
				{
					description: 'Check the selected market, product type, and quote currency.',
				},
			);
		}

		const alertsParam = this.getNodeParameter('alerts', {}) as {
			alertValues?: RawAlertRule[];
		};
		const rawAlerts = Array.isArray(alertsParam?.alertValues) ? alertsParam.alertValues : [];

		if (rawAlerts.length > MAX_PRICE_ALERT_RULES) {
			throw new NodeOperationError(
				this.getNode(),
				`You configured ${rawAlerts.length} price alerts, but the maximum allowed is ${MAX_PRICE_ALERT_RULES} rules per trigger`,
				{
					description: `Reduce the number of price alert rules to ${MAX_PRICE_ALERT_RULES} or fewer.`,
				},
			);
		}

		const enabledRules: PriceAlertRule[] = [];

		for (let index = 0; index < rawAlerts.length; index++) {
			const raw = rawAlerts[index];
			const ruleNumber = index + 1;
			if (raw.enabled === false) {
				continue;
			}

			const symbol = String(raw.symbol ?? '').trim();
			if (!symbol) {
				throw new NodeOperationError(
					this.getNode(),
					`Price alert #${ruleNumber} is missing a valid 'Asset Name or ID'`,
					{
						description: 'Select an asset from the list or provide a valid Bitget symbol.',
					},
				);
			}

			const targetPrice = Number(raw.targetPrice);
			if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
				throw new NodeOperationError(
					this.getNode(),
					`Price alert #${ruleNumber} ('${symbol}') must have a 'Target Price' greater than 0`,
					{
						description: 'Enter a positive numeric target price for this alert rule.',
					},
				);
			}

			const condition: PriceAlertCondition = raw.condition === 'below' ? 'below' : 'above';
			const triggerMode: PriceAlertTriggerMode =
				raw.triggerMode === 'once' ? 'once' : 'crossing';

			const cooldownSeconds =
				triggerMode === 'crossing' ? Number(raw.cooldownSeconds ?? 60) : 0;
			if (
				triggerMode === 'crossing' &&
				(!Number.isFinite(cooldownSeconds) || cooldownSeconds < MIN_COOLDOWN_SECONDS)
			) {
				throw new NodeOperationError(
					this.getNode(),
					`Price alert #${ruleNumber} (${symbol}) has a cooldown below the minimum allowed of ${MIN_COOLDOWN_SECONDS} second`,
					{
						description: `Set 'Cooldown (Seconds)' to ${MIN_COOLDOWN_SECONDS} second or more.`,
					},
				);
			}

			enabledRules.push({
				id: `alert-${ruleNumber}`,
				enabled: true,
				symbol,
				condition,
				targetPrice,
				triggerMode,
				cooldownSeconds,
			});
		}

		if (enabledRules.length === 0) {
			throw new NodeOperationError(
				this.getNode(),
				'At least one enabled price alert rule is required',
				{
					description:
						'Add a price alert rule or enable an existing rule before activating this trigger.',
				},
			);
		}

		const timezone = this.getTimezone();
		const evaluator = new PriceAlertEvaluator(enabledRules);
		const instType = categoryToWsInstType(category);

		const stream = new BitgetTickerStream({
			instType,
			symbols: evaluator.getActiveSymbols(),
			onTick: (tick) => {
				const result = evaluator.evaluateTick(tick.symbol, tick.lastPrice, tick.timestamp, {
					category,
					market: marketConfig.key,
					timezone,
				});

				for (const event of result.events) {
					this.emit([this.helpers.returnJsonArray(event as unknown as IDataObject)]);
				}

				if (result.unsubscribedSymbols.length > 0) {
					stream.unsubscribe(result.unsubscribedSymbols);
				}

				if (result.allRulesCompleted) {
					stream.close();
				}
			},
		});

		stream.start();

		return {
			closeFunction: async () => {
				stream.close();
			},
		};
	}
}

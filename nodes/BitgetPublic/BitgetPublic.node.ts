import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import * as market from './actions/market';
import { router } from './actions/router';
import { loadOptions } from './methods/loadOptions';

export class BitgetPublic implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bitget Public',
		name: 'bitgetPublic',
		icon: { light: 'file:bitget.svg', dark: 'file:bitget.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Read public market data from Bitget API v3',
		defaults: {
			name: 'Bitget Public',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Market',
						value: 'market',
					},
				],
				default: 'market',
			},
			...market.description,
		],
	};

	methods = {
		loadOptions,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return router.call(this);
	}
}

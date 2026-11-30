import type { IExecuteFunctions, INodeExecutionData, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import * as market from './market';

const resourceHandlers: Record<string, Record<string, market.MarketOperationHandler>> = {
	market: market.operations,
};

export async function router(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
	const items = this.getInputData();
	const returnData: INodeExecutionData[] = [];

	for (let i = 0; i < items.length; i++) {
		try {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;

			const operations = resourceHandlers[resource];
			if (!operations) {
				throw new NodeOperationError(
					this.getNode(),
					`The resource '${resource}' is not supported`,
					{ itemIndex: i },
				);
			}

			const executeOperation = operations[operation];
			if (!executeOperation) {
				throw new NodeOperationError(
					this.getNode(),
					`The operation '${operation}' is not supported for resource '${resource}'`,
					{ itemIndex: i },
				);
			}

			const responseData = await executeOperation.call(this, i);
			const executionData = this.helpers.constructExecutionMetaData(responseData, {
				itemData: { item: i },
			});
			returnData.push(...executionData);
		} catch (error) {
			if (this.continueOnFail()) {
				returnData.push({
					json: {
						error: error instanceof Error ? error.message : String(error),
					},
					pairedItem: { item: i },
				});
				continue;
			}

			if (error instanceof NodeApiError) {
				throw new NodeApiError(this.getNode(), error as unknown as JsonObject, {
					message: error.message,
					description: error.description ?? undefined,
					httpCode: error.httpCode ?? undefined,
					itemIndex: i,
				});
			}

			if (error instanceof NodeOperationError) {
				throw new NodeOperationError(this.getNode(), error, {
					message: error.message,
					description: error.description ?? undefined,
					itemIndex: i,
				});
			}

			throw new NodeOperationError(
				this.getNode(),
				error instanceof Error ? error : String(error),
				{ itemIndex: i },
			);
		}
	}

	return [returnData];
}

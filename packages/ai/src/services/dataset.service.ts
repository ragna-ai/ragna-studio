import type { Dataset, DatasetColumn, DatasetOrigin } from '@repo/database';
import { createDataset } from '@repo/database';

export interface CreateDatasetForAgentInput {
  userId: string;
  workspaceId: string;
  name: string;
  description?: string;
  columns: DatasetColumn[];
  origin: DatasetOrigin;
}

export async function createDatasetForAgent({
  userId,
  workspaceId,
  name,
  description,
  columns,
  origin,
}: CreateDatasetForAgentInput): Promise<Dataset> {
  return createDataset({ userId, workspaceId, name, description, columns, origin });
}

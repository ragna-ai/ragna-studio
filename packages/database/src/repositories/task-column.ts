import { and, eq } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { db } from '../db';
import type { TaskStatus } from '../schema';
import { task } from '../schema';
import { byteOrderDesc } from '../utils/sort-order';

export type TaskTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** One key past the column's last row. */
export async function sortOrderAtBottomOfColumn(
  tx: TaskTransaction,
  { workspaceId, status }: { workspaceId: string; status: TaskStatus },
): Promise<string> {
  const [lastTask] = await tx
    .select({ sortOrder: task.sortOrder })
    .from(task)
    .where(and(eq(task.workspaceId, workspaceId), eq(task.status, status)))
    .orderBy(byteOrderDesc(task.sortOrder))
    .limit(1);

  return generateKeyBetween(lastTask?.sortOrder ?? null, null);
}

/** Agent runs pass `onlyFromStatus` so they never override a status the user chose. */
export async function moveTaskToBottomOfColumn(
  tx: TaskTransaction,
  {
    workspaceId,
    taskId,
    status,
    onlyFromStatus,
  }: { workspaceId: string; taskId: string; status: TaskStatus; onlyFromStatus?: TaskStatus },
): Promise<void> {
  const sortOrder = await sortOrderAtBottomOfColumn(tx, { workspaceId, status });
  await tx
    .update(task)
    .set({ status, sortOrder })
    .where(
      and(
        eq(task.id, taskId),
        eq(task.workspaceId, workspaceId),
        onlyFromStatus ? eq(task.status, onlyFromStatus) : undefined,
      ),
    );
}

import type { GraphDeltaMessage } from './graph.types';

/** `removed` and partial `upserted` entries need a live GET. */
export type GraphAggregatedChange =
  | { type: 'upserted'; messageId: string; message: GraphDeltaMessage }
  | { type: 'removed'; messageId: string };

export function aggregateDeltaPage(
  page: GraphDeltaMessage[],
  changes: Map<string, GraphAggregatedChange>,
): void {
  for (const item of page) {
    if (!item.id) continue;
    changes.set(
      item.id,
      item['@removed']
        ? { type: 'removed', messageId: item.id }
        : { type: 'upserted', messageId: item.id, message: item },
    );
  }
}

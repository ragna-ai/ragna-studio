import { FOREIGN_REFERENCE_RESOURCE_LABEL, getForeignReferenceResource } from '@repo/database';
import { NotFoundException } from '../exceptions';

/** Cross-workspace references become a 404. */
export function throwIfForeignReference(error: unknown): void {
  const resource = getForeignReferenceResource(error);
  if (resource === null) {
    return;
  }
  throw new NotFoundException(`${FOREIGN_REFERENCE_RESOURCE_LABEL[resource]} not found`);
}

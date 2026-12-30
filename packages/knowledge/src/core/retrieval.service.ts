import { listAuthorizedKnowledgeFiles, listReadyKnowledgeFileIds } from '@repo/database';
import { getKnowledgeEngine } from '../engine/knowledge-engine-registry';
import type { KnowledgeEngine, KnowledgePassage } from '../engine/knowledge-engine.types';

const RETRIEVE_LIMIT = 8;
const LONGEST_OVERLAP_CHARS = 1_000;
const SHORTEST_OVERLAP_CHARS = 20;
const PASSAGE_SEPARATOR = '\n\n';

/** Narrowed to pinned files when given. */
export interface KnowledgeScope {
  workspaceId: string;
  knowledgeBaseIds: string[];
  /** Approved files of an unattended run. Absent for live use. */
  fileIds?: string[];
}

export interface KnowledgeSearchPassage extends KnowledgePassage {
  fileName: string;
}

export interface RetrieveKnowledgeInput {
  scope: KnowledgeScope;
  query: string;
  engine?: KnowledgeEngine;
}

export interface ReadKnowledgePassagesInput {
  scope: KnowledgeScope;
  fileId: string;
  position: number;
  before: number;
  after: number;
  engine?: KnowledgeEngine;
}

export async function retrieveKnowledge({
  scope,
  query,
  engine = getKnowledgeEngine(scope.workspaceId),
}: RetrieveKnowledgeInput): Promise<KnowledgeSearchPassage[]> {
  const readyFileIds = await listReadyKnowledgeFileIds({
    workspaceId: scope.workspaceId,
    knowledgeBaseIds: scope.knowledgeBaseIds,
    pinnedFileIds: scope.fileIds,
  });
  if (readyFileIds.length === 0) return [];

  const passages = await engine.retrieve({
    workspaceId: scope.workspaceId,
    knowledgeBaseIds: scope.knowledgeBaseIds,
    fileIds: readyFileIds,
    query,
    limit: RETRIEVE_LIMIT,
  });
  const authorized = await authorizePassages(scope, passages);
  return mergeNeighbouringPassages(authorized);
}

/** None for a file outside the scope or not ready. */
export async function readKnowledgePassages({
  scope,
  fileId,
  position,
  before,
  after,
  engine = getKnowledgeEngine(scope.workspaceId),
}: ReadKnowledgePassagesInput): Promise<KnowledgeSearchPassage[]> {
  if (scope.fileIds && !scope.fileIds.includes(fileId)) return [];

  const passages = await engine.readPassages({
    workspaceId: scope.workspaceId,
    knowledgeBaseIds: scope.knowledgeBaseIds,
    fileId,
    position,
    before,
    after,
  });
  const authorized = await authorizePassages(scope, passages);
  return mergeNeighbouringPassages(authorized);
}

/** The authorization check: ready, in scope and in the workspace. */
async function authorizePassages(
  scope: KnowledgeScope,
  passages: KnowledgePassage[],
): Promise<KnowledgeSearchPassage[]> {
  const candidateFileIds = [...new Set(passages.map((passage) => passage.fileId))];
  const files = await listAuthorizedKnowledgeFiles({
    workspaceId: scope.workspaceId,
    knowledgeBaseIds: scope.knowledgeBaseIds,
    pinnedFileIds: scope.fileIds,
    candidateFileIds,
  });
  const fileNameById = new Map(files.map((file) => [file.id, file.name]));

  return passages.flatMap((passage) => {
    const fileName = fileNameById.get(passage.fileId);
    return fileName === undefined ? [] : [{ ...passage, fileName }];
  });
}

/** Files keep the rank of their best passage, passages keep document order. */
function mergeNeighbouringPassages(passages: KnowledgeSearchPassage[]): KnowledgeSearchPassage[] {
  const passagesByFile = new Map<string, KnowledgeSearchPassage[]>();
  for (const passage of passages) {
    const filePassages = passagesByFile.get(passage.fileId) ?? [];
    filePassages.push(passage);
    passagesByFile.set(passage.fileId, filePassages);
  }

  return [...passagesByFile.values()].flatMap((filePassages) => {
    const ordered = filePassages.toSorted((a, b) => a.position - b.position);
    const merged: MergedPassage[] = [];
    for (const passage of ordered) {
      const last = merged.at(-1);
      if (last && passage.position === last.lastPosition + 1) appendPassage(last, passage);
      else if (last?.lastPosition !== passage.position) merged.push(startMergedPassage(passage));
    }
    return merged.map(({ lastPosition: _lastPosition, ...passage }) => passage);
  });
}

interface MergedPassage extends KnowledgeSearchPassage {
  lastPosition: number;
}

function startMergedPassage(passage: KnowledgeSearchPassage): MergedPassage {
  return { ...passage, lastPosition: passage.position };
}

function appendPassage(merged: MergedPassage, next: KnowledgeSearchPassage): void {
  const rest = withoutOverlap(merged.content, next.content);
  if (rest !== '') merged.content = `${merged.content}${PASSAGE_SEPARATOR}${rest}`;
  merged.lastPosition = next.position;
}

function normaliseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Engines overlap differently, so compare normalised whitespace and ignore short matches. */
function withoutOverlap(previous: string, next: string): string {
  const previousText = normaliseWhitespace(previous);
  const nextText = normaliseWhitespace(next);
  const longest = Math.min(previousText.length, nextText.length, LONGEST_OVERLAP_CHARS);

  for (let length = longest; length >= SHORTEST_OVERLAP_CHARS; length--) {
    if (previousText.endsWith(nextText.slice(0, length))) {
      return next.slice(endOfNormalisedPrefix(next, length)).trim();
    }
  }
  return next;
}

function endOfNormalisedPrefix(text: string, length: number): number {
  let counted = 0;
  let afterSpace = true;
  for (let index = 0; index < text.length; index++) {
    const isSpace = /\s/.test(text.charAt(index));
    if (isSpace && afterSpace) continue;
    counted++;
    afterSpace = isSpace;
    if (counted === length) return index + 1;
  }
  return text.length;
}

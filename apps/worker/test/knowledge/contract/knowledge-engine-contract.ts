import type { KnowledgeEngine, KnowledgePassage } from '@repo/knowledge';
import { beforeEach, describe, expect, test } from 'bun:test';

export interface ContractScope {
  workspaceId: string;
  knowledgeBaseId: string;
}

/** What a suite run needs from the engine under test. The ids must exist wherever the engine keeps references. */
export interface KnowledgeEngineContractHarness {
  createEngine(): KnowledgeEngine;
  reset(): Promise<void>;
  /** A knowledge base in a new workspace, or in the given one. */
  createScope(workspaceId?: string): Promise<ContractScope>;
  createFileId(scope: ContractScope): Promise<string>;
}

interface IngestedFile {
  fileId: string;
}

const RESULT_LIMIT = 8;
const FILLER_PARAGRAPH =
  'This paragraph describes routine office procedures such as booking rooms and ordering supplies for the team.';

function longDocument(paragraphCount: number): string {
  const paragraphs = Array.from(
    { length: paragraphCount },
    (_, index) => `Paragraph ${index}. ${FILLER_PARAGRAPH.repeat(10)}`,
  );
  return `# Handbook\n${paragraphs.join('\n\n')}`;
}

export function describeKnowledgeEngineContract(
  engineName: string,
  harness: KnowledgeEngineContractHarness,
): void {
  describe(`knowledge engine contract: ${engineName}`, () => {
    let engine: KnowledgeEngine;
    let scope: ContractScope;

    beforeEach(async () => {
      await harness.reset();
      engine = harness.createEngine();
      scope = await harness.createScope();
    });

    async function ingest(
      text: string,
      options: { scope?: ContractScope; fileId?: string } = {},
    ): Promise<IngestedFile> {
      const inScope = options.scope ?? scope;
      const fileId = options.fileId ?? (await harness.createFileId(inScope));
      const progress = await engine.startIngest({
        workspaceId: inScope.workspaceId,
        knowledgeBaseId: inScope.knowledgeBaseId,
        fileId,
        name: `${fileId}.md`,
        mimeType: 'text/markdown',
        readFile: async () => Buffer.from(text, 'utf8'),
        readText: async () => text,
      });
      expect(progress).toEqual({ state: 'done', engineRef: expect.any(String) });
      return { fileId };
    }

    function search(
      query: string,
      options: { knowledgeBaseIds?: string[]; fileIds?: string[] } = {},
    ): Promise<KnowledgePassage[]> {
      return engine.retrieve({
        workspaceId: scope.workspaceId,
        knowledgeBaseIds: options.knowledgeBaseIds ?? [scope.knowledgeBaseId],
        fileIds: options.fileIds,
        query,
        limit: RESULT_LIMIT,
      });
    }

    test('ingesting the same file twice replaces it', async () => {
      const { fileId } = await ingest('# Rules\nThe lunch break lasts thirty minutes.');
      await ingest('# Rules\nThe lunch break lasts thirty minutes.', { fileId });

      const files = await engine.listIndexedFiles(scope.knowledgeBaseId);
      const passages = await search('lunch break');

      expect(files).toEqual([{ fileId, engineRef: expect.any(String) }]);
      expect(passages).toHaveLength(1);
    });

    test('removing a file that was never ingested succeeds', async () => {
      await expect(engine.removeFile('missing-file-ref')).resolves.toBeUndefined();
    });

    test('a removed file is no longer listed or found', async () => {
      const { fileId } = await ingest('The warehouse closes at nine.');
      const [indexed] = await engine.listIndexedFiles(scope.knowledgeBaseId);

      await engine.removeFile(indexed?.engineRef ?? '');

      expect(await engine.listIndexedFiles(scope.knowledgeBaseId)).toEqual([]);
      expect(await search('warehouse closes')).toEqual([]);
      expect(fileId).toBe(indexed?.fileId ?? '');
    });

    test('finds a product code among similar passages', async () => {
      await ingest(longDocument(6));
      await ingest('# Catalogue\nPart ZX-4471-B is the left bracket for the model 9 drill.');
      await ingest('# Catalogue\nPart QW-9902-C is the right bracket for the model 9 drill.');

      const passages = await search('ZX-4471-B');

      expect(passages[0]?.content).toContain('ZX-4471-B');
    });

    test('passages carry the heading path of their section', async () => {
      await ingest('# Leave\n## Sick leave\nReport illness before nine in the morning.');

      const [passage] = await search('report illness');

      expect(passage?.headingPath).toEqual(['Leave', 'Sick leave']);
      expect(passage?.content).not.toContain('Sick leave');
    });

    test('passages of a file without headings have an empty heading path', async () => {
      await ingest('Report illness before nine in the morning.');

      const [passage] = await search('report illness');

      expect(passage?.headingPath).toEqual([]);
    });

    test('reads the passages around a position in reading order', async () => {
      const { fileId } = await ingest(longDocument(12));
      const [hit] = await search('Paragraph 6');
      expect(hit).toBeDefined();
      const position = (hit?.position ?? 0) + 1;

      const neighbours = await engine.readPassages({
        workspaceId: scope.workspaceId,
        knowledgeBaseIds: [scope.knowledgeBaseId],
        fileId,
        position,
        before: 1,
        after: 2,
      });

      expect(neighbours.map((passage) => passage.position)).toEqual([
        position - 1,
        position,
        position + 1,
        position + 2,
      ]);
      expect(new Set(neighbours.map((passage) => passage.fileId))).toEqual(new Set([fileId]));
    });

    test('reads at most three passages on each side', async () => {
      const { fileId } = await ingest(longDocument(30));

      const neighbours = await engine.readPassages({
        workspaceId: scope.workspaceId,
        knowledgeBaseIds: [scope.knowledgeBaseId],
        fileId,
        position: 10,
        before: 50,
        after: 50,
      });

      expect(neighbours.map((passage) => passage.position)).toEqual([7, 8, 9, 10, 11, 12, 13]);
    });

    test('the knowledge base filter narrows results', async () => {
      const otherScope = await harness.createScope(scope.workspaceId);
      const first = await ingest('The canteen serves soup on Monday.');
      const second = await ingest('The canteen serves soup on Friday.', { scope: otherScope });

      const inFirst = await search('canteen soup', { knowledgeBaseIds: [scope.knowledgeBaseId] });
      const inSecond = await search('canteen soup', {
        knowledgeBaseIds: [otherScope.knowledgeBaseId],
      });
      const inBoth = await search('canteen soup', {
        knowledgeBaseIds: [scope.knowledgeBaseId, otherScope.knowledgeBaseId],
      });

      expect(inFirst.map((passage) => passage.fileId)).toEqual([first.fileId]);
      expect(inSecond.map((passage) => passage.fileId)).toEqual([second.fileId]);
      expect(new Set(inBoth.map((passage) => passage.fileId))).toEqual(
        new Set([first.fileId, second.fileId]),
      );
    });

    test('the file filter narrows results', async () => {
      const first = await ingest('The canteen serves soup on Monday.');
      await ingest('The canteen serves soup on Friday.');

      const passages = await search('canteen soup', { fileIds: [first.fileId] });

      expect(passages.map((passage) => passage.fileId)).toEqual([first.fileId]);
    });
  });
}

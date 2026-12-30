import { buildAgentInstructions, buildAgentToolset } from '@repo/ai';
import { approveAgent } from '@repo/database';
import type { KnowledgeEngine, KnowledgePassage } from '@repo/knowledge';
import { createInMemoryKnowledgeEngine } from '@repo/knowledge/testing';
import { truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { stubToolExecutionOptions } from '../stub-tool-execution-options';
import {
  addKnowledgeFile,
  deleteKnowledgeFile,
  SEARCH_MODE_TEXT,
  seedKnowledgeAgent,
  setKnowledgeFileStatus,
  threeSectionMarkdown,
} from './knowledge-fixtures';
import type { SeededKnowledgeAgent } from './knowledge-fixtures';

const resultSchema = z.strictObject({
  passages: z.array(
    z.strictObject({
      fileId: z.string(),
      fileName: z.string(),
      headingPath: z.array(z.string()),
      position: z.number(),
      content: z.string(),
    }),
  ),
  message: z.string().optional(),
  truncated: z.boolean(),
});

interface KnowledgeTools {
  searchKnowledge: (query: string) => Promise<z.infer<typeof resultSchema>>;
  readKnowledge: (
    fileId: string,
    position: number,
    before?: number,
    after?: number,
  ) => Promise<z.infer<typeof resultSchema>>;
  toolNames: string[];
  instructions: string;
}

/** The tools and prompt an agent run gets, with the pins an approved version would record. */
async function knowledgeToolsFor(
  agent: SeededKnowledgeAgent,
  engine: KnowledgeEngine,
  pinnedKnowledgeFileIds?: string[],
): Promise<KnowledgeTools> {
  const { instructions, knowledgeScope } = await buildAgentInstructions({
    agentId: agent.agentId,
    workspaceId: agent.workspaceId,
    toolIds: [],
    systemPrompt: 'Answer from the documents.',
    context: null,
    pinnedKnowledgeFileIds,
  });
  const tools = buildAgentToolset([], {
    userId: agent.userId,
    agentId: agent.agentId,
    workspaceId: agent.workspaceId,
    knowledgeScope,
    knowledgeEngine: engine,
  });
  const run = async (name: string, input: Record<string, unknown>) => {
    const execute = tools[name]?.execute;
    if (!execute) throw new Error(`${name} is not available`);
    return resultSchema.parse(await execute(input, stubToolExecutionOptions));
  };
  return {
    searchKnowledge: (query) => run('searchKnowledge', { query }),
    readKnowledge: (fileId, position, before = 0, after = 0) =>
      run('readKnowledge', { fileId, position, before, after }),
    toolNames: Object.keys(tools).sort(),
    instructions,
  };
}

/** The number of passages a search asks the engine for. */
const SEARCH_LIMIT = 8;

/** A document of sections that each repeat the topic, every one long enough to be its own passage. */
function manySectionsMarkdown(topic: string, sections: number): string {
  const filler = 'filler '.repeat(150).trim();
  return Array.from(
    { length: sections },
    (_, index) => `## Part ${index}\n\n${topic}. ${filler}.`,
  ).join('\n\n');
}

async function seedBigAgent() {
  const engine = createInMemoryKnowledgeEngine();
  const agent = await seedKnowledgeAgent();
  return { engine, agent };
}

describe('knowledge search and read tools', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('a small knowledge base is injected and gives no search tools', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({ agent, engine, name: 'tiny.md', markdown: '# Tiny\n\nHello.' });

    const tools = await knowledgeToolsFor(agent, engine);

    expect(tools.toolNames).toEqual([]);
    expect(tools.instructions).toContain('<document name="tiny.md">');
  });

  test('a large knowledge base gives search tools and a document index naming searchKnowledge', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'big.md',
      markdown: threeSectionMarkdown('Refunds'),
      extractedText: SEARCH_MODE_TEXT,
    });

    const tools = await knowledgeToolsFor(agent, engine);

    expect(tools.toolNames).toEqual(['readKnowledge', 'searchKnowledge']);
    expect(tools.instructions).toContain('searchKnowledge');
    expect(tools.instructions).toContain('- big.md');
  });

  test('a search returns passages with the document name and heading path', async () => {
    const { engine, agent } = await seedBigAgent();
    const fileId = await addKnowledgeFile({
      agent,
      engine,
      name: 'policy.md',
      markdown: threeSectionMarkdown('Refunds'),
      extractedText: SEARCH_MODE_TEXT,
    });
    const tools = await knowledgeToolsFor(agent, engine);

    const result = await tools.searchKnowledge('refunds detail');

    expect(result.passages).toHaveLength(1);
    expect(result.passages[0]).toMatchObject({
      fileId,
      fileName: 'policy.md',
      headingPath: ['Refunds', 'Second'],
    });
    expect(result.passages[0]?.content).toContain('Refunds detail');
  });

  test('a file that is still being processed gives no results and no error', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'ready.md',
      markdown: '# Ready\n\nUnrelated words.',
      extractedText: SEARCH_MODE_TEXT,
    });
    await addKnowledgeFile({
      agent,
      engine,
      name: 'processing.md',
      markdown: threeSectionMarkdown('Warranty'),
      status: 'ingesting',
    });
    const tools = await knowledgeToolsFor(agent, engine);

    const result = await tools.searchKnowledge('warranty detail');

    expect(result.passages).toEqual([]);
  });

  test('reading around a passage returns its neighbours from the same document', async () => {
    const { engine, agent } = await seedBigAgent();
    const fileId = await addKnowledgeFile({
      agent,
      engine,
      name: 'policy.md',
      markdown: threeSectionMarkdown('Refunds'),
      extractedText: SEARCH_MODE_TEXT,
    });
    const tools = await knowledgeToolsFor(agent, engine);
    const hit = (await tools.searchKnowledge('refunds detail')).passages[0];
    if (!hit) throw new Error('The search found nothing');

    const result = await tools.readKnowledge(fileId, hit.position, 1, 1);

    expect(result.passages.length).toBeGreaterThanOrEqual(1);
    expect(result.passages.every((passage) => passage.fileId === fileId)).toBe(true);
    expect(result.passages.map((passage) => passage.content).join('\n')).toContain('alpha');
    expect(result.passages.map((passage) => passage.content).join('\n')).toContain('charlie');
  });

  test('reading a document of another agent returns no passages and says it is not available', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'mine.md',
      markdown: '# Mine\n\nWords.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const other = await seedKnowledgeAgent();
    const foreignFileId = await addKnowledgeFile({
      agent: other,
      engine,
      name: 'secret.md',
      markdown: threeSectionMarkdown('Secret'),
    });
    const tools = await knowledgeToolsFor(agent, engine);

    const result = await tools.readKnowledge(foreignFileId, 0, 3, 3);

    expect(result.passages).toEqual([]);
    expect(result.message).toBe('That document is not available.');
  });

  test('search drops passages of another workspace and knowledge base even when the engine returns them', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'mine.md',
      markdown: '# Mine\n\nWords.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const other = await seedKnowledgeAgent();
    const foreignFileId = await addKnowledgeFile({
      agent: other,
      engine,
      name: 'secret.md',
      markdown: '# Secret\n\nLaunch code.',
    });
    const foreignPassage: KnowledgePassage = {
      fileId: foreignFileId,
      position: 0,
      content: 'Launch code.',
      headingPath: ['Secret'],
    };
    const leakyEngine: KnowledgeEngine = {
      ...engine,
      retrieve: async () => [foreignPassage],
      readPassages: async () => [foreignPassage],
    };
    const tools = await knowledgeToolsFor(agent, leakyEngine);

    expect((await tools.searchKnowledge('launch code')).passages).toEqual([]);
    expect((await tools.readKnowledge(foreignFileId, 0)).passages).toEqual([]);
  });

  test('search drops a passage of a file that is no longer ready', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'ready.md',
      markdown: '# Ready\n\nUnrelated words.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const fileId = await addKnowledgeFile({
      agent,
      engine,
      name: 'replaced.md',
      markdown: threeSectionMarkdown('Refunds'),
    });
    await setKnowledgeFileStatus(fileId, 'pending');
    const tools = await knowledgeToolsFor(agent, engine);

    const result = await tools.searchKnowledge('refunds detail');

    expect(result.passages).toEqual([]);
  });

  test.each(['pending', 'ingesting', 'failed'] as const)(
    'search still returns a ready file when a %s file has more matching passages than the limit',
    async (status) => {
      const { engine, agent } = await seedBigAgent();
      await addKnowledgeFile({
        agent,
        engine,
        name: 'ready.md',
        markdown: '# Ready\n\nThe warranty applies.',
        extractedText: SEARCH_MODE_TEXT,
      });
      await addKnowledgeFile({
        agent,
        engine,
        name: 'not-ready.md',
        markdown: manySectionsMarkdown('warranty terms', SEARCH_LIMIT + 2),
        status,
      });
      const tools = await knowledgeToolsFor(agent, engine);

      const result = await tools.searchKnowledge('warranty terms');

      expect(result.passages.map((passage) => passage.fileName)).toEqual(['ready.md']);
    },
  );

  test('a run whose pinned files are all not ready searches nothing', async () => {
    const { engine, agent } = await seedBigAgent();
    const pinnedId = await addKnowledgeFile({
      agent,
      engine,
      name: 'pinned.md',
      markdown: '# Pinned\n\nThe warranty terms.',
      extractedText: SEARCH_MODE_TEXT,
    });
    let retrieveCalls = 0;
    const countingEngine: KnowledgeEngine = {
      ...engine,
      retrieve: async (input) => {
        retrieveCalls++;
        return engine.retrieve(input);
      },
    };
    const run = await knowledgeToolsFor(agent, countingEngine, [pinnedId]);
    await setKnowledgeFileStatus(pinnedId, 'pending');

    const result = await run.searchKnowledge('warranty terms');

    expect(result.passages).toEqual([]);
    expect(retrieveCalls).toBe(0);
  });

  test('neighbouring passages of one document are merged without their repeated overlap', async () => {
    const sentences = Array.from({ length: 60 }, (_, n) => `Sentence ${n} about tides moves on.`);
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'long.md',
      markdown: `# Long\n\n${sentences.join(' ')}`,
      extractedText: SEARCH_MODE_TEXT,
    });
    const tools = await knowledgeToolsFor(agent, engine);

    const result = await tools.searchKnowledge('tides');

    expect(result.passages).toHaveLength(1);
    const content = result.passages[0]?.content ?? '';
    for (const sentence of sentences) {
      expect(content.split(sentence)).toHaveLength(2);
    }
  });
});

describe('merging adjacent passages from any engine', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function searchWithEnginePassages(contents: string[]): Promise<string[]> {
    const { engine, agent } = await seedBigAgent();
    const fileId = await addKnowledgeFile({
      agent,
      engine,
      name: 'doc.md',
      markdown: '# Doc\n\nWords.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const passages = contents.map((content, position): KnowledgePassage => ({
      fileId,
      position,
      content,
      headingPath: ['Doc'],
    }));
    const tools = await knowledgeToolsFor(agent, { ...engine, retrieve: async () => passages });
    return (await tools.searchKnowledge('anything')).passages.map((passage) => passage.content);
  }

  test('joins adjacent passages without overlap as they are', async () => {
    const contents = await searchWithEnginePassages([
      'Alpha one two three.',
      'Bravo four five six.',
    ]);

    expect(contents).toEqual(['Alpha one two three.\n\nBravo four five six.']);
  });

  test('drops an overlap that differs only in whitespace', async () => {
    const contents = await searchWithEnginePassages([
      'First part. The quick brown fox jumps over the lazy dog.',
      'The quick brown\nfox jumps   over the lazy dog.\nNext sentence here.',
    ]);

    expect(contents).toEqual([
      'First part. The quick brown fox jumps over the lazy dog.\n\nNext sentence here.',
    ]);
  });

  test('keeps passages that are not neighbours apart', async () => {
    const { engine, agent } = await seedBigAgent();
    const fileId = await addKnowledgeFile({
      agent,
      engine,
      name: 'doc.md',
      markdown: '# Doc\n\nWords.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const at = (position: number): KnowledgePassage => ({
      fileId,
      position,
      content: `Passage ${position}.`,
      headingPath: [],
    });
    const tools = await knowledgeToolsFor(agent, {
      ...engine,
      retrieve: async () => [at(5), at(1)],
    });

    const result = await tools.searchKnowledge('anything');

    expect(result.passages.map((passage) => passage.position)).toEqual([1, 5]);
  });
});

describe('approved runs and the knowledge they use', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function approvedVersionPins(agent: SeededKnowledgeAgent): Promise<string[]> {
    const approval = await approveAgent({
      agentId: agent.agentId,
      workspaceId: agent.workspaceId,
      userId: agent.userId,
    });
    if (approval.status !== 'approved') throw new Error(`Not approved: ${approval.status}`);
    return approval.version.knowledgeDocumentIds;
  }

  test('a run ignores a file added after approval while a live chat sees it', async () => {
    const { engine, agent } = await seedBigAgent();
    await addKnowledgeFile({
      agent,
      engine,
      name: 'approved.md',
      markdown: '# Approved\n\nShipping rules.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const pins = await approvedVersionPins(agent);
    await addKnowledgeFile({
      agent,
      engine,
      name: 'later.md',
      markdown: '# Later\n\nShipping rules for pallets.',
    });

    const run = await knowledgeToolsFor(agent, engine, pins);
    const liveChat = await knowledgeToolsFor(agent, engine);

    const runNames = (await run.searchKnowledge('shipping rules')).passages.map((p) => p.fileName);
    const chatNames = (await liveChat.searchKnowledge('shipping rules')).passages.map(
      (p) => p.fileName,
    );
    expect(runNames).toEqual(['approved.md']);
    expect(chatNames.toSorted()).toEqual(['approved.md', 'later.md']);
  });

  test('a run goes on without a pinned file that was deleted since approval', async () => {
    const { engine, agent } = await seedBigAgent();
    const keptId = await addKnowledgeFile({
      agent,
      engine,
      name: 'kept.md',
      markdown: '# Kept\n\nShipping rules.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const deletedId = await addKnowledgeFile({
      agent,
      engine,
      name: 'deleted.md',
      markdown: '# Deleted\n\nShipping rules too.',
    });
    const pins = await approvedVersionPins(agent);
    expect(pins.toSorted()).toEqual([keptId, deletedId].toSorted());
    await deleteKnowledgeFile(deletedId);

    const run = await knowledgeToolsFor(agent, engine, pins);
    const result = await run.searchKnowledge('shipping rules');

    expect(result.passages.map((passage) => passage.fileName)).toEqual(['kept.md']);
  });

  test('a version that recorded its files before the upgrade still runs with exactly those files', async () => {
    const { engine, agent } = await seedBigAgent();
    const recordedId = await addKnowledgeFile({
      agent,
      engine,
      name: 'recorded.md',
      markdown: '# Recorded\n\nWarranty terms.',
      extractedText: SEARCH_MODE_TEXT,
    });
    await addKnowledgeFile({
      agent,
      engine,
      name: 'unrecorded.md',
      markdown: '# Unrecorded\n\nWarranty terms too.',
    });

    const run = await knowledgeToolsFor(agent, engine, [recordedId]);
    const result = await run.searchKnowledge('warranty terms');

    expect(result.passages.map((passage) => passage.fileName)).toEqual(['recorded.md']);
  });

  test('a run reading a file outside its pins gets none', async () => {
    const { engine, agent } = await seedBigAgent();
    const pinnedId = await addKnowledgeFile({
      agent,
      engine,
      name: 'pinned.md',
      markdown: '# Pinned\n\nWords.',
      extractedText: SEARCH_MODE_TEXT,
    });
    const unpinnedId = await addKnowledgeFile({
      agent,
      engine,
      name: 'unpinned.md',
      markdown: '# Unpinned\n\nWords.',
    });

    const run = await knowledgeToolsFor(agent, engine, [pinnedId]);
    const result = await run.readKnowledge(unpinnedId, 0);

    expect(result.passages).toEqual([]);
    expect(result.message).toBe('That document is not available.');
  });

  test('inject mode with pins puts only the pinned files into the prompt', async () => {
    const { engine, agent } = await seedBigAgent();
    const pinnedId = await addKnowledgeFile({
      agent,
      engine,
      name: 'pinned.md',
      markdown: '# Pinned\n\nPinned words.',
    });
    await addKnowledgeFile({
      agent,
      engine,
      name: 'unpinned.md',
      markdown: '# Unpinned\n\nUnpinned words.',
    });

    const run = await knowledgeToolsFor(agent, engine, [pinnedId]);

    expect(run.instructions).toContain('<document name="pinned.md">');
    expect(run.instructions).not.toContain('unpinned.md');
    expect(run.toolNames).toEqual([]);
  });

  test('the pinned files alone decide between injecting and searching', async () => {
    const { engine, agent } = await seedBigAgent();
    const smallId = await addKnowledgeFile({
      agent,
      engine,
      name: 'small.md',
      markdown: '# Small\n\nWords.',
    });
    await addKnowledgeFile({
      agent,
      engine,
      name: 'huge.md',
      markdown: '# Huge\n\nWords.',
      extractedText: SEARCH_MODE_TEXT,
    });

    const run = await knowledgeToolsFor(agent, engine, [smallId]);

    expect(run.toolNames).toEqual([]);
    expect(run.instructions).toContain('<document name="small.md">');
  });
});

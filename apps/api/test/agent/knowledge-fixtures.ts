import { createAgent, db, sql } from '@repo/database';
import { knowledgeFile } from '@repo/database/schema';
import type { KnowledgeFileStatus } from '@repo/database/schema';
import type { KnowledgeEngine } from '@repo/knowledge';
import { seedAuthenticatedUser, seedTokenPricedAiModel } from '@repo/testing';

export interface SeededKnowledgeAgent {
  userId: string;
  workspaceId: string;
  agentId: string;
  knowledgeBaseId: string;
}

export async function seedKnowledgeAgent(): Promise<SeededKnowledgeAgent> {
  const { userId, workspaceId } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  const agent = await createAgent({
    userId,
    workspaceId,
    aiModelId,
    name: 'Librarian',
    systemPrompt: 'Answer from the documents.',
    toolGrants: [],
  });
  const link = await db.query.agentKnowledgeBase.findFirst({ where: { agentId: agent.id } });
  if (!link) throw new Error('The agent has no knowledge base');
  return { userId, workspaceId, agentId: agent.id, knowledgeBaseId: link.knowledgeBaseId };
}

export interface AddKnowledgeFileInput {
  agent: SeededKnowledgeAgent;
  engine: KnowledgeEngine;
  name: string;
  markdown: string;
  status?: KnowledgeFileStatus;
  /** What the prompt sees as the file's size. Defaults to the Markdown itself. */
  extractedText?: string;
}

/** A file row plus its passages in the engine, as ingestion leaves them. */
export async function addKnowledgeFile({
  agent,
  engine,
  name,
  markdown,
  status = 'ready',
  extractedText = markdown,
}: AddKnowledgeFileInput): Promise<string> {
  const [row] = await db
    .insert(knowledgeFile)
    .values({
      workspaceId: agent.workspaceId,
      knowledgeBaseId: agent.knowledgeBaseId,
      name,
      storageKey: `knowledge/${crypto.randomUUID()}`,
      mimeType: 'text/markdown',
      fileSize: markdown.length,
      status,
      extractedText,
    })
    .returning({ id: knowledgeFile.id });
  if (!row) throw new Error('Failed to seed the knowledge file');

  await engine.startIngest({
    workspaceId: agent.workspaceId,
    knowledgeBaseId: agent.knowledgeBaseId,
    fileId: row.id,
    name,
    mimeType: 'text/markdown',
    readFile: async () => Buffer.from(markdown),
    readText: async () => markdown,
  });
  return row.id;
}

export async function deleteKnowledgeFile(fileId: string): Promise<void> {
  await db.delete(knowledgeFile).where(sql`${knowledgeFile.id} = ${fileId}`);
}

export async function setKnowledgeFileStatus(
  fileId: string,
  status: KnowledgeFileStatus,
): Promise<void> {
  await db
    .update(knowledgeFile)
    .set({ status })
    .where(sql`${knowledgeFile.id} = ${fileId}`);
}

/** Enough text to push an agent past the threshold where documents are searched, not injected. */
export const SEARCH_MODE_TEXT = 'x'.repeat(31_000);

/** A document of three sections, each long enough to be its own passage. */
export function threeSectionMarkdown(topic: string): string {
  const filler = (word: string) => `${word} `.repeat(150).trim();
  return [
    `# ${topic}`,
    `## First\n\n${filler('alpha')}.`,
    `## Second\n\n${filler('bravo')}. The ${topic} detail.`,
    `## Third\n\n${filler('charlie')}.`,
  ].join('\n\n');
}

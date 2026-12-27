import { db, sql } from '@repo/database';
import {
  agentKnowledgeBase,
  knowledgeBase,
  knowledgeFile,
  type NewAgentKnowledgeBase,
} from '@repo/database/schema';
import { seedAuthenticatedUser, seedTokenPricedAiModel, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';

const createdAgentSchema = z.object({ agent: z.object({ id: z.string(), name: z.string() }) });

interface AgentSession {
  workspaceId: string;
  cookieHeader: string;
  aiModelId: string;
}

async function seedAgentSession(): Promise<AgentSession> {
  const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  return { workspaceId, cookieHeader, aiModelId };
}

async function createAgentThroughApi(session: AgentSession, name: string) {
  const response = await app.request(`/workspace/${session.workspaceId}/agent`, {
    method: 'POST',
    headers: { cookie: session.cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      aiModelId: session.aiModelId,
      systemPrompt: 'You are helpful.',
    }),
  });
  return createdAgentSchema.parse(await response.json()).agent;
}

async function linkAgentToKnowledgeBase(values: NewAgentKnowledgeBase): Promise<void> {
  await db.insert(agentKnowledgeBase).values(values);
}

function linksOfAgent(agentId: string) {
  return db
    .select()
    .from(agentKnowledgeBase)
    .where(sql`${agentKnowledgeBase.agentId} = ${agentId}`);
}

beforeEach(async () => {
  await truncateAllTables();
});

describe('an agent and its knowledge base', () => {
  test('creating an agent gives it exactly one knowledge base named after it', async () => {
    const session = await seedAgentSession();
    const agent = await createAgentThroughApi(session, 'Support bot');

    const links = await linksOfAgent(agent.id);
    expect(links).toHaveLength(1);
    const bases = await db.select().from(knowledgeBase);
    expect(bases).toHaveLength(1);
    expect(bases[0]).toMatchObject({
      id: links[0]?.knowledgeBaseId,
      workspaceId: session.workspaceId,
      name: 'Support bot',
    });
  });

  test('deleting the agent removes its knowledge base and files', async () => {
    const session = await seedAgentSession();
    const agent = await createAgentThroughApi(session, 'Temp');
    const [link] = await linksOfAgent(agent.id);
    await db.insert(knowledgeFile).values({
      workspaceId: session.workspaceId,
      knowledgeBaseId: link?.knowledgeBaseId ?? '',
      name: 'notes.txt',
      storageKey: 'key',
      mimeType: 'text/plain',
      fileSize: 5,
    });

    const response = await app.request(`/workspace/${session.workspaceId}/agent/${agent.id}`, {
      method: 'DELETE',
      headers: { cookie: session.cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    expect(await db.select().from(knowledgeBase)).toEqual([]);
    expect(await db.select().from(knowledgeFile)).toEqual([]);
    expect(await db.select().from(agentKnowledgeBase)).toEqual([]);
  });

  test('the database refuses a second knowledge base for the same agent', async () => {
    const session = await seedAgentSession();
    const agent = await createAgentThroughApi(session, 'Solo');
    const [extraBase] = await db
      .insert(knowledgeBase)
      .values({ workspaceId: session.workspaceId, name: 'Extra' })
      .returning();

    await expect(
      linkAgentToKnowledgeBase({
        workspaceId: session.workspaceId,
        agentId: agent.id,
        knowledgeBaseId: extraBase?.id ?? '',
      }),
    ).rejects.toThrow();
  });

  test('the database refuses a second agent on the same knowledge base', async () => {
    const session = await seedAgentSession();
    const first = await createAgentThroughApi(session, 'First');
    const second = await createAgentThroughApi(session, 'Second');
    const [firstLink] = await linksOfAgent(first.id);
    await db.delete(agentKnowledgeBase).where(sql`${agentKnowledgeBase.agentId} = ${second.id}`);

    await expect(
      linkAgentToKnowledgeBase({
        workspaceId: session.workspaceId,
        agentId: second.id,
        knowledgeBaseId: firstLink?.knowledgeBaseId ?? '',
      }),
    ).rejects.toThrow();
  });
});

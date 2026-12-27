import { db } from '@repo/database';
import {
  resetProviderMocks,
  seedAuthenticatedUser,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { app } from '../../src/app';
import {
  agentDetailResponseSchema,
  agentImageUploadResponseSchema,
  agentListResponseSchema,
  agentMemoryResponseSchema,
  agentResponseSchema,
} from './agent-schemas';
import {
  agentRoutes,
  createAgent as createLockableAgent,
  seedLockTeam,
} from './agent-lock-fixtures';

const ONE_PX_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

// Plain CRUD + memory endpoints for /workspace/:workspaceId/agent.
// Auth/authorization are covered
// exhaustively in test/auth/ and test/workspace/workspace-authorization.test.ts;
// this file only checks the agent feature's own behavior.

async function createAgent(
  cookieHeader: string,
  workspaceId: string,
  body: Record<string, unknown>,
) {
  const response = await app.request(`/workspace/${workspaceId}/agent`, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    agent: agentResponseSchema.parse(await response.json()).agent,
  };
}

describe('GET /workspace/:workspaceId/agent', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('rejects the request when no session cookie is sent', async () => {
    const { workspaceId } = await seedAuthenticatedUser();

    const response = await app.request(`/workspace/${workspaceId}/agent`);

    expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
  });

  test('starts empty for a new workspace', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();

    const response = await app.request(`/workspace/${workspaceId}/agent`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = agentListResponseSchema.parse(await response.json());
    expect(body.agents).toEqual([]);
    expect(body.meta.totalCount).toBe(0);
  });

  test('shows a created agent in the list', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Support bot',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });

    const response = await app.request(`/workspace/${workspaceId}/agent`, {
      headers: { cookie: cookieHeader },
    });
    const body = agentListResponseSchema.parse(await response.json());
    expect(body.agents.map((agent) => agent.id)).toEqual([created.id]);
  });
});

describe('GET /workspace/:workspaceId/agent with searchQuery', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function seedAgents(
    agents: { name: string; description?: string }[],
  ): Promise<{ workspaceId: string; cookieHeader: string }> {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    for (const agent of agents) {
      await createAgent(cookieHeader, workspaceId, {
        ...agent,
        aiModelId,
        systemPrompt: 'You are helpful.',
      });
    }
    return { workspaceId, cookieHeader };
  }

  async function searchAgents(
    workspaceId: string,
    cookieHeader: string,
    searchQuery: string,
    extraQuery = '',
  ) {
    const response = await app.request(
      `/workspace/${workspaceId}/agent?searchQuery=${encodeURIComponent(searchQuery)}${extraQuery}`,
      { headers: { cookie: cookieHeader } },
    );
    return { status: response.status, body: agentListResponseSchema.parse(await response.json()) };
  }

  test('finds agents by name, ignoring case', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([
      { name: 'Support bot' },
      { name: 'Sales helper' },
    ]);

    const { body } = await searchAgents(workspaceId, cookieHeader, 'SUPPORT');

    expect(body.agents.map((agent) => agent.name)).toEqual(['Support bot']);
  });

  test('finds agents by description', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([
      { name: 'Alpha', description: 'Answers invoice questions' },
      { name: 'Beta', description: 'Writes poems' },
    ]);

    const { body } = await searchAgents(workspaceId, cookieHeader, 'invoice');

    expect(body.agents.map((agent) => agent.name)).toEqual(['Alpha']);
  });

  test('requires every term to match the name or the description', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([
      { name: 'Alpha', description: 'Answers invoice questions' },
      { name: 'Alpha two', description: 'Writes poems' },
      { name: 'Gamma', description: 'Answers invoice questions' },
    ]);

    const { body } = await searchAgents(workspaceId, cookieHeader, 'alpha  invoice');

    expect(body.agents.map((agent) => agent.name)).toEqual(['Alpha']);
  });

  test('matches percent and underscore literally', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([
      { name: '100% sure' },
      { name: 'a_b' },
      { name: 'axb' },
      { name: 'plain' },
    ]);

    const percent = await searchAgents(workspaceId, cookieHeader, '%');
    const underscore = await searchAgents(workspaceId, cookieHeader, 'a_b');

    expect(percent.body.agents.map((agent) => agent.name)).toEqual(['100% sure']);
    expect(underscore.body.agents.map((agent) => agent.name)).toEqual(['a_b']);
  });

  test('matches a backslash literally', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([
      { name: 'path\\to' },
      { name: 'plain' },
    ]);

    const { body } = await searchAgents(workspaceId, cookieHeader, '\\');

    expect(body.agents.map((agent) => agent.name)).toEqual(['path\\to']);
  });

  test('counts only the matching agents so pagination totals stay right', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([
      { name: 'Match one' },
      { name: 'Match two' },
      { name: 'Match three' },
      { name: 'Other' },
    ]);

    const { body } = await searchAgents(workspaceId, cookieHeader, 'match', '&limit=2');

    expect(body.agents).toHaveLength(2);
    expect(body.meta.totalCount).toBe(3);
  });

  test('returns every agent for an empty or blank query', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([{ name: 'One' }, { name: 'Two' }]);

    const empty = await searchAgents(workspaceId, cookieHeader, '');
    const blank = await searchAgents(workspaceId, cookieHeader, '   ');

    expect(empty.body.meta.totalCount).toBe(2);
    expect(blank.body.meta.totalCount).toBe(2);
  });

  test('rejects a query longer than 200 characters', async () => {
    const { workspaceId, cookieHeader } = await seedAgents([]);

    const response = await app.request(
      `/workspace/${workspaceId}/agent?searchQuery=${'a'.repeat(201)}`,
      { headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });
});

describe('POST /workspace/:workspaceId/agent', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('creates an agent from a minimal body', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();

    const { status, agent } = await createAgent(cookieHeader, workspaceId, {
      name: 'Support bot',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });

    expect(status).toBe(StatusCodes.CREATED);
    expect(agent.name).toBe('Support bot');
    expect(agent.aiModelId).toBe(aiModelId);
    expect(agent.workspaceId).toBe(workspaceId);
  });

  test('rejects an unknown isDefault flag in the body', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();

    const response = await app.request(`/workspace/${workspaceId}/agent`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Support bot',
        aiModelId,
        systemPrompt: 'You are helpful.',
        isDefault: true,
      }),
    });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });

  test('rejects an empty name', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();

    const response = await app.request(`/workspace/${workspaceId}/agent`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', aiModelId, systemPrompt: 'You are helpful.' }),
    });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });
});

describe('GET /workspace/:workspaceId/agent/:agentId', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('404s for an agent id that does not exist', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Doomed',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });
    await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('PATCH /workspace/:workspaceId/agent/:agentId', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('applies a partial update', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Original',
      aiModelId,
      systemPrompt: 'Original prompt',
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = agentResponseSchema.parse(await response.json());
    expect(body.agent.name).toBe('Renamed');
    expect(body.agent.systemPrompt).toBe('Original prompt');
  });

  test.each([
    ['an empty body', {}],
    ['only an isDefault flag', { isDefault: true }],
  ])('rejects %s with no updatable field', async (_label, body) => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Original',
      aiModelId,
      systemPrompt: 'Original prompt',
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });

  test('rejects an unknown isDefault flag in the body', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Original',
      aiModelId,
      systemPrompt: 'Original prompt',
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed', isDefault: true }),
    });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });

  test('404s for an agent id that does not exist', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Doomed',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });
    await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ghost' }),
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('agent tool grants', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function patchAgent(
    cookieHeader: string,
    workspaceId: string,
    agentId: string,
    body: Record<string, unknown>,
  ) {
    return app.request(`/workspace/${workspaceId}/agent/${agentId}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  function postAgent(cookieHeader: string, workspaceId: string, body: Record<string, unknown>) {
    return app.request(`/workspace/${workspaceId}/agent`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function seedAgent(toolGrants?: Record<string, unknown>[]) {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent } = await createAgent(cookieHeader, workspaceId, {
      name: 'Researcher',
      aiModelId,
      systemPrompt: 'You are helpful.',
      toolGrants,
    });
    return { workspaceId, cookieHeader, aiModelId, agent };
  }

  async function storedToolGrants(agentId: string) {
    const stored = await db.query.agent.findFirst({ where: { id: agentId } });
    return stored?.toolGrants;
  }

  test('defaults to no tool grants', async () => {
    const { agent } = await seedAgent();

    expect(agent.toolGrants).toEqual([]);
  });

  test('stores tool grants sorted by id on create and returns them on get', async () => {
    const grants = [{ id: 'webSearch' }, { id: 'google-drive', access: 'read' }];
    const sortedGrants = [{ id: 'google-drive', access: 'read' }, { id: 'webSearch' }];
    const { workspaceId, cookieHeader, agent: created } = await seedAgent(grants);

    expect(created.toolGrants).toEqual(sortedGrants);
    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      headers: { cookie: cookieHeader },
    });
    expect(agentDetailResponseSchema.parse(await response.json()).agent.toolGrants).toEqual(
      sortedGrants,
    );
  });

  test('updates the access level and clears the grants with an empty list', async () => {
    const {
      workspaceId,
      cookieHeader,
      agent: created,
    } = await seedAgent([{ id: 'google-drive', access: 'read' }]);

    const upgraded = await patchAgent(cookieHeader, workspaceId, created.id, {
      toolGrants: [{ id: 'google-drive', access: 'write' }],
    });
    expect(agentResponseSchema.parse(await upgraded.json()).agent.toolGrants).toEqual([
      { id: 'google-drive', access: 'write' },
    ]);

    const cleared = await patchAgent(cookieHeader, workspaceId, created.id, { toolGrants: [] });
    expect(agentResponseSchema.parse(await cleared.json()).agent.toolGrants).toEqual([]);
  });

  test('the workspace agent list returns the tool grants', async () => {
    const grants = [{ id: 'think' }, { id: 'google-drive', access: 'write' }];
    const { workspaceId, cookieHeader } = await seedAgent(grants);

    const response = await app.request(`/workspace/${workspaceId}/agent`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const { agents } = agentListResponseSchema.parse(await response.json());
    expect(agents.map((agent) => agent.toolGrants)).toEqual([
      [{ id: 'google-drive', access: 'write' }, { id: 'think' }],
    ]);
  });

  test.each([
    ['a duplicate tool id', [{ id: 'webSearch' }, { id: 'webSearch' }]],
    ['an integration grant without access', [{ id: 'google-drive' }]],
    ['a built-in grant with access', [{ id: 'webSearch', access: 'read' }]],
    ['an unknown access level', [{ id: 'google-drive', access: 'admin' }]],
    ['an unknown tool id', [{ id: 'dropbox', access: 'read' }]],
  ])('rejects %s with 422 and changes nothing', async (_label, toolGrants) => {
    const original = [{ id: 'think' }];
    const { workspaceId, cookieHeader, aiModelId, agent: created } = await seedAgent(original);

    const createResponse = await postAgent(cookieHeader, workspaceId, {
      name: 'Other',
      aiModelId,
      systemPrompt: 'You are helpful.',
      toolGrants,
    });
    const updateResponse = await patchAgent(cookieHeader, workspaceId, created.id, { toolGrants });

    expect(createResponse.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    expect(updateResponse.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    expect(await storedToolGrants(created.id)).toEqual(original);
    expect((await db.query.agent.findMany({ where: { workspaceId } })).length).toBe(1);
  });

  test.each([
    ['tools', { tools: ['webSearch'] }],
    ['integrationTools', { integrationTools: { 'google-drive': 'read' } }],
  ])('rejects the old %s body with 422 and changes nothing', async (_label, oldFields) => {
    const original = [{ id: 'think' }];
    const { workspaceId, cookieHeader, aiModelId, agent: created } = await seedAgent(original);

    const createResponse = await postAgent(cookieHeader, workspaceId, {
      name: 'Other',
      aiModelId,
      systemPrompt: 'You are helpful.',
      ...oldFields,
    });
    const updateResponse = await patchAgent(cookieHeader, workspaceId, created.id, oldFields);

    expect(createResponse.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    expect(updateResponse.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
    expect(await storedToolGrants(created.id)).toEqual(original);
    expect((await db.query.agent.findMany({ where: { workspaceId } })).length).toBe(1);
  });
});

describe('DELETE /workspace/:workspaceId/agent/:agentId', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('removes the agent from the list', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Temp',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });

    const deleteResponse = await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });
    expect(deleteResponse.status).toBe(StatusCodes.NO_CONTENT);
    expect(await deleteResponse.text()).toBe('');

    const listResponse = await app.request(`/workspace/${workspaceId}/agent`, {
      headers: { cookie: cookieHeader },
    });
    const body = agentListResponseSchema.parse(await listResponse.json());
    expect(body.agents).toEqual([]);
  });
});

describe('GET /workspace/:workspaceId/agent/:agentId/memory', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('is an empty string before any memory has been written', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Rememberer',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}/memory`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = agentMemoryResponseSchema.parse(await response.json());
    expect(body.memory.content).toBe('');
  });

  test('404s for an agent id that does not exist', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Doomed',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });
    await app.request(`/workspace/${workspaceId}/agent/${created.id}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    const response = await app.request(`/workspace/${workspaceId}/agent/${created.id}/memory`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('PUT /workspace/:workspaceId/agent/:agentId/memory', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('replaces the memory content, reflected on a subsequent GET', async () => {
    const { workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    const { agent: created } = await createAgent(cookieHeader, workspaceId, {
      name: 'Rememberer',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });

    await app.request(`/workspace/${workspaceId}/agent/${created.id}/memory`, {
      method: 'PUT',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'First version' }),
    });

    // A second PUT overwrites rather than appending, confirming this route
    // replaces the memory document instead of accumulating it.
    const putResponse = await app.request(`/workspace/${workspaceId}/agent/${created.id}/memory`, {
      method: 'PUT',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Second version' }),
    });

    expect(putResponse.status).toBe(StatusCodes.OK);
    const putBody = agentMemoryResponseSchema.parse(await putResponse.json());
    expect(putBody.memory.content).toBe('Second version');

    const getResponse = await app.request(`/workspace/${workspaceId}/agent/${created.id}/memory`, {
      headers: { cookie: cookieHeader },
    });
    const getBody = agentMemoryResponseSchema.parse(await getResponse.json());
    expect(getBody.memory.content).toBe('Second version');
  });
});

describe('GET /workspace/:workspaceId/agent/:agentId with an image', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  async function seedAgentWithImage() {
    const team = await seedLockTeam();
    const { cookieHeader } = team.manager;
    const formData = new FormData();
    formData.append('file', new File([Buffer.from(ONE_PX_PNG, 'base64')], 'mark.png'));
    const upload = await app.request(`/workspace/${team.workspaceId}/agent/image-upload`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      body: formData,
    });
    const { mediaId } = agentImageUploadResponseSchema.parse(await upload.json());
    const agentId = await createLockableAgent(team.manager, {
      aiModelId: team.aiModelId,
      imageMediaId: mediaId,
    });
    const base = `/workspace/${team.workspaceId}/agent`;
    const routes = agentRoutes({ workspaceId: team.workspaceId, agentId });
    return { team, base, routes, mediaId };
  }

  test('returns an unlocked agent', async () => {
    const { team, routes, mediaId } = await seedAgentWithImage();

    const agent = await routes.detail(team.manager);

    expect(agent.imageMediaId).toBe(mediaId);
    expect(agent.imageUrl).toStartWith('https://media.test/');
    expect(agent.lock).toBeNull();
  });

  test('returns a locked, approved agent, in the detail and in the list', async () => {
    const { team, base, routes } = await seedAgentWithImage();
    await routes.approve(team.manager);

    const agent = await routes.detail(team.manager);
    const listResponse = await app.request(base, {
      headers: { cookie: team.manager.cookieHeader },
    });
    const { agents } = agentListResponseSchema.parse(await listResponse.json());

    expect(agent.lock?.approval?.approvedBy?.id).toBe(team.manager.userId);
    expect(agents[0]?.lock).toEqual(agent.lock);
    expect(agents[0]?.imageUrl).toBe(agent.imageUrl);
  });
});

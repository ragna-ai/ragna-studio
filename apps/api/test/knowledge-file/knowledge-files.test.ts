import { db, sql } from '@repo/database';
import { jobOutbox, knowledgeBase, knowledgeFile } from '@repo/database/schema';
import {
  queueAddBulkMock,
  queueAddMock,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedTokenPricedAiModel,
  truncateAllTables,
  uploadObjectBufferMock,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';

// knowledge-file.
// Auth/authorization are covered
// exhaustively in test/auth/ and test/workspace/workspace-authorization.
// test.ts; this file only checks the feature's own behavior. Every route
// goes through the faked storage upload (@repo/testing's
// storage-provider.mock.ts); no `ai` mock is needed, extraction itself is
// a worker concern
// (apps/worker/src/processors/knowledge-file.processor.ts), out
// of scope here.

const documentSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  fileSize: z.number(),
  status: z.enum(['pending', 'ingesting', 'ready', 'failed']),
  isTruncated: z.boolean(),
  errorMessage: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  charCount: z.number(),
});

const documentResponseSchema = z.strictObject({ document: documentSchema });
const documentListResponseSchema = z.strictObject({
  documents: z.array(documentSchema),
  summary: z.strictObject({
    totalReadyChars: z.number(),
    injectionThreshold: z.number(),
    mode: z.enum(['inject', 'retrieval']),
  }),
});
const uploadResponseSchema = z.strictObject({ documents: z.array(documentSchema) });

async function createAgent(cookieHeader: string, workspaceId: string, aiModelId: string) {
  const response = await app.request(`/workspace/${workspaceId}/agent`, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Support bot',
      aiModelId,
      systemPrompt: 'You are helpful.',
    }),
  });
  const body = z.object({ agent: z.object({ id: z.string() }) }).parse(await response.json());
  return body.agent;
}

function textFile(name: string, content = 'Some agent context.') {
  return new File([content], name, { type: 'text/plain' });
}

function csvFile(name: string, content = 'name,age\nAda,36\n') {
  return new File([content], name, { type: 'text/csv' });
}

async function seedAgent() {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  const agent = await createAgent(cookieHeader, workspaceId, aiModelId);
  return { userId, workspaceId, cookieHeader, agentId: agent.id };
}

async function uploadDocument(
  cookieHeader: string,
  workspaceId: string,
  agentId: string,
  file: File,
) {
  const formData = new FormData();
  formData.append('files', file);

  const response = await app.request(
    `/workspace/${workspaceId}/agent/${agentId}/context-document`,
    { method: 'POST', headers: { cookie: cookieHeader }, body: formData },
  );
  const json = await response.json();
  return {
    status: response.status,
    // A rejected upload (e.g. an unsniffable file type) returns the plain
    // error envelope, not `{ documents }`, so this only validates the
    // shape on success; callers asserting a rejection just check `status`.
    documents: response.ok ? uploadResponseSchema.parse(json).documents : [],
  };
}

describe('GET /workspace/:workspaceId/agent/:agentId/context-document', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('rejects the request when no session cookie is sent', async () => {
    const { workspaceId, agentId } = await seedAgent();

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document`,
    );

    expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
  });

  test('starts empty for a new agent', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document`,
      { headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.OK);
    const body = documentListResponseSchema.parse(await response.json());
    expect(body.documents).toEqual([]);
  });
});

describe('GET /workspace/:workspaceId/agent/:agentId/context-document character counts', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('counts a character outside the basic plane as two, like the string length', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    await uploadDocument(cookieHeader, workspaceId, agentId, textFile('notes.txt'));
    const extractedText = 'Grün 日本 😀🎉';
    await db.update(knowledgeFile).set({ extractedText, status: 'ready' });

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document`,
      { headers: { cookie: cookieHeader } },
    );

    const body = documentListResponseSchema.parse(await response.json());
    expect(body.documents.map((document) => document.charCount)).toEqual([extractedText.length]);
    expect(body.summary.totalReadyChars).toBe(extractedText.length);
  });
});

describe('POST /workspace/:workspaceId/agent/:agentId/context-document', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('uploads a document through the faked storage client and it shows up pending', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();

    const { status, documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );

    expect(status).toBe(StatusCodes.CREATED);
    expect(documents).toHaveLength(1);
    expect(documents[0]?.name).toBe('notes.txt');
    expect(documents[0]?.status).toBe('pending');
    expect(uploadObjectBufferMock).toHaveBeenCalledTimes(1);

    const listResponse = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document`,
      { headers: { cookie: cookieHeader } },
    );
    const listBody = documentListResponseSchema.parse(await listResponse.json());
    expect(listBody.documents.map((document) => document.id)).toEqual([documents[0]?.id]);
  });

  test('rejects a file type it cannot sniff', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();

    const { status } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      new File([new Uint8Array([1, 2, 3, 4])], 'mystery.bin', {
        type: 'application/octet-stream',
      }),
    );

    expect(status).toBe(StatusCodes.BAD_REQUEST);
    expect(uploadObjectBufferMock).not.toHaveBeenCalled();
  });

  // Agent context documents now accept every DOCUMENT_KINDS entry, not just
  // pdf/docx/txt/md (unified-media-prd.md, decision 6): a csv that the old,
  // narrower sniffKnowledgeFileKind would have rejected must now be
  // accepted.
  test('accepts a csv, widened from DOCUMENT_KINDS (unified-media-prd.md decision 6)', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();

    const { status, documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      csvFile('rows.csv'),
    );

    expect(status).toBe(StatusCodes.CREATED);
    expect(documents).toHaveLength(1);
    expect(documents[0]?.name).toBe('rows.csv');
    expect(documents[0]?.mimeType).toBe('text/csv');
    expect(uploadObjectBufferMock).toHaveBeenCalledTimes(1);
  });
});

describe('PATCH /workspace/:workspaceId/agent/:agentId/context-document/:documentId', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('renames a document', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const documentId = documents[0]?.id;

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/${documentId}`,
      {
        method: 'PATCH',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'renamed.txt' }),
      },
    );

    expect(response.status).toBe(StatusCodes.OK);
    const body = documentResponseSchema.parse(await response.json());
    expect(body.document.name).toBe('renamed.txt');
  });

  test('404s for a document id that does not exist', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/019fb2d8-0000-7000-8000-000000000000`,
      {
        method: 'PATCH',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'renamed.txt' }),
      },
    );

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('PUT /workspace/:workspaceId/agent/:agentId/context-document/:documentId/file', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('replaces the file and keeps the name', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const formData = new FormData();
    formData.append('file', csvFile('people.csv'));

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/${documents[0]?.id}/file`,
      { method: 'PUT', headers: { cookie: cookieHeader }, body: formData },
    );

    expect(response.status).toBe(StatusCodes.OK);
    const { document } = documentResponseSchema.parse(await response.json());
    expect(document.name).toBe('notes.txt');
    expect(document.mimeType).toBe('text/csv');
  });
});

describe('POST /workspace/:workspaceId/agent/:agentId/context-document/:documentId/retry', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('rejects retrying a document that has not failed', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const documentId = documents[0]?.id;

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/${documentId}/retry`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
  });
});

describe('DELETE /workspace/:workspaceId/agent/:agentId/context-document/:documentId', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('removes the document from the list', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const documentId = documents[0]?.id;

    const deleteResponse = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/${documentId}`,
      { method: 'DELETE', headers: { cookie: cookieHeader } },
    );
    expect(deleteResponse.status).toBe(StatusCodes.NO_CONTENT);
    expect(await deleteResponse.text()).toBe('');

    const listResponse = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document`,
      { headers: { cookie: cookieHeader } },
    );
    const listBody = documentListResponseSchema.parse(await listResponse.json());
    expect(listBody.documents).toEqual([]);
  });
});

function relayedJobs() {
  return queueAddBulkMock.mock.calls.flatMap(([jobs]) => jobs);
}

function outboxEntriesFor(fileId: string) {
  return db
    .select()
    .from(jobOutbox)
    .where(sql`${jobOutbox.data}->>'fileId' = ${fileId}`);
}

describe('knowledge file outbox', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('an upload writes an ingest entry and relays one deduplicated ingest job', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();

    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const fileId = documents[0]?.id ?? '';

    const entries = await outboxEntriesFor(fileId);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.jobName).toBe('ingest-knowledge-file');
    expect(entries[0]?.attempts).toBe(0);
    expect(entries[0]?.sentAt).not.toBeNull();
    expect(relayedJobs()).toEqual([
      {
        name: 'ingest-knowledge-file',
        data: { fileId },
        opts: { deduplication: { id: `ingest:${fileId}` }, jobId: `outbox-${entries[0]?.id}` },
      },
    ]);
  });

  test('a relay failure keeps the entry unprocessed and the upload still succeeds', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    queueAddBulkMock.mockImplementationOnce(() => Promise.reject(new Error('redis down')));
    queueAddMock.mockImplementationOnce(() => Promise.reject(new Error('redis down')));

    const { status, documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );

    expect(status).toBe(StatusCodes.CREATED);
    const entries = await outboxEntriesFor(documents[0]?.id ?? '');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.sentAt).toBeNull();
    expect(entries[0]?.attempts).toBe(1);
    expect(entries[0]?.lastError).toBe('redis down');
  });

  test('retrying a failed file writes a new ingest entry and puts it back to pending', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const fileId = documents[0]?.id ?? '';
    await db
      .update(knowledgeFile)
      .set({ status: 'failed', errorMessage: 'Failed to extract text from the file' })
      .where(sql`${knowledgeFile.id} = ${fileId}`);

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/${fileId}/retry`,
      { method: 'POST', headers: { cookie: cookieHeader } },
    );

    expect(response.status).toBe(StatusCodes.ACCEPTED);
    const body = documentResponseSchema.parse(await response.json());
    expect(body.document.status).toBe('pending');
    expect(body.document.errorMessage).toBeNull();
    const entries = await outboxEntriesFor(fileId);
    expect(entries.map((entry) => entry.jobName)).toEqual([
      'ingest-knowledge-file',
      'ingest-knowledge-file',
    ]);
    expect(relayedJobs()).toHaveLength(2);
  });

  test('replacing a file writes a new ingest entry and puts it back to pending', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const fileId = documents[0]?.id ?? '';
    await db
      .update(knowledgeFile)
      .set({ status: 'ready' })
      .where(sql`${knowledgeFile.id} = ${fileId}`);
    const formData = new FormData();
    formData.append('file', textFile('notes.txt', 'Replaced text.'));

    const response = await app.request(
      `/workspace/${workspaceId}/agent/${agentId}/context-document/${fileId}/file`,
      { method: 'PUT', headers: { cookie: cookieHeader }, body: formData },
    );

    const body = documentResponseSchema.parse(await response.json());
    expect(body.document.status).toBe('pending');
    expect(await outboxEntriesFor(fileId)).toHaveLength(2);
  });

  test('deleting a pending file writes a remove entry and relays a remove job', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const fileId = documents[0]?.id ?? '';
    const [created] = await db
      .select()
      .from(knowledgeFile)
      .where(sql`${knowledgeFile.id} = ${fileId}`);

    await app.request(`/workspace/${workspaceId}/agent/${agentId}/context-document/${fileId}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    expect(
      await db
        .select()
        .from(knowledgeFile)
        .where(sql`${knowledgeFile.id} = ${fileId}`),
    ).toEqual([]);
    const removeEntry = (await outboxEntriesFor(fileId)).find(
      (entry) => entry.jobName === 'remove-knowledge-file',
    );
    expect(removeEntry?.data).toEqual({ fileId, knowledgeBaseId: created?.knowledgeBaseId });
    expect(removeEntry?.sentAt).not.toBeNull();
    expect(relayedJobs().map((job) => job.name)).toEqual([
      'ingest-knowledge-file',
      'remove-knowledge-file',
    ]);
  });

  test('deleting the agent writes a remove entry for each of its files', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const { documents } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('notes.txt'),
    );
    const fileId = documents[0]?.id ?? '';

    const response = await app.request(`/workspace/${workspaceId}/agent/${agentId}`, {
      method: 'DELETE',
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    const jobNames = (await outboxEntriesFor(fileId)).map((entry) => entry.jobName);
    expect(jobNames).toEqual(['ingest-knowledge-file', 'remove-knowledge-file']);
    expect(relayedJobs().map((job) => job.name)).toContain('remove-knowledge-file');
  });
});

describe('knowledge base file limit', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('rejects an upload that would take the knowledge base past 25 files', async () => {
    const { workspaceId, agentId, cookieHeader } = await seedAgent();
    const [base] = await db.select().from(knowledgeBase);
    await db.insert(knowledgeFile).values(
      Array.from({ length: 25 }, (_, index) => ({
        workspaceId,
        knowledgeBaseId: base?.id ?? '',
        name: `file-${index}.txt`,
        storageKey: `agents/${agentId}/file-${index}`,
        mimeType: 'text/plain',
        fileSize: 10,
      })),
    );

    const { status } = await uploadDocument(
      cookieHeader,
      workspaceId,
      agentId,
      textFile('one-too-many.txt'),
    );

    expect(status).toBe(StatusCodes.BAD_REQUEST);
  });
});

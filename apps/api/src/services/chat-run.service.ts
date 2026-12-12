// file: chat-run.service.ts

import { ConflictException } from '../exceptions';
import type { ChatRunFrame, ChatRunFrameBody } from '../ws/protocol';

export type ChatRunStatus = 'running' | 'done' | 'error' | 'aborted';

export type FinishedChatRunStatus = Exclude<ChatRunStatus, 'running'>;

export interface ChatRun {
  chatRunId: string;
  chatId: string;
  status: ChatRunStatus;
  /** Numbered frames of the run: `seq` is the index. Emptied once the run passes the size cap. */
  frames: ChatRunFrame[];
  /** False once the run passed the size cap: later subscribes get `gone`. */
  resumable: boolean;
  abortController: AbortController;
  /** Resolves when the run is finished. */
  settled: Promise<void>;
}

export interface ChatRunStore {
  /** Throws Conflict when the chat has a running run or the id is already known for the chat. */
  start(chatId: string, chatRunId: string): ChatRun;
  /** Numbers the frame, stores it and returns it, ready to publish. */
  append(run: ChatRun, frame: ChatRunFrameBody): ChatRunFrame;
  /** Marks the run finished and starts its retention timer. */
  finish(run: ChatRun, status: FinishedChatRunStatus): void;
  /** The newest run of the chat, running or recently finished. */
  get(chatId: string): ChatRun | undefined;
  /** Aborts the run, or remembers the id when the run isn't known yet. */
  requestAbort(chatId: string, chatRunId: string): void;
}

const FINISHED_RUN_RETENTION_MS = 2 * 60 * 1000;
const MAX_SERIALIZED_FRAME_BYTES = 5 * 1024 * 1024;
const REMEMBERED_ABORT_MS = 30 * 1000;
const ABORTING_RUN_WAIT_MS = 2 * 1000;

function createInMemoryChatRunStore(): ChatRunStore {
  const runsByChatId = new Map<string, ChatRun>();
  const settleByRun = new WeakMap<ChatRun, () => void>();
  const serializedBytesByRun = new WeakMap<ChatRun, number>();
  const rememberedAbortTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const abortKey = (chatId: string, chatRunId: string) => `${chatId}:${chatRunId}`;

  function rememberAbort(chatId: string, chatRunId: string): void {
    const key = abortKey(chatId, chatRunId);
    clearTimeout(rememberedAbortTimers.get(key));
    const timer = setTimeout(() => rememberedAbortTimers.delete(key), REMEMBERED_ABORT_MS);
    timer.unref();
    rememberedAbortTimers.set(key, timer);
  }

  function takeRememberedAbort(chatId: string, chatRunId: string): boolean {
    const key = abortKey(chatId, chatRunId);
    const timer = rememberedAbortTimers.get(key);
    if (timer === undefined) {
      return false;
    }
    clearTimeout(timer);
    rememberedAbortTimers.delete(key);
    return true;
  }

  return {
    start(chatId, chatRunId) {
      const current = runsByChatId.get(chatId);
      if (current?.status === 'running') {
        throw new ConflictException('A response is already generating for this chat');
      }
      if (current?.chatRunId === chatRunId) {
        throw new ConflictException('Chat run id is already in use');
      }

      const { promise: settled, resolve: settle } = Promise.withResolvers<void>();
      const run: ChatRun = {
        chatRunId,
        chatId,
        status: 'running',
        frames: [],
        resumable: true,
        abortController: new AbortController(),
        settled,
      };
      settleByRun.set(run, settle);
      serializedBytesByRun.set(run, 0);
      if (takeRememberedAbort(chatId, chatRunId)) {
        run.abortController.abort();
      }
      runsByChatId.set(chatId, run);
      return run;
    },

    append(run, frame) {
      const numbered: ChatRunFrame = { ...frame, chatRunId: run.chatRunId, seq: run.frames.length };
      if (!run.resumable) {
        return numbered;
      }

      const bytes = (serializedBytesByRun.get(run) ?? 0) + JSON.stringify(numbered).length;
      serializedBytesByRun.set(run, bytes);
      if (bytes > MAX_SERIALIZED_FRAME_BYTES) {
        run.resumable = false;
        run.frames = [];
        return numbered;
      }

      run.frames.push(numbered);
      return numbered;
    },

    finish(run, status) {
      run.status = status;
      settleByRun.get(run)?.();
      const timer = setTimeout(() => {
        if (runsByChatId.get(run.chatId) === run) {
          runsByChatId.delete(run.chatId);
        }
      }, FINISHED_RUN_RETENTION_MS);
      timer.unref();
    },

    get(chatId) {
      return runsByChatId.get(chatId);
    },

    requestAbort(chatId, chatRunId) {
      const run = runsByChatId.get(chatId);
      if (run?.chatRunId === chatRunId) {
        run.abortController.abort();
        return;
      }
      rememberAbort(chatId, chatRunId);
    },
  };
}

export const chatRunStore: ChatRunStore = createInMemoryChatRunStore();

function waitUpTo(promise: Promise<void>, ms: number): Promise<void> {
  return Promise.race([promise, new Promise<void>((resolve) => setTimeout(resolve, ms).unref())]);
}

/** Starts a run. When the chat's run is still stopping after an abort, waits briefly for it to settle first. */
export async function startChatRun(chatId: string, chatRunId: string): Promise<ChatRun> {
  const current = chatRunStore.get(chatId);
  if (current?.status === 'running' && current.abortController.signal.aborted) {
    await waitUpTo(current.settled, ABORTING_RUN_WAIT_MS);
  }
  return chatRunStore.start(chatId, chatRunId);
}

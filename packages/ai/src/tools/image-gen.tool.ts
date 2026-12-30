import { getGenImageRowsByIds } from '@repo/database';
import { toPublicMediaUrl } from '@repo/storage';
import * as z from 'zod';
import {
  createGenImagesWithDefaultModel,
  imageGenAspectRatios,
  requestGenImagesWithDefaultModel,
} from '../services/imagen.service';
import type { ToolDefinition, ToolOutput } from './tool-definition';

const imageGenInputSchema = z.object({
  prompt: z
    .string()
    .min(1)
    .max(5000)
    .describe(
      'A detailed description of the image to generate. Prefer fluent english language using your own words.',
    ),
  aspectRatio: z
    .enum(imageGenAspectRatios)
    .optional()
    .describe('The aspect ratio of the image. Defaults to 1:1.'),
  n: z
    .number()
    .int()
    .min(1)
    .max(4)
    .optional()
    .describe('The number of images to generate. Defaults to 1.'),
  seed: z
    .number()
    .int()
    .optional()
    .describe(
      'Seed for reproducible generations. Silently ignored if the selected model does not support it.',
    ),
  negativePrompt: z
    .string()
    .max(5000)
    .optional()
    .describe(
      'Content to exclude from the image. Silently ignored if the selected model does not support it.',
    ),
});

type ImageGenInput = z.infer<typeof imageGenInputSchema>;

const generatedAgentImageSchema = z.strictObject({ id: z.string(), imgUrl: z.string() });

// `pending` holds the ids when the poll cap was hit. Exactly one of `images` and `pending` is set.
const imageGenOutputSchema = z
  .strictObject({
    images: z.array(generatedAgentImageSchema).optional(),
    pending: z.strictObject({ ids: z.array(z.string()) }).optional(),
  })
  .refine((output) => (output.images === undefined) !== (output.pending === undefined), {
    message: 'Exactly one of images and pending is present.',
  });

export type GeneratedAgentImage = z.infer<typeof generatedAgentImageSchema>;

type ImageGenOutput = ToolOutput<typeof imageGenOutputSchema, 'generation_failed'>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Batches settle in seconds, so 60s is far above a realistic ceiling.
const POLL_INTERVAL_MS = 1000;
const POLL_TIMEOUT_MS = 60_000;

function isSettled(status: string): boolean {
  return status === 'completed' || status === 'failed';
}

/** Polls rows instead of awaiting the job. */
async function pollGenImagesUntilSettled(genImageIds: string[]) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const rows = await getGenImageRowsByIds({ ids: genImageIds });

    if (rows.every((row) => isSettled(row.status))) {
      return rows;
    }

    await sleep(POLL_INTERVAL_MS);
  }

  return getGenImageRowsByIds({ ids: genImageIds });
}

function toGeneratedAgentImages(
  rows: { id: string; media: { storageKey: string } | null }[],
): GeneratedAgentImage[] {
  // Unreachable in practice: completed rows always have media.
  return rows.flatMap((row) => {
    if (!row.media) return [];
    const imgUrl = toPublicMediaUrl(row.media.storageKey);
    return [{ id: row.id, imgUrl }];
  });
}

// Outside the worker the batch is queued and polled.
async function generateAgentImages({
  input,
  userId,
  workspaceId,
  runsInWorker,
}: {
  input: ImageGenInput;
  userId: string;
  workspaceId: string;
  runsInWorker: boolean;
}): Promise<ImageGenOutput> {
  if (runsInWorker) {
    const rows = await createGenImagesWithDefaultModel({ ...input, userId, workspaceId });
    return { images: toGeneratedAgentImages(rows) };
  }

  const pending = await requestGenImagesWithDefaultModel({ ...input, userId, workspaceId });
  const genImageIds = pending.map((row) => row.id);
  const settled = await pollGenImagesUntilSettled(genImageIds);

  const failed = settled.find((row) => row.status === 'failed');
  if (failed) {
    return {
      status: 'generation_failed',
      message: 'Image generation failed. Tell the user and try a different prompt.',
    };
  }

  if (settled.every((row) => row.status === 'completed')) {
    return { images: toGeneratedAgentImages(settled) };
  }

  // The images show up in the library once the worker finishes.
  return { pending: { ids: genImageIds } };
}

const awaitedDescription =
  'Use this tool to generate one or more images from a text prompt. This call waits for the ' +
  'render to finish and returns the image URLs.';

const asyncDescription =
  'Use this tool to generate one or more images from a text prompt. It returns URLs of the ' +
  'generated images, which are also shown to the user directly. Generation usually finishes in ' +
  'a few seconds; in the rare case it takes longer than a minute, this tool returns pending ' +
  "image ids instead and the images appear in the user's image library shortly after. Tell the " +
  "user the images are still being generated in that case, don't claim they're ready.";

export interface ImageGenToolOptions {
  runsInWorker: boolean;
}

export function imageGenToolDefinition({
  runsInWorker,
}: ImageGenToolOptions): ToolDefinition<
  typeof imageGenInputSchema,
  typeof imageGenOutputSchema,
  'generation_failed'
> {
  return {
    name: 'imageGen',
    description: runsInWorker ? awaitedDescription : asyncDescription,
    inputSchema: imageGenInputSchema,
    outputSchema: imageGenOutputSchema,
    access: 'write',
    uiEvent: (input) => ({ type: 'data-imageGen', data: { prompt: input.prompt } }),
    // The underlying calls drop either field for a model that doesn't support it.
    execute: (input, { userId, workspaceId }) =>
      generateAgentImages({ input, userId, workspaceId, runsInWorker }),
  };
}

export type getGeneratedImagesOutput = ImageGenOutput;

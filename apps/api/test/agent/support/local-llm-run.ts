// Runs in its own process: the test preload fakes the provider adapter, which would hide what is sent.
import { generateText, Output, streamText, z } from '@repo/ai';
import { getEmbeddingModel, getLanguageModel } from '@repo/ai-core';
import { config } from '@repo/config';

const CHAT_MODEL = { provider: 'local-llm', model: 'qwen3:8b' };

async function chat() {
  const result = streamText({ model: getLanguageModel(CHAT_MODEL), prompt: 'Hello' });
  const text = await result.text;
  const { inputTokens, outputTokens } = await result.usage;
  return { text, inputTokens, outputTokens };
}

async function embed() {
  const model = getEmbeddingModel({
    provider: config.embeddingProfile,
    model: config.embeddingModel,
  });
  if (typeof model === 'string') throw new Error('Expected an embedding model instance');
  await model.doEmbed({ values: ['Hello'] });
}

async function sortEmail(categoryNames: string[]) {
  const { output } = await generateText({
    model: getLanguageModel({
      provider: config.emailClassifyModelProvider,
      model: config.emailClassifyModel,
    }),
    output: Output.object({ schema: z.object({ category: z.enum(categoryNames) }) }),
    prompt: 'Sort this message.',
  });
  return output;
}

async function run(scenario: string | undefined, args: string[]) {
  if (scenario === 'chat') return chat();
  if (scenario === 'sort-email') return sortEmail(args);
  if (scenario === 'chat-and-embed') {
    await embed();
    return chat();
  }
  throw new Error(`Unknown scenario: ${scenario}`);
}

const [scenario, ...args] = process.argv.slice(2);
const result = await run(scenario, args);
console.log(JSON.stringify(result));
process.exit(0);

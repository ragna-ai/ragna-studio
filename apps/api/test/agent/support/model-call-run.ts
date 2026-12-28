// Runs in its own process: the test preload fakes the provider adapter, which would hide what is sent.
import { generateImage, generateText } from '@repo/ai';
import { getEmbeddingModel, getImageModel, getLanguageModel, getVideoModel } from '@repo/ai-core';

const [kind, provider = '', model = '', text = ''] = process.argv.slice(2);
const request = { provider, model };

/** Video and embedding models are called directly: `@repo/ai` has no function for them. */
async function callModel(): Promise<unknown> {
  if (kind === 'language') {
    return generateText({ model: getLanguageModel(request), prompt: text, maxRetries: 0 });
  }
  if (kind === 'image') {
    return generateImage({ model: getImageModel(request), prompt: text, maxRetries: 0 });
  }
  if (kind === 'video') {
    const videoModel = getVideoModel(request);
    if (!videoModel.doGenerate) throw new Error('Expected a video model that generates directly');
    return videoModel.doGenerate({
      prompt: text,
      n: 1,
      aspectRatio: undefined,
      resolution: undefined,
      duration: undefined,
      fps: undefined,
      seed: undefined,
      image: undefined,
      frameImages: undefined,
      inputReferences: undefined,
      generateAudio: undefined,
      providerOptions: {},
    });
  }
  if (kind === 'embedding') {
    const embeddingModel = getEmbeddingModel(request);
    if (typeof embeddingModel === 'string') throw new Error('Expected an embedding model instance');
    return embeddingModel.doEmbed({ values: [text] });
  }
  throw new Error(`Unknown kind of model: ${kind}`);
}

let error: string | null = null;
try {
  await callModel();
} catch (caught) {
  error = caught instanceof Error ? caught.message : String(caught);
}
console.log(JSON.stringify({ error }));
process.exit(0);

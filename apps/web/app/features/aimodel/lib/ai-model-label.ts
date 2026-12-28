import { firstToUpperCase } from '~/lib/utils';

interface LabelledAiModel {
  provider: string;
  displayName: string;
}

function formatProviderName(provider: string): string {
  if (provider === 'local-llm') return 'OAI-Compatible';
  const [firstWord] = provider.split('-');
  return firstToUpperCase(firstWord || provider);
}

/** Most providers are shortened to their first word: `google-genai` reads as "Google". */
export function formatAiModelLabel({
  provider,
  displayName,
}: LabelledAiModel): string {
  return `${formatProviderName(provider)} - ${displayName}`;
}

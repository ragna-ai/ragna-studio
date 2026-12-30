import { firstToUpperCase } from '~/lib/utils';

interface LabelledAiModel {
  provider: string;
  displayName: string;
}

/** `local-llm` reads as "Local". */
export function formatAiModelLabel({
  provider,
  displayName,
}: LabelledAiModel): string {
  const [shortProvider] = provider.split('-');
  return `${firstToUpperCase(shortProvider || provider)} - ${displayName}`;
}

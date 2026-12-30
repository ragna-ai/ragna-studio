import { flattenExtensions, type AnyExtension, type EnableRules } from '@tiptap/core';

/** Without `markShortcuts`, marks lose their shortcuts; nodes keep theirs. */
export function getEnabledRuleExtensions(
  extensions: AnyExtension[],
  markShortcuts: boolean,
): EnableRules {
  if (markShortcuts) return true;
  return flattenExtensions(extensions)
    .filter((extension) => extension.type !== 'mark')
    .map((extension) => extension.name);
}

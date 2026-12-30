import type { InputSource } from '~/features/workflow/lib/step-neighbours';

type Translate = (key: string, params?: Record<string, string>) => string;

export function inputSourceLabel(source: InputSource, t: Translate): string {
  return source.kind === 'run'
    ? t('workflow.transform.inputFromRun')
    : t('workflow.transform.inputFrom', { name: source.names.join(', ') });
}

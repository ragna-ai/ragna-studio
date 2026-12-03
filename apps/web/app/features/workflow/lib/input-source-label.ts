import type { InputSource } from '~/features/workflow/lib/step-neighbours';

type Translate = (key: string, params?: Record<string, string>) => string;

/** The chip text for a step's input: the run input, or the steps it takes their output from. */
export function inputSourceLabel(source: InputSource, t: Translate): string {
  return source.kind === 'run'
    ? t('workflow.transform.inputFromRun')
    : t('workflow.transform.inputFrom', { name: source.names.join(', ') });
}

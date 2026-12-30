export interface RunErrorWords {
  titleKey: string;
  descriptionKey?: string;
  rawMessage?: string;
}

const TIME_LIMIT_PATTERN = /time(d)?[ -]?out|time limit|aborted/i;

export function describeRunError(error: string): RunErrorWords {
  if (TIME_LIMIT_PATTERN.test(error)) {
    return {
      titleKey: 'workflow.runStep.error.timeoutTitle',
      descriptionKey: 'workflow.runStep.error.timeoutDescription',
    };
  }
  return { titleKey: 'workflow.runStep.error.failedTitle', rawMessage: error };
}

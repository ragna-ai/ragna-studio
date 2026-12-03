export interface RunErrorWords {
  titleKey: string;
  /** Set for errors we can explain; the raw message is shown otherwise. */
  descriptionKey?: string;
  rawMessage?: string;
}

const TIME_LIMIT_PATTERN = /time(d)?[ -]?out|time limit|aborted/i;

/** A step's stored error as a title and description a person can read. */
export function describeRunError(error: string): RunErrorWords {
  if (TIME_LIMIT_PATTERN.test(error)) {
    return {
      titleKey: 'workflow.runStep.error.timeoutTitle',
      descriptionKey: 'workflow.runStep.error.timeoutDescription',
    };
  }
  return { titleKey: 'workflow.runStep.error.failedTitle', rawMessage: error };
}

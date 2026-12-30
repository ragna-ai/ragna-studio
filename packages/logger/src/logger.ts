import { config } from '@repo/config';
import { createConsola } from 'consola';

/* 0 fatal/error, 1 warn, 2 normal, 3 info, 4 debug, 5 trace, -999 silent, +999 verbose. */

const getConsolaLogLevel = (level: string) => {
  switch (level) {
    case 'trace':
      return 5;
    case 'debug':
      return 4;
    case 'info':
      return 3;
    case 'normal':
      return 2;
    case 'warn':
      return 1;
    case 'error':
      return 0;
    default:
      return 3;
  }
};

export const logger = createConsola({
  level: getConsolaLogLevel(config.logLevel),
  formatOptions: {
    columns: 1,
    colors: true,
    compact: false,
    date: true,
  },
});

interface DateFormattingReporter {
  formatDate: (date: Date) => string;
}

const isDateFormattingReporter = (reporter: object): reporter is DateFormattingReporter =>
  'formatDate' in reporter && typeof reporter.formatDate === 'function';

// consola's reporters print only the time, so patch them to include the date.
for (const reporter of logger.options.reporters) {
  if (isDateFormattingReporter(reporter)) {
    reporter.formatDate = (date) => date.toLocaleString();
  }
}

export const logError = (name: string, error: unknown) => {
  if (error instanceof Error) {
    logger.error(`${name}: ${error.message}`);
  } else {
    logger.error(`${name}: Unknown error`, error);
  }
};

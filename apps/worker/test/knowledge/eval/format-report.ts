import type { Comparison } from './compare';
import type { EvalQuestion, EvalReport, MetricSummary } from './eval.types';

const TABLE_HEADER = ['group', 'n', 'hit@8', 'recall@8', 'mrr@8', 'chars/q'];

function summaryRow(name: string, summary: MetricSummary): string[] {
  return [
    name,
    String(summary.questions),
    summary.hitAtLimit.toFixed(3),
    summary.recallAtLimit.toFixed(3),
    summary.mrrAtLimit.toFixed(3),
    String(Math.round(summary.averageCharsReturned)),
  ];
}

function renderTable(rows: string[][]): string {
  const widths = TABLE_HEADER.map((_, column) =>
    Math.max(...rows.map((row) => (row[column] ?? '').length)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

export function formatSummaryTable(report: EvalReport): string {
  const rows = [
    TABLE_HEADER,
    summaryRow('overall', report.overall),
    ...Object.entries(report.byKind).map(([kind, summary]) => summaryRow(`kind: ${kind}`, summary)),
    ...Object.entries(report.byLanguagePair).map(([pair, summary]) =>
      summaryRow(`pair: ${pair}`, summary),
    ),
  ];
  return renderTable(rows);
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ');
}

export function formatMisses(report: EvalReport, questions: EvalQuestion[]): string {
  const questionById = new Map(questions.map((question) => [question.id, question]));
  const blocks = report.questions
    .filter((result) => !result.hit)
    .map((result) => {
      const question = questionById.get(result.id);
      const passages = result.topPassages.map(
        (passage, index) => `    ${index + 1}. ${oneLine(passage)}`,
      );
      return [
        `${result.id} [${result.kind}, ${result.languagePair}] ${question?.question ?? ''}`,
        ...(question?.answers.map((span) => `  expected: ${oneLine(span)}`) ?? []),
        ...passages,
      ].join('\n');
    });
  return blocks.length === 0 ? 'No misses.' : `Misses:\n\n${blocks.join('\n\n')}`;
}

export function formatComparison(comparison: Comparison): string {
  return [
    `fixed (${comparison.fixed.length}): ${comparison.fixed.join(', ') || '-'}`,
    `broken (${comparison.broken.length}): ${comparison.broken.join(', ') || '-'}`,
    `McNemar exact two-sided p on hit@8: ${comparison.pValue.toFixed(4)}`,
  ].join('\n');
}

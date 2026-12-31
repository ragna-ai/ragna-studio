#!/usr/bin/env node
// Validates the frontmatter of every doc under specs/ and regenerates
// specs/INDEX.md from the docs that have a status. The fields and their allowed
// values are explained in the Metadata section of specs/README.md.
// Run: pnpm specs:index (or pnpm specs:check to validate only)

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const repoDir = join(import.meta.dirname, '..');
const specsDir = join(repoDir, 'specs');
const outFile = join(specsDir, 'INDEX.md');

const FIELDS = ['type', 'status', 'status_date', 'spec_format'];
const TYPES = ['prd', 'design', 'slices', 'decision', 'reference'];
const TYPES_REQUIRING_STATUS = ['prd', 'decision'];
const SPEC_FORMATS = ['v1', 'v2'];

// Ordered by how useful they are to see first: active work, then backlog, then
// shipped reference, then dead or historical.
const STATUS_LABELS = {
  'in-progress': 'In progress',
  decided: 'Decided',
  proposed: 'Proposed',
  implemented: 'Implemented',
  deferred: 'Deferred',
  superseded: 'Superseded',
};
const STATUSES = Object.keys(STATUS_LABELS);

const FIELD_LINE = /^([a-z_]+): (\S(?:.*\S)?)$/;
const HEADING_LINE = /^#\s+(.+)/;

function findDocs(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return findDocs(path);
    const isDoc = entry.name.endsWith('.md') && !['INDEX.md', 'README.md'].includes(entry.name);
    return isDoc ? [path] : [];
  });
}

function parseFrontmatter(lines) {
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end === -1) {
    const problem = {
      field: 'frontmatter',
      fix: 'missing. Start the file on line 1 with a block between two "---" lines.',
    };
    return { fields: undefined, problems: [problem], body: lines };
  }

  const fields = new Map();
  const problems = [];
  for (const line of lines.slice(1, end)) {
    const [, key, value] = FIELD_LINE.exec(line) ?? [];
    if (!key) {
      problems.push({ field: 'frontmatter', fix: `cannot read "${line}". Write "key: value".` });
    } else if (fields.has(key)) {
      problems.push({ field: key, fix: 'set twice. Keep one line.' });
    } else {
      fields.set(key, value);
    }
  }
  return { fields, problems, body: lines.slice(end + 1) };
}

function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function validateFields(fields) {
  const problems = [];
  const report = (field, fix) => problems.push({ field, fix });
  const type = fields.get('type');
  const status = fields.get('status');
  const statusDate = fields.get('status_date');
  const specFormat = fields.get('spec_format');

  for (const key of fields.keys()) {
    if (!FIELDS.includes(key)) report(key, `unknown field. Remove it or use ${FIELDS.join(', ')}.`);
  }

  if (status !== undefined && !STATUSES.includes(status)) {
    report('status', `invalid value "${status}". Use ${STATUSES.join(', ')}.`);
  }
  if (statusDate !== undefined && !isCalendarDate(statusDate)) {
    report('status_date', `invalid date "${statusDate}". Use a real date as YYYY-MM-DD.`);
  }
  if (specFormat !== undefined && !SPEC_FORMATS.includes(specFormat)) {
    report('spec_format', `invalid value "${specFormat}". Use ${SPEC_FORMATS.join(' or ')}.`);
  }
  if (status !== undefined && statusDate === undefined) {
    report('status_date', 'missing. Add the date of the last status change.');
  }
  if (status === undefined && statusDate !== undefined) {
    report('status_date', 'not allowed without a status. Remove it or add status.');
  }

  if (!TYPES.includes(type)) {
    const found = type === undefined ? 'missing' : `invalid value "${type}"`;
    report('type', `${found}. Use ${TYPES.join(', ')}.`);
    return problems;
  }

  if (status === undefined && TYPES_REQUIRING_STATUS.includes(type)) {
    report('status', `missing. A ${type} needs one of ${STATUSES.join(', ')}.`);
  }
  if (status !== undefined && type === 'reference') {
    report('status', 'not allowed on a reference doc. Remove it.');
  }
  if (specFormat === undefined && type === 'prd') {
    report('spec_format', 'missing. A new PRD uses v2.');
  }
  // Older slices docs were written as v1 specs of their own.
  const isFormatAllowed = type === 'prd' || (type === 'slices' && specFormat === 'v1');
  if (specFormat !== undefined && !isFormatAllowed) {
    report('spec_format', `not allowed on a ${type} doc. Remove it.`);
  }
  return problems;
}

function findTitle(lines) {
  const headings = lines.slice(0, 5).map((line) => HEADING_LINE.exec(line.trim()));
  return headings.find(Boolean)?.[1].trim();
}

function parseDoc(filePath) {
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
  const { fields, problems, body } = parseFrontmatter(lines);
  const path = relative(specsDir, filePath);
  return {
    path,
    title: findTitle(body) ?? path,
    status: fields?.get('status'),
    statusDate: fields?.get('status_date'),
    specFormat: fields?.get('spec_format'),
    problems: fields ? problems.concat(validateFields(fields)) : problems,
  };
}

function renderIndex(docs) {
  const lines = [
    '# Specs index',
    '',
    `Generated by \`pnpm specs:index\` on ${new Date().toISOString().slice(0, 10)}. Do not hand-edit; run the script instead.`,
    '',
    'Only docs with a `status` in their frontmatter are listed here, per the',
    'Metadata section of [README.md](./README.md). Reference material',
    '(known-issues, strategy notes, reviews) has no status and is intentionally',
    'left out. Sections are ordered by how actionable the status is: active',
    'work first, shipped reference and dead/historical docs last.',
    '',
  ];

  for (const status of STATUSES) {
    const items = docs.filter((doc) => doc.status === status);
    if (items.length === 0) continue;
    items.sort((a, b) => a.path.localeCompare(b.path));
    lines.push(`## ${STATUS_LABELS[status]}`, '');
    lines.push('| Doc | Status date | Format |', '| --- | --- | --- |');
    for (const doc of items) {
      lines.push(`| [${doc.title}](./${doc.path}) | ${doc.statusDate} | ${doc.specFormat ?? ''} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

const docs = findDocs(specsDir).map(parseDoc);
const errors = docs.flatMap((doc) =>
  doc.problems.map(({ field, fix }) => `specs/${doc.path}: ${field}: ${fix}`),
);

if (errors.length > 0) {
  console.error(errors.sort().join('\n'));
  console.error(`\n${errors.length} problem(s). See the Metadata section of specs/README.md.`);
  process.exit(1);
}

if (process.argv.includes('--check')) {
  console.log(`Checked ${docs.length} docs, all valid.`);
} else {
  const indexed = docs.filter((doc) => doc.status);
  writeFileSync(outFile, renderIndex(indexed));
  console.log(`Wrote ${relative(process.cwd(), outFile)} (${indexed.length} docs indexed)`);
}

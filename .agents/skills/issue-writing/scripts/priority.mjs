#!/usr/bin/env node
// Sets, checks and lists the organization's "Priority" issue field, which `gh issue edit` can't do.

import { execFileSync } from 'node:child_process';

const OWNER = 'ragna-ai';
const REPO = 'ragna-studio';
const FIELD = 'Priority';
const USAGE = `Usage:
  priority.mjs set <issue> <priority>
  priority.mjs check <issue>
  priority.mjs list <priority|none>
  priority.mjs review`;

const FIELD_VALUES = `issueFieldValues(first: 20) {
  nodes { ... on IssueFieldSingleSelectValue { name field { ... on IssueFieldSingleSelect { name } } } }
}`;

function graphql(query, variables = {}) {
  const args = Object.entries(variables).flatMap(([name, value]) => [
    typeof value === 'number' ? '-F' : '-f',
    `${name}=${value}`,
  ]);
  try {
    const output = execFileSync('gh', ['api', 'graphql', '-f', `query=${query}`, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      // A page of 100 issue texts is larger than the 1 MB default.
      maxBuffer: 64 * 1024 * 1024,
    });
    return JSON.parse(output).data;
  } catch (error) {
    return fail(`GitHub request failed: ${error.stderr?.trim() || error.message}`);
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readPriority(issue) {
  return issue.issueFieldValues.nodes.find((value) => value.field?.name === FIELD)?.name ?? null;
}

function getIssue(number) {
  const { repository } = graphql(
    `query($number: Int!) { repository(owner: "${OWNER}", name: "${REPO}") {
      issue(number: $number) { id title body issueType { name }
        labels(first: 20) { nodes { name description } } ${FIELD_VALUES} } } }`,
    { number },
  );
  return repository.issue;
}

function getPriorityField() {
  const { organization } = graphql(
    `{ organization(login: "${OWNER}") { issueFields(first: 50) {
      nodes { ... on IssueFieldSingleSelect { id name options { id name } } } } } }`,
  );
  return (
    organization.issueFields.nodes.find((field) => field.name === FIELD) ??
    fail(`The organization has no "${FIELD}" field.`)
  );
}

function findOption(field, priority) {
  return (
    field.options.find(({ name }) => name.toLowerCase() === priority.toLowerCase()) ??
    fail(`Unknown priority "${priority}". Use ${field.options.map(({ name }) => name).join(', ')}.`)
  );
}

function setPriority(number, priority) {
  const field = getPriorityField();
  const option = findOption(field, priority);

  const issue = getIssue(number);
  graphql(
    `mutation($issue: ID!, $field: ID!, $option: ID!) { setIssueFieldValue(input: {
      issueId: $issue, issueFields: [{ fieldId: $field, singleSelectOptionId: $option }]
    }) { clientMutationId } }`,
    { issue: issue.id, field: field.id, option: option.id },
  );

  const saved = readPriority(getIssue(number));
  if (saved !== option.name) fail(`#${number} still has the priority ${saved ?? 'none'}.`);
  console.log(`#${number} ${readPriority(issue) ?? 'none'} -> ${saved}: ${issue.title}`);
}

function readAssessment(body) {
  const section = body.split(/^## Assessment\s*$/m)[1]?.split(/^## /m)[0];
  if (section === undefined) return null;
  return { priority: section.match(/^- \*\*Priority:\*\* (\w+)/m)?.[1] ?? null };
}

function findProblems(issue) {
  const priority = readPriority(issue);
  const assessment = readAssessment(issue.body);
  const hasAreaLabel = issue.labels.nodes.some(({ description }) => description?.startsWith('Area:'));

  const problems = [];
  if (!issue.issueType) problems.push('No type. Fix: gh issue edit <N> --type <type>');
  if (!hasAreaLabel) problems.push('No area label. Fix: gh issue edit <N> --add-label <area>');
  if (!priority) problems.push('No priority. Fix: priority.mjs set <N> <priority>');
  if (!assessment) problems.push('No "## Assessment" section. Only fine for an older Low issue.');
  if (assessment && assessment.priority !== priority) {
    problems.push(
      `The assessment says ${assessment.priority ?? 'nothing'}, the field says ${priority ?? 'nothing'}.`,
    );
  }
  return problems;
}

function check(number) {
  const issue = getIssue(number);
  const problems = findProblems(issue);
  console.log(
    `#${number} [${issue.issueType?.name ?? 'no type'}, ${readPriority(issue) ?? 'none'}] ${issue.title}`,
  );
  if (problems.length > 0) fail(problems.map((problem) => `  - ${problem}`).join('\n'));
  console.log('  OK');
}

function listOpenIssues() {
  const issues = [];
  let after = null;
  do {
    const { repository } = graphql(
      `query($after: String) { repository(owner: "${OWNER}", name: "${REPO}") {
        issues(states: OPEN, first: 100, after: $after) {
          pageInfo { hasNextPage endCursor } nodes { number title body ${FIELD_VALUES} } } } }`,
      after ? { after } : {},
    );
    const { nodes, pageInfo } = repository.issues;
    issues.push(...nodes.map((node) => ({ ...node, priority: readPriority(node) })));
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (after);
  return issues;
}

function printGroup(heading, issues, readDetail = () => null) {
  console.log(`\n${heading} (${issues.length})`);
  for (const issue of issues) {
    console.log(`  #${issue.number} [${issue.priority ?? 'none'}] ${issue.title}`);
    const detail = readDetail(issue);
    if (detail) console.log(`      ${detail}`);
  }
}

function readOpenRisk({ body }) {
  return body.match(/^- \*\*Risk:\*\* (?!none\b)(.+)/im)?.[1].trim() ?? null;
}

function list(priority) {
  const wanted = priority === 'none' ? null : findOption(getPriorityField(), priority).name;
  printGroup(
    wanted ?? 'Without a priority',
    listOpenIssues().filter((issue) => issue.priority === wanted),
  );
}

function review() {
  const issues = listOpenIssues();
  const isAssessed = ({ body }) => readAssessment(body) !== null;
  const isLegalOpen = ({ body }) => /^- \*\*Legal:\*\*.*to be confirmed/m.test(body);

  console.log(`${issues.length} open issues`);
  printGroup(
    'Without a priority',
    issues.filter(({ priority }) => priority === null),
  );
  printGroup(
    'Urgent and High',
    issues.filter(({ priority }) => priority === 'Urgent' || priority === 'High'),
  );
  printGroup('Open risks', issues.filter(readOpenRisk), readOpenRisk);
  printGroup('Legal duty to be confirmed', issues.filter(isLegalOpen));
  printGroup(
    'Above Low without an assessment',
    issues.filter((issue) => issue.priority && issue.priority !== 'Low' && !isAssessed(issue)),
  );
}

const [command, target, priority] = process.argv.slice(2);
const isIssueNumber = /^\d+$/.test(target ?? '');

if (command === 'set' && isIssueNumber && priority) setPriority(Number(target), priority);
else if (command === 'check' && isIssueNumber) check(Number(target));
else if (command === 'list' && target) list(target);
else if (command === 'review') review();
else fail(USAGE);

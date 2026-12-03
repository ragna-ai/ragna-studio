import { describe, expect, test } from 'bun:test';
import { createMarkdownManager } from './markdown-manager';
import { parseTemplate, serializeTemplate } from '../src/template-input';

const roundTrip = (template: string) => serializeTemplate(parseTemplate(template));

describe('template round trip', () => {
  test.each([
    ['empty text', ''],
    ['text without placeholders', 'Hello world'],
    ['one input', '{{input}}'],
    ['one input inside text', 'Summary: {{input}} (end)'],
    ['several inputs', '{{input}} and {{input}}{{input}}'],
    ['other placeholders as text', 'Hi {{name}}, {{ other }} and {{input}}'],
    ['newlines', 'one\ntwo\n\nfour'],
    ['leading and trailing newlines', '\nbody\n'],
    ['inputs on their own lines', '{{input}}\n{{input}}'],
    ['markdown characters', '# not a heading *or* **bold** <b>'],
  ])('keeps %s unchanged', (_name, template) => {
    expect(roundTrip(template)).toBe(template);
  });

  test('writes a spaced input placeholder in its short form', () => {
    expect(roundTrip('a {{ input }} b')).toBe('a {{input}} b');
  });

  test('turns Windows line breaks into newlines', () => {
    expect(roundTrip('a\r\nb')).toBe('a\nb');
  });
});

describe('parseTemplate', () => {
  test('makes one chip per input and keeps other placeholders as text', () => {
    const doc = parseTemplate('x {{input}} {{name}}');
    expect(doc.content?.[0]?.content).toEqual([
      { type: 'text', text: 'x ' },
      { type: 'templateInput' },
      { type: 'text', text: ' {{name}}' },
    ]);
  });

  test('makes one paragraph per line, empty lines without content', () => {
    const doc = parseTemplate('a\n\nb');
    expect(doc.content?.map((paragraph) => paragraph.content?.length ?? 0)).toEqual([1, 0, 1]);
  });
});

describe('input chip in markdown', () => {
  const manager = createMarkdownManager('prompt', { chipClass: '', label: 'Input' });
  const roundTripMarkdown = (markdown: string) => manager.serialize(manager.parse(markdown));

  test.each([
    ['one input', '{{input}}'],
    ['input inside text', 'Check {{input}} against the terms.'],
    ['input in a list', '- {{input}}\n- other'],
    ['other placeholders', 'Hi {{name}} and {{input}}'],
    ['no input', 'Plain **text** only'],
    ['several inputs', '{{input}} and {{input}}\n\n{{input}}'],
    ['formatting', '**Check** {{input}} and *compare* it'],
    ['bold beside', '**Check** {{input}} *now*'],
    ['code beside bold', '**bold** `{{input}}` *it*'],
    ['code in a list', '- `{{input}}`\n- {{input}}'],
    ['inline code', 'Write `{{input}}` literally'],
    ['code block', '```\n{{input}}\n```'],
    ['input next to code', '{{input}} then `{{input}}`'],
  ])('keeps %s unchanged', (_name, markdown) => {
    expect(roundTripMarkdown(markdown)).toBe(markdown);
  });

  test('keeps the text bold around a chip, but the chip carries no mark', () => {
    expect(roundTripMarkdown('**Check {{input}} now**')).toBe('**Check** {{input}} **now**');
  });

  test('keeps code literal', () => {
    const json = JSON.stringify(manager.parse('`{{input}}`\n\n```\n{{input}}\n```'));
    expect(json).not.toContain('"templateInput"');
  });

  test('parses the placeholder into a chip', () => {
    const doc = manager.parse('a {{input}} b');
    expect(JSON.stringify(doc)).toContain('"templateInput"');
  });
});

import { describe, expect, test } from 'bun:test';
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

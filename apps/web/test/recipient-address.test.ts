import { describe, expect, it } from 'vitest';
import {
  commitRecipientText,
  isRecipientAddress,
  pastedRecipientList,
  splitRecipientText,
} from '~/features/email/lib/recipients/recipient-address';

const ada = 'ada@example.test';
const bob = 'bob@example.test';

describe('isRecipientAddress', () => {
  it.each([
    'ada@example.test',
    '  ada@example.test  ',
    'a.b+c@mail.example.co.uk',
  ])('accepts %j', (value) => {
    expect(isRecipientAddress(value)).toBe(true);
  });

  it.each([
    '',
    'ada',
    'ada@',
    'ada@example',
    '@example.test',
    'ada @example.test',
    'Ada <ada@example.test>',
    'ada@example.test bob@example.test',
  ])('refuses %j', (value) => {
    expect(isRecipientAddress(value)).toBe(false);
  });
});

describe('splitRecipientText', () => {
  it.each([
    ['a comma', `${ada},${bob}`],
    ['a semicolon', `${ada}; ${bob}`],
    ['a newline', `${ada}\n${bob}`],
    ['a Windows newline', `${ada}\r\n${bob}`],
    ['repeated and trailing separators', `${ada},, ;\n${bob},`],
  ])('splits on %s', (_label, text) => {
    expect(splitRecipientText(text)).toEqual([ada, bob]);
  });

  it('keeps a comma inside a quoted name', () => {
    expect(splitRecipientText(`"Lovelace, Ada" <${ada}>, ${bob}`)).toEqual([
      `"Lovelace, Ada" <${ada}>`,
      bob,
    ]);
  });

  it('returns nothing for empty text', () => {
    expect(splitRecipientText('  \n ')).toEqual([]);
  });
});

describe('commitRecipientText', () => {
  it('adds several addresses', () => {
    expect(commitRecipientText([], `${ada}, ${bob}`)).toEqual({
      recipients: [ada, bob],
      rest: '',
    });
  });

  it.each([
    `Ada Lovelace <${ada}>`,
    `"Lovelace, Ada" <${ada}>`,
    `<${ada}>`,
    `"Ada \\"the first\\"" <${ada}>`,
    `  ${ada}  `,
  ])('takes the address out of %j', (text) => {
    expect(commitRecipientText([], text)).toEqual({
      recipients: [ada],
      rest: '',
    });
  });

  it('adds the valid addresses and leaves the invalid ones as typed', () => {
    const result = commitRecipientText([], `${ada}, nope; Bob <bob@>\n${bob}`);

    expect(result).toEqual({
      recipients: [ada, bob],
      rest: 'nope, Bob <bob@>',
    });
  });

  it('adds each address once, whatever its capitals', () => {
    const result = commitRecipientText(
      [ada],
      `ADA@example.test, ${bob}, Bob <${bob}>`,
    );

    expect(result).toEqual({ recipients: [ada, bob], rest: '' });
  });

  it('returns the same list when nothing is added', () => {
    const recipients = [ada];

    expect(commitRecipientText(recipients, '').recipients).toBe(recipients);
    expect(commitRecipientText(recipients, ada).recipients).toBe(recipients);
    expect(commitRecipientText(recipients, 'nope').recipients).toBe(recipients);
  });

  it('leaves nothing for empty text', () => {
    expect(commitRecipientText([ada], '   ')).toEqual({
      recipients: [ada],
      rest: '',
    });
  });
});

describe('pastedRecipientList', () => {
  const paste = (
    text: string,
    pasted: string,
    start = text.length,
    end = start,
  ) =>
    pastedRecipientList({
      text,
      selectionStart: start,
      selectionEnd: end,
      pasted,
    });

  it('returns the list when several addresses are pasted into an empty field', () => {
    expect(paste('', `${ada}\n${bob}`)).toBe(`${ada}\n${bob}`);
  });

  it('completes a half typed address with the start of a pasted list', () => {
    expect(paste('ada@', `example.test, ${bob}`)).toBe(
      `ada@example.test, ${bob}`,
    );
  });

  it('keeps a complete typed address apart from the pasted list', () => {
    expect(
      commitRecipientText([], paste(ada, `${bob}, c@example.test`) ?? '')
        .recipients,
    ).toEqual([ada, bob, 'c@example.test']);
  });

  it('replaces the selected text', () => {
    expect(paste('nope', `${ada}, ${bob}`, 0, 4)).toBe(`${ada}, ${bob}`);
  });

  it.each([
    ['part of an address', 'example.test'],
    ['one address', ada],
    ['one address with a quoted name', `"Lovelace, Ada" <${ada}>`],
    ['a name with a comma', 'Lovelace, Ada'],
    ['empty text', ''],
  ])('leaves %s to the normal paste', (_label, pasted) => {
    expect(paste('ada@', pasted)).toBeNull();
  });
});

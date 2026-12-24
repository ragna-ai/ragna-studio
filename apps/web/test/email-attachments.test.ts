import { describe, expect, it } from 'vitest';
import {
  EMAIL_MAX_TOTAL_ATTACHMENT_BYTES,
  totalAttachmentBytes,
} from '~/features/email/lib/email-attachment-limits';
import { splitFileName } from '~/features/email/lib/file-name';
import { formatFileSize } from '~/features/email/lib/file-size';

const MB = 1024 * 1024;

describe('formatFileSize', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [1536, '2 KB'],
    [MB, '1.0 MB'],
    [31.4 * MB, '31.4 MB'],
    [1500 * MB, '1500.0 MB'],
  ])('formats %d bytes', (bytes, expected) => {
    expect(formatFileSize(bytes, 'en-UK')).toBe(expected);
  });

  it('uses the decimal sign of the locale', () => {
    expect(formatFileSize(31.4 * MB, 'de-DE')).toBe('31,4 MB');
  });

  it('rounds a total just over the limit up', () => {
    const justOver = EMAIL_MAX_TOTAL_ATTACHMENT_BYTES + 1;

    expect(formatFileSize(justOver, 'en-UK', 'up')).toBe('25.1 MB');
  });

  it('keeps an exact total when rounding up', () => {
    expect(formatFileSize(25.5 * MB, 'en-UK', 'up')).toBe('25.5 MB');
  });
});

describe('totalAttachmentBytes', () => {
  it('adds up all attachments', () => {
    expect(totalAttachmentBytes([{ size: 2 }, { size: 3 }])).toBe(5);
  });

  it('is zero without attachments', () => {
    expect(totalAttachmentBytes([])).toBe(0);
  });
});

describe('splitFileName', () => {
  it.each([
    ['offer.pdf', 'offer', '.pdf'],
    ['report.final.v2.docx', 'report.final.v2', '.docx'],
    ['README', 'README', ''],
    ['.gitignore', '.gitignore', ''],
    ['notes.', 'notes.', ''],
    ['data.abcdefghij', 'data', '.abcdefghij'],
    ['data.abcdefghijk', 'data.abcdefghijk', ''],
  ])('splits %j', (name, stem, extension) => {
    expect(splitFileName(name)).toEqual({ stem, extension });
  });
});

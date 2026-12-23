import {
  organizationNameSchema,
  userNameSchema,
} from '@repo/utils/field-schemas';
import { describe, expect, test } from 'vitest';
import { translatedNameSchema } from '../app/lib/translated-name-schema';

function translate(key: string, named?: Record<string, number | bigint>) {
  return named?.max ? `${key} ${named.max}` : key;
}

function messagesFor(schema: typeof userNameSchema, name: string) {
  const result = translatedNameSchema(schema, translate).safeParse(name);
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe('translatedNameSchema', () => {
  test('asks for a name when it is blank', () => {
    expect(messagesFor(userNameSchema, '   ')).toEqual(['common.nameRequired']);
  });

  test('names the maximum of the shared schema when the name is too long', () => {
    expect(messagesFor(organizationNameSchema, 'a'.repeat(101))).toEqual([
      'common.maxLength 100',
    ]);
  });

  test('accepts a name the shared schema accepts after trimming', () => {
    expect(messagesFor(userNameSchema, `  ${'a'.repeat(100)}  `)).toEqual([]);
  });
});

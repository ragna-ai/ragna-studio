import * as z from 'zod';

/** The version a sent text is based on. Left out, the text overwrites what is stored. */
export const expectedTextVersionSchema = z.int().positive().optional();

type SentWithItsTextRule<Body> = [(body: Body) => boolean, { path: string[]; message: string }];

/** `refine` arguments: an expected version is only valid next to the text it belongs to. */
export function isSentWithItsText<Text extends string, Version extends string>(
  textField: Text,
  versionField: Version,
): SentWithItsTextRule<Partial<Record<Text | Version, unknown>>> {
  return [
    (body) => body[versionField] === undefined || body[textField] !== undefined,
    { path: [versionField], message: `${versionField} requires ${textField}` },
  ];
}

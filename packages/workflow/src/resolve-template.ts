const PLACEHOLDER_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

export type TemplateContext = {
  input: string;
};

/** Unknown placeholders become empty rather than throwing. */
export function resolveTemplate(template: string, ctx: TemplateContext): string {
  return template.replace(PLACEHOLDER_PATTERN, (_match, placeholder: string) =>
    resolvePlaceholder(placeholder, ctx),
  );
}

function resolvePlaceholder(placeholder: string, ctx: TemplateContext): string {
  if (placeholder === 'input') {
    return ctx.input;
  }
  return '';
}

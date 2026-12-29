import slop from 'eslint-plugin-slop';

const preferJsdoc = slop.rules['prefer-jsdoc'];

/** The upstream rule also reports section headers. A blank line after the comment marks it as one. */
const attachedJsdoc = {
  meta: preferJsdoc.meta,
  create(context) {
    const { lines } = context.sourceCode;

    function reportAttachedComment(descriptor) {
      const nextLine = lines[descriptor.loc.end.line] ?? '';
      if (nextLine.trim() !== '') context.report(descriptor);
    }

    return preferJsdoc.create(Object.create(context, { report: { value: reportAttachedComment } }));
  },
};

export default {
  meta: { name: 'comments' },
  rules: { 'attached-jsdoc': attachedJsdoc },
};

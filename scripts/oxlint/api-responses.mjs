const RESPONSE_MAPPER = /^to[A-Z]\w*Response$/;
const DTO_MAPPER = /^to[A-Z]\w*Dto$/;

function isCallOf(node, namePattern) {
  return (
    node?.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    namePattern.test(node.callee.name)
  );
}

function isJsonResponse(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.name === 'c' &&
    node.callee.property.name === 'json'
  );
}

/** The `c.json(...)` call whose body contains the node, if any. */
function findEnclosingJsonResponse(node) {
  for (let child = node; child.parent; child = child.parent) {
    const { parent } = child;
    if (isJsonResponse(parent) && parent.arguments[0]?.range[0] === child.range[0]) return parent;
  }
  return null;
}

const mappedJsonResponse = {
  create(context) {
    return {
      CallExpression(node) {
        if (!isJsonResponse(node) || isCallOf(node.arguments[0], RESPONSE_MAPPER)) return;
        context.report({
          node,
          message: 'Pass a to<Name>Response(...) call from src/responses to c.json.',
        });
      },
      AwaitExpression(node) {
        const jsonResponse = findEnclosingJsonResponse(node);
        // Any other body is already reported above.
        if (!jsonResponse || !isCallOf(jsonResponse.arguments[0], RESPONSE_MAPPER)) return;
        context.report({
          node,
          message: 'Assign the awaited value to a const first, then pass it to the mapper.',
        });
      },
    };
  },
};

const noRecordSpread = {
  create(context) {
    return {
      SpreadElement(node) {
        if (node.parent.type !== 'ObjectExpression' || isCallOf(node.argument, DTO_MAPPER)) return;
        context.report({
          node,
          message: 'Name each field, or spread a to<Name>Dto(...) call.',
        });
      },
    };
  },
};

export default {
  meta: { name: 'api-responses' },
  rules: {
    'mapped-json-response': mappedJsonResponse,
    'no-record-spread': noRecordSpread,
  },
};

import { describe, it } from 'node:test';
import { RuleTester } from 'oxlint/plugins-dev';
import apiResponses from './api-responses.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester();

const UNMAPPED_BODY = 'Pass a to<Name>Response(...) call from src/responses to c.json.';
const NESTED_AWAIT = 'Assign the awaited value to a const first, then pass it to the mapper.';
const RECORD_SPREAD = 'Name each field, or spread a to<Name>Dto(...) call.';

ruleTester.run('mapped-json-response', apiResponses.rules['mapped-json-response'], {
  valid: [
    'c.json(toAgentResponse(agent));',
    'c.json(toAgentResponse(agent), 201);',
    'response.json();',
    'async function load() { const agent = await getAgent(); return c.json(toAgentResponse(agent)); }',
  ],
  invalid: [
    { code: 'c.json(agent);', errors: [{ message: UNMAPPED_BODY }] },
    { code: 'c.json({ agent });', errors: [{ message: UNMAPPED_BODY }] },
    { code: 'c.json(toAgentDto(agent));', errors: [{ message: UNMAPPED_BODY }] },
    {
      code: 'async function load() { return c.json(toAgentResponse(await getAgent())); }',
      errors: [{ message: NESTED_AWAIT }],
    },
    {
      code: 'async function load() { return c.json(await getAgent()); }',
      errors: [{ message: UNMAPPED_BODY }],
    },
  ],
});

ruleTester.run('no-record-spread', apiResponses.rules['no-record-spread'], {
  valid: [
    'const response = { id: agent.id };',
    'const response = { ...toAgentDto(agent), tools };',
    'const ids = [...agentIds];',
  ],
  invalid: [
    { code: 'const response = { ...agent };', errors: [{ message: RECORD_SPREAD }] },
    {
      code: 'const response = { ...toAgentResponse(agent) };',
      errors: [{ message: RECORD_SPREAD }],
    },
  ],
});

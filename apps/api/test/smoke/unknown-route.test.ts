import { describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { app } from '../../src/app';

// A leaked path-less middleware would hide 404s.
describe('unknown routes', () => {
  test('return 404 without an origin header', async () => {
    const response = await app.request('/does-not-exist');

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

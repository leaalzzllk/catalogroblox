'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { authenticateAfterliv } = require('../src/middleware/afterlivAuth');

function invokeMiddleware({ token, playerId, userId, configuredToken }) {
  const previousToken = process.env.AFTERLIV_API_TOKEN;
  if (configuredToken === undefined) delete process.env.AFTERLIV_API_TOKEN;
  else process.env.AFTERLIV_API_TOKEN = configuredToken;

  const request = {
    body: userId === undefined ? {} : { userId },
    query: {},
    params: {},
    get(name) {
      if (name.toLowerCase() === 'authorization') return token ? `Bearer ${token}` : '';
      if (name.toLowerCase() === 'x-afterliv-player-id') return playerId || '';
      return '';
    },
  };
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
  let calledNext = false;
  authenticateAfterliv(request, response, () => {
    calledNext = true;
  });
  if (previousToken === undefined) delete process.env.AFTERLIV_API_TOKEN;
  else process.env.AFTERLIV_API_TOKEN = previousToken;
  return { request, response, calledNext };
}

test('AFTERLIV auth requires a server token and a valid player identifier', () => {
  const configuredToken = 'a'.repeat(40);

  assert.equal(invokeMiddleware({ configuredToken: undefined }).response.statusCode, 503);
  assert.equal(invokeMiddleware({
    configuredToken,
    token: 'wrong-token',
    playerId: '123',
  }).response.statusCode, 401);
  assert.equal(invokeMiddleware({
    configuredToken,
    token: configuredToken,
    playerId: 'not-a-roblox-id',
  }).response.statusCode, 400);

  const valid = invokeMiddleware({
    configuredToken,
    token: configuredToken,
    playerId: '123456789',
    userId: '123456789',
  });
  assert.equal(valid.calledNext, true);
  assert.equal(valid.request.playerId, '123456789');

  const mismatch = invokeMiddleware({
    configuredToken,
    token: configuredToken,
    playerId: '123456789',
    userId: '987654321',
  });
  assert.equal(mismatch.response.statusCode, 403);
  assert.equal(mismatch.calledNext, false);
});

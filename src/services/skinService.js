'use strict';

const jsonService = require('./jsonSkinService');

module.exports = {
  ...jsonService,
  backend: 'json',
  async initialize() {},
  async health() {
    return { status: 'ok', backend: 'json' };
  },
  async close() {},
};

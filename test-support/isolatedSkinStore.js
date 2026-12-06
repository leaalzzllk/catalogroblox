'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const filePath = path.join(
  os.tmpdir(),
  `catalogroblox-skins-test-${process.pid}-${crypto.randomUUID()}.json`,
);
process.env.SKIN_DATA_FILE = filePath;

process.once('exit', () => {
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
});

module.exports = { filePath };

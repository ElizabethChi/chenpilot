const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'checkNetworkReference.cjs');
const REAL_DOC = path.join(__dirname, '..', '..', 'docs', 'NETWORK_REFERENCE.md');

function run(args, cwd) {
  try {
    const stdout = execFileSync(
      process.execPath,
      ['-r', 'ts-node/register/transpile-only', SCRIPT, ...args],
      { cwd, encoding: 'utf8' }
    );
    return { status: 0, stdout };
  } catch (error) {
    return { status: error.status ?? 1, stdout: error.stdout ?? '' };
  }
}

test('checkNetworkReference (#1270): passes against the real, committed doc', () => {
  const result = run([], path.join(__dirname, '..', '..'));
  assert.equal(result.status, 0);
  assert.match(result.stdout, /OK: doc matches source/);
});

test('checkNetworkReference (#1270): real doc contains exactly the networks SorobanNetwork defines', () => {
  const doc = fs.readFileSync(REAL_DOC, 'utf8');
  assert.match(doc, /`mainnet`/);
  assert.match(doc, /`testnet`/);
  // Only two networks are defined today — this doc must not invent a third.
  assert.equal((doc.match(/^\| `\w+` \|/gm) || []).length, 2);
});

test('checkNetworkReference (#1270): fails (non-zero exit) when the doc is stale relative to source', () => {
  const backup = fs.readFileSync(REAL_DOC, 'utf8');
  try {
    fs.writeFileSync(
      REAL_DOC,
      backup.replace(
        /<!-- GENERATED:NETWORK_REFERENCE:START -->[\s\S]*<!-- GENERATED:NETWORK_REFERENCE:END -->/,
        '<!-- GENERATED:NETWORK_REFERENCE:START -->\nSTALE CONTENT\n<!-- GENERATED:NETWORK_REFERENCE:END -->'
      )
    );
    const result = run([], path.join(__dirname, '..', '..'));
    assert.notEqual(result.status, 0);
  } finally {
    fs.writeFileSync(REAL_DOC, backup);
  }
});

test('checkNetworkReference (#1270): --write repairs a stale doc back to matching source', () => {
  const backup = fs.readFileSync(REAL_DOC, 'utf8');
  try {
    fs.writeFileSync(
      REAL_DOC,
      backup.replace(
        /<!-- GENERATED:NETWORK_REFERENCE:START -->[\s\S]*<!-- GENERATED:NETWORK_REFERENCE:END -->/,
        '<!-- GENERATED:NETWORK_REFERENCE:START -->\nSTALE CONTENT\n<!-- GENERATED:NETWORK_REFERENCE:END -->'
      )
    );
    const writeResult = run(['--write'], path.join(__dirname, '..', '..'));
    assert.equal(writeResult.status, 0);

    const checkResult = run([], path.join(__dirname, '..', '..'));
    assert.equal(checkResult.status, 0);
    assert.match(checkResult.stdout, /OK: doc matches source/);
  } finally {
    fs.writeFileSync(REAL_DOC, backup);
  }
});

test('checkNetworkReference (#1270): fails clearly when the doc is missing its marker comments', () => {
  const backup = fs.readFileSync(REAL_DOC, 'utf8');
  try {
    fs.writeFileSync(REAL_DOC, '# no markers here at all\n');
    const result = run([], path.join(__dirname, '..', '..'));
    assert.notEqual(result.status, 0);
  } finally {
    fs.writeFileSync(REAL_DOC, backup);
  }
});

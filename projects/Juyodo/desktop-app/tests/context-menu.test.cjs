const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'index.js'),
  'utf8',
);

test('Electron installs a native right-click text context menu', () => {
  assert.match(
    source,
    /webContents\.on\(\s*['"]context-menu['"]/s,
  );

  assert.match(
    source,
    /Menu\.buildFromTemplate/,
  );

  for (const role of [
    'cut',
    'copy',
    'paste',
    'selectAll',
  ]) {
    assert.match(
      source,
      new RegExp(`role:\\s*['"]${role}['"]`),
    );
  }
});

test('non-editable selected chat text can be copied', () => {
  assert.match(
    source,
    /selectionText/,
  );

  assert.match(
    source,
    /hasSelection/,
  );
});

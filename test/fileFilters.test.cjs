const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createFileFilter } = require('../dist/fileFilters');

const matches = (include = '', exclude = '') => createFileFilter({ include, exclude });

test('empty filters include every path, including dotfiles and unusual filenames', () => {
  for (const file of ['README.md', 'src/main.ts', '.hidden', 'a file ü.txt', 'line\nbreak.txt', '[file].txt']) {
    assert.equal(matches()(file), true, file);
    assert.equal(matches(' , ', ' , ')(file), true, file);
  }
});

test('simple extension exclusions match root and nested files like VS Code Search', () => {
  for (const pattern of ['*.md', '.md', '**/*.md']) {
    const filter = matches('', pattern);
    for (const file of ['README.md', 'docs/readme.md', 'deep/nested/notes.md', '.hidden.md']) {
      assert.equal(filter(file), false, `${pattern}: ${file}`);
    }
    for (const file of ['main.ts', 'docs/file.mdx', 'docs/markdown', 'docs/README.MD']) {
      assert.equal(filter(file), true, `${pattern}: ${file}`);
    }
  }
});

test('include patterns are ORed, then exclusions win', () => {
  const filter = matches(' *.ts, *.tsx, ', ' *.test.ts, generated ');
  for (const file of ['main.ts', 'src/main.tsx', 'src/part/component.ts']) {
    assert.equal(filter(file), true, file);
  }
  for (const file of ['main.js', 'src/unit.test.ts', 'generated/main.ts', 'src/generated/file.tsx']) {
    assert.equal(filter(file), false, file);
  }
});

test('folder filters match descendants at any depth without matching sibling names', () => {
  for (const pattern of ['docs', 'docs/', '**/docs/**', 'docs\\']) {
    const filter = matches(pattern);
    for (const file of ['docs/readme.md', 'docs/nested/readme.md', 'package/docs/readme.md']) {
      assert.equal(filter(file), true, `${pattern}: ${file}`);
    }
    for (const file of ['readme.md', 'my-docs/readme.md', 'docs-other/readme.md']) {
      assert.equal(filter(file), false, `${pattern}: ${file}`);
    }
  }
});

test('relative path filters default to any depth; ./ anchors to the selected repository', () => {
  assert.equal(matches('src/*.ts')('package/src/main.ts'), true);
  for (const pattern of ['./src/*.ts', '.\\src\\*.ts']) {
    const filter = matches(pattern);
    assert.equal(filter('src/main.ts'), true, pattern);
    assert.equal(filter('package/src/main.ts'), false, pattern);
    assert.equal(filter('src/nested/main.ts'), false, pattern);
  }
  assert.equal(matches('./*.md')('README.md'), true);
  assert.equal(matches('./*.md')('docs/README.md'), false);
  assert.equal(matches('./')('any/path.txt'), true);
});

test('globstars match zero or more directories and stars stay within a path segment', () => {
  const filter = matches('./src/**/file?.ts');
  for (const file of ['src/file1.ts', 'src/sub/fileA.ts', 'src/deep/nested/file2.ts']) {
    assert.equal(filter(file), true, file);
  }
  for (const file of ['src/file.ts', 'src/file12.ts', 'other/src/file1.ts']) {
    assert.equal(filter(file), false, file);
  }
  assert.equal(matches('./src/*/file.ts')('src/sub/file.ts'), true);
  assert.equal(matches('./src/*/file.ts')('src/file.ts'), false);
  assert.equal(matches('./src/*/file.ts')('src/sub/deep/file.ts'), false);
});

test('brace alternatives and character classes preserve their internal commas', () => {
  const filter = matches('{src,test}/**/*.{ts,tsx}, README.md', '**/{generated,vendor}/**');
  for (const file of ['src/main.ts', 'test/deep/component.tsx', 'README.md']) {
    assert.equal(filter(file), true, file);
  }
  for (const file of ['src/main.js', 'src/generated/file.ts', 'test/vendor/file.tsx']) {
    assert.equal(filter(file), false, file);
  }
  assert.equal(matches('*.{ts,{js,jsx}}')('nested/file.jsx'), true);
  assert.equal(matches('file[1-3].txt')('file2.txt'), true);
  assert.equal(matches('file[1-3].txt')('file4.txt'), false);
  assert.equal(matches('file[!0-9].txt')('fileA.txt'), true);
  assert.equal(matches('file[^0-9].txt')('file2.txt'), false);
  assert.equal(matches('file[a,b].txt')('file,.txt'), true);
  assert.equal(matches('file[a,b].txt')('filec.txt'), false);
  assert.equal(matches('literal[[]name[]].txt')('literal[name].txt'), true);
  assert.equal(matches('file[?][*].txt')('file?*.txt'), true);
});

test('patterns treat regex syntax literally and match spaces, Unicode and newlines', () => {
  assert.equal(matches('some file (1)+$.ts')('src/some file (1)+$.ts'), true);
  assert.equal(matches('some file (1)+$.ts')('src/some file 111.ts'), false);
  assert.equal(matches('*.md')('døcs/über.md'), true);
  assert.equal(matches('*.md')('docs/line\nbreak.md'), true);
});

test('invalid and excessive patterns report actionable validation errors', () => {
  for (const pattern of ['*.{ts,tsx', '*.ts}', 'file[abc', 'file[z-a].txt']) {
    assert.throws(() => matches(pattern), /Unmatched|Invalid character range/, pattern);
  }
  assert.throws(() => matches('{a,b}'.repeat(9)), /Too many brace alternatives/);
  assert.throws(() => matches('a'.repeat(4097)), /4096 characters/);
});

test('wildcards do not backtrack exponentially on nonmatching paths', { timeout: 1000 }, () => {
  assert.equal(matches(`${'*a'.repeat(80)}b`)('a'.repeat(240)), false);
});

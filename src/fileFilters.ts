export interface FileFilters {
  include: string;
  exclude: string;
}

type Token = string | RegExp;
type Segment = Token[] | '**';

// Commas inside brace alternatives or character classes belong to that glob.
function splitPatterns(value: string): string[] {
  const result: string[] = [];
  let start = 0;
  let braces = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === '[') {
      index = classEnd(value, index);
    } else if (character === '{') {
      braces++;
    } else if (character === '}') {
      if (--braces < 0) {
        throw new Error('Unmatched “}” in file pattern.');
      }
    } else if (character === ',' && braces === 0) {
      result.push(value.slice(start, index));
      start = index + 1;
    }
  }
  if (braces) {
    throw new Error('Unmatched “{” in file pattern.');
  }
  result.push(value.slice(start));
  return result;
}

function classEnd(value: string, start: number): number {
  let index = start + 1;
  if (value[index] === '!' || value[index] === '^') {
    index++;
  }
  if (value[index] === ']') {
    index++;
  }
  const end = value.indexOf(']', index);
  if (end < 0) {
    throw new Error('Unmatched “[” in file pattern. Use “[[]” for a literal “[”.');
  }
  return end;
}

function expandBraces(pattern: string): string[] {
  for (let start = 0; start < pattern.length; start++) {
    if (pattern[start] === '[') {
      start = classEnd(pattern, start);
    } else if (pattern[start] === '{') {
      let depth = 1;
      let end = start;
      while (depth && ++end < pattern.length) {
        if (pattern[end] === '[') {
          end = classEnd(pattern, end);
        } else if (pattern[end] === '{') {
          depth++;
        } else if (pattern[end] === '}') {
          depth--;
        }
      }
      const alternatives = splitPatterns(pattern.slice(start + 1, end));
      const expanded: string[] = [];
      for (const alternative of alternatives) {
        expanded.push(...expandBraces(pattern.slice(0, start) + alternative + pattern.slice(end + 1)));
        if (expanded.length > 256) {
          throw new Error('Too many brace alternatives. Use at most 256 expanded file patterns.');
        }
      }
      return expanded;
    }
  }
  return [pattern];
}

function compileSegment(segment: string): Segment {
  if (segment === '**') {
    return '**';
  }
  const tokens: Token[] = [];
  for (let index = 0; index < segment.length; index++) {
    const character = segment[index];
    if (character === '[') {
      const end = classEnd(segment, index);
      const content = segment.slice(index + 1, end);
      // Escape literal brackets; leave hyphens intact for ranges such as [a-z].
      const negated = content.startsWith('!') || content.startsWith('^');
      const characters = (negated ? content.slice(1) : content).replace(/[\[\]\\]/g, '\\$&');
      try {
        tokens.push(new RegExp(`^[${negated ? '^' : ''}${characters}]$`));
      } catch {
        throw new Error(`Invalid character range in “${segment}”.`);
      }
      index = end;
    } else if (character !== '*' || tokens.at(-1) !== '*') {
      tokens.push(character);
    }
  }
  return tokens;
}

function compilePatterns(value: string): Segment[][] {
  if (value.length > 4096) {
    throw new Error('File filters must be 4096 characters or fewer.');
  }
  return splitPatterns(value.replace(/\\/g, '/')).map((pattern) => pattern.trim()).filter(Boolean).flatMap((pattern) => {
    const anchored = pattern.startsWith('./') || pattern.startsWith('/');
    pattern = pattern.replace(/^(?:\.\/|\/)/, '').replace(/\/+$/, '');
    // Search accepts both .md and *.md as extension filters.
    if (!anchored && pattern.startsWith('.')) {
      pattern = `*${pattern}`;
    }
    return expandBraces(pattern).map((expanded) => [
      ...(!anchored ? ['**' as const] : []),
      ...expanded.split('/').filter(Boolean).map(compileSegment),
      '**' as const, // Matching a folder also matches its descendants.
    ]);
  });
}

function matchesSegment(tokens: Token[], value: string): boolean {
  let previous = new Uint8Array(value.length + 1);
  previous[0] = 1;
  for (const token of tokens) {
    const next = new Uint8Array(value.length + 1);
    next[0] = token === '*' ? previous[0] : 0;
    for (let index = 1; index <= value.length; index++) {
      next[index] = token === '*'
        ? previous[index] || next[index - 1]
        : previous[index - 1] && Number(token === '?' || (typeof token === 'string'
          ? token === value[index - 1] : token.test(value[index - 1])));
    }
    previous = next;
  }
  return !!previous[value.length];
}

function matchesPattern(pattern: Segment[], parts: string[]): boolean {
  // Dynamic programming avoids exponential wildcard/brace-regex backtracking.
  let previous = new Uint8Array(parts.length + 1);
  previous[0] = 1;
  for (const segment of pattern) {
    const next = new Uint8Array(parts.length + 1);
    next[0] = segment === '**' ? previous[0] : 0;
    for (let index = 1; index <= parts.length; index++) {
      next[index] = segment === '**'
        ? previous[index] || next[index - 1]
        : previous[index - 1] && Number(matchesSegment(segment, parts[index - 1]));
    }
    previous = next;
  }
  return !!previous[parts.length];
}

/** Search-style globs over Git's repository-relative, slash-separated paths. */
export function createFileFilter(filters: FileFilters): (filePath: string) => boolean {
  const includes = compilePatterns(filters.include);
  const excludes = compilePatterns(filters.exclude);
  return (filePath) => {
    const parts = filePath.split('/');
    return (!includes.length || includes.some((pattern) => matchesPattern(pattern, parts)))
      && !excludes.some((pattern) => matchesPattern(pattern, parts));
  };
}

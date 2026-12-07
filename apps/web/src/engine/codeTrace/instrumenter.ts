/**
 * Lightweight deterministic JS instrumenter.
 *
 * Tokenizes plain JS (no AST dependency) and injects trace hooks:
 * - `__tick(line)` guards every while/for/do loop and function entry
 * - `__enter` / `__exit` track the call stack with balanced try/finally wrappers
 * - `__snap` captures safe variable snapshots without TDZ crashes
 *
 * Only the offsets produced by this module are position-sensitive; everything
 * downstream consumes the already-instrumented source string.
 */

const RESERVED_IDENTIFIERS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'return', 'super',
  'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void',
  'while', 'with', 'yield', 'async', 'await', 'of', 'console', 'Math', 'Array',
  'Object', 'Number', 'String', 'Boolean', 'JSON', 'trace',
]);

interface Token {
  type: 'ident' | 'punct' | 'string' | 'other';
  value: string;
  start: number;
  end: number;
  line: number;
}

function tokenizeJs(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    // Single-line comment
    if (ch === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // String or template literal
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      const start = i;
      const startLine = line;
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (source[i] === '\n') line++;
        i++;
      }
      i = Math.min(n, i + 1);
      tokens.push({ type: 'string', value: source.slice(start, i), start, end: i, line: startLine });
      continue;
    }
    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) i++;
      tokens.push({ type: 'ident', value: source.slice(start, i), start, end: i, line });
      continue;
    }
    // Punctuation
    if ('{}()[];,='.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, start: i, end: i + 1, line });
      i++;
      continue;
    }
    tokens.push({ type: 'other', value: ch, start: i, end: i + 1, line });
    i++;
  }
  return tokens;
}

function findMatchingToken(tokens: Token[], openIdx: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    if (tokens[i].type === 'punct') {
      if (tokens[i].value === openChar) depth++;
      else if (tokens[i].value === closeChar) {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function extractTrackedVariables(tokens: Token[]): string[] {
  const vars = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type === 'ident' && (tk.value === 'let' || tk.value === 'const' || tk.value === 'var')) {
      const next = tokens[i + 1];
      if (next?.type === 'ident' && !RESERVED_IDENTIFIERS.has(next.value)) {
        vars.add(next.value);
      }
    }
    if (tk.type === 'ident' && tk.value === 'function') {
      let pIdx = i + 1;
      if (tokens[pIdx]?.type === 'ident') pIdx++;
      if (tokens[pIdx]?.value === '(') {
        const closeIdx = findMatchingToken(tokens, pIdx, '(', ')');
        if (closeIdx > pIdx) {
          for (let k = pIdx + 1; k < closeIdx; k++) {
            const p = tokens[k];
            if (p.type === 'ident' && !RESERVED_IDENTIFIERS.has(p.value) && tokens[k - 1]?.value !== '=') {
              vars.add(p.value);
            }
          }
        }
      }
    }
  }
  return [...vars].slice(0, 14);
}

interface TextEdit {
  pos: number;
  end?: number;
  insert: string;
}

export function instrumentJsForTrace(source: string): { code: string; trackedVars: string[] } {
  const tokens = tokenizeJs(source);
  const trackedVars = extractTrackedVariables(tokens);

  const buildSnapExpr = (line: number, label = '') => {
    const getters = trackedVars
      .map((v) => `try{if(typeof ${v}!=='undefined')__v[${JSON.stringify(v)}]=__clone(${v});}catch{}`)
      .join('');
    return `__snap(${line},${JSON.stringify(label)},(()=>{const __v={};${getters}return __v;})());`;
  };

  const edits: TextEdit[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type !== 'ident') continue;

    // 1. Guard while (...) / for (...) loops
    if (tk.value === 'while' || tk.value === 'for') {
      if (tokens[i + 1]?.value === '(') {
        const closeParen = findMatchingToken(tokens, i + 1, '(', ')');
        if (closeParen >= 0) {
          const bodyTok = tokens[closeParen + 1];
          if (bodyTok?.value === '{') {
            edits.push({ pos: bodyTok.end, insert: `__tick(${tk.line});${buildSnapExpr(tk.line, '循环检查')}` });
            const closeBrace = findMatchingToken(tokens, closeParen + 1, '{', '}');
            if (closeBrace > closeParen + 1) {
              edits.push({ pos: tokens[closeBrace].start, insert: buildSnapExpr(tokens[closeBrace].line, '迭代更新') });
            }
          } else if (bodyTok?.value === ';') {
            // Guard `while(true);` empty-body infinite loops
            edits.push({ pos: bodyTok.start, end: bodyTok.end, insert: `{__tick(${tk.line});}` });
          } else if (bodyTok) {
            // Single-statement loop body: inject guard at statement boundary
            let endTokIdx = closeParen + 1;
            while (endTokIdx < tokens.length && tokens[endTokIdx].value !== ';') endTokIdx++;
            if (endTokIdx < tokens.length) {
              edits.push({ pos: bodyTok.start, insert: `{__tick(${tk.line});` });
              edits.push({ pos: tokens[endTokIdx].end, insert: `${buildSnapExpr(tk.line)}}` });
            }
          }
        }
      }
      continue;
    }

    // 2. Guard do { ... } while (...)
    if (tk.value === 'do' && tokens[i + 1]?.value === '{') {
      edits.push({ pos: tokens[i + 1].end, insert: `__tick(${tk.line});${buildSnapExpr(tk.line, '循环检查')}` });
      continue;
    }

    // 3. Instrument named function declarations with balanced call-stack tracking
    if (tk.value === 'function' && tokens[i + 1]?.type === 'ident' && tokens[i + 2]?.value === '(') {
      const fnName = tokens[i + 1].value;
      const closeParen = findMatchingToken(tokens, i + 2, '(', ')');
      if (closeParen >= 0 && tokens[closeParen + 1]?.value === '{') {
        const openBrace = closeParen + 1;
        const closeBrace = findMatchingToken(tokens, openBrace, '{', '}');
        if (closeBrace > openBrace) {
          const paramNames: string[] = [];
          for (let k = i + 3; k < closeParen; k++) {
            if (tokens[k].type === 'ident' && tokens[k - 1]?.value !== '=') {
              paramNames.push(tokens[k].value);
            }
          }
          const argsExpr = `[${paramNames.map((p) => `${JSON.stringify(p)}+':'+__fmt(${p})`).join(',')}]`;
          edits.push({
            pos: tokens[openBrace].end,
            insert: `__tick(${tk.line});__enter(${JSON.stringify(fnName)},${argsExpr},${tk.line});try{${buildSnapExpr(tk.line, `调用 ${fnName}`)}`,
          });
          edits.push({
            pos: tokens[closeBrace].start,
            insert: `}finally{__exit(${JSON.stringify(fnName)});${buildSnapExpr(tokens[closeBrace].line, `返回 ${fnName}`)}}`,
          });
        }
      }
      continue;
    }
  }

  // Apply edits back-to-front so byte offsets stay exact
  edits.sort((a, b) => b.pos - a.pos);
  let instrumented = source;
  for (const e of edits) {
    instrumented = instrumented.slice(0, e.pos) + e.insert + instrumented.slice(e.end ?? e.pos);
  }

  // Capture final state at program completion
  const footer = `\n;${buildSnapExpr(source.split(/\r?\n/).length, '执行完成')}`;
  return { code: instrumented + footer, trackedVars };
}

// Markdown tokenizer for the Markdown widget (spec §7.10, G10). Produces a plain data tree that the widget turns
// into React nodes; no HTML is produced or interpreted anywhere. Supported: headings, bold, italic, inline code,
// fenced code blocks, lists, links, horizontal rules. Everything else (HTML, images, scripts, tables, quotes)
// stays literal text. Links: only http:, https: and mailto: absolute addresses; a rejected link becomes the text
// "label (address)".

import { LIMITS } from './types';

export type MdInline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; children: MdInline[] }
  | { kind: 'em'; children: MdInline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: MdInline[] }
  /** line break inside a paragraph or list item */
  | { kind: 'break' };

export type MdBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MdInline[] }
  | { kind: 'paragraph'; children: MdInline[] }
  | { kind: 'code'; text: string; lang?: string }
  | { kind: 'list'; ordered: boolean; start?: number; items: MdInline[][] }
  | { kind: 'hr' };

/** Input beyond this length is ignored (the content setting is limited to 4,000 characters). */
const MAX_SOURCE = LIMITS.markdownChars * 2;
/** Nesting depth of emphasis; deeper markers stay literal (protects against pathological input). */
const MAX_DEPTH = 4;
const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

/**
 * Validated link target or null. The address must be absolute and use http:, https: or mailto: (parsed with URL;
 * relative addresses and every other scheme, e.g. javascript: or data:, are rejected).
 */
export function safeHref(address: string): string | null {
  const a = address.trim();
  if (!a || a.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(a)) return null;
  let url: URL;
  try {
    url = new URL(a);
  } catch {
    return null;
  }
  if (!SAFE_SCHEMES.has(url.protocol)) return null;
  if (url.protocol !== 'mailto:' && !url.hostname) return null;
  return url.href;
}

// ---------------------------------------------------------------------------------------------------------------
// Inline

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!>|~]/;

function pushText(out: MdInline[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kind === 'text') last.text += text;
  else out.push({ kind: 'text', text });
}

/** Find the closing bracket of a link label starting after `open` (balanced, escapes respected). */
function findLabelEnd(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '`') {
      const close = s.indexOf('`', i + 1);
      if (close > 0) i = close;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

/** Closing parenthesis of a link address starting at `from` (balanced, so addresses may contain "(…)"). */
function findParenEnd(s: string, from: number): number {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (c === '\n') return -1;
    if (c === '(') depth++;
    else if (c === ')') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

/** Closing delimiter run for emphasis opened at `from` with `delim` (1 or 2 chars), not preceded by whitespace. */
function findClosing(s: string, from: number, delim: string): number {
  for (let i = from; i <= s.length - delim.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '`') {
      const close = s.indexOf('`', i + 1);
      if (close > 0) i = close;
      continue;
    }
    if (s.startsWith(delim, i) && i > from && !/\s/.test(s[i - 1])) {
      // for single delimiters skip a double run (it belongs to strong emphasis)
      if (delim.length === 1 && s[i + 1] === delim) {
        i++;
        continue;
      }
      // intraword underscores are literal
      if (delim[0] === '_' && /[A-Za-z0-9]/.test(s[i + delim.length] ?? '')) continue;
      return i;
    }
  }
  return -1;
}

function parseInline(s: string, depth = 0): MdInline[] {
  const out: MdInline[] = [];
  let i = 0;
  let buf = '';
  const flush = () => {
    pushText(out, buf);
    buf = '';
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && ESCAPABLE.test(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '\n') {
      flush();
      out.push({ kind: 'break' });
      i++;
      continue;
    }
    if (c === '`') {
      const close = s.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        out.push({ kind: 'code', text: s.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }
    if (c === '[' && depth < MAX_DEPTH) {
      const end = findLabelEnd(s, i + 1);
      if (end > 0 && s[end + 1] === '(') {
        const close = findParenEnd(s, end + 2);
        if (close > 0) {
          const label = s.slice(i + 1, end);
          const address = s.slice(end + 2, close);
          flush();
          const href = safeHref(address);
          if (href) out.push({ kind: 'link', href, children: parseInline(label, depth + 1) });
          else pushText(out, `${label} (${address.trim()})`);
          i = close + 1;
          continue;
        }
      }
    }
    if ((c === '*' || c === '_') && depth < MAX_DEPTH) {
      const double = s[i + 1] === c;
      const delim = double ? c + c : c;
      const next = s[i + delim.length];
      const prev = s[i - 1];
      const intraword = c === '_' && prev !== undefined && /[A-Za-z0-9]/.test(prev);
      if (next !== undefined && !/\s/.test(next) && !intraword) {
        const close = findClosing(s, i + delim.length, delim);
        if (close > 0) {
          flush();
          const children = parseInline(s.slice(i + delim.length, close), depth + 1);
          out.push(double ? { kind: 'strong', children } : { kind: 'em', children });
          i = close + delim.length;
          continue;
        }
      }
      // an unmatched run is literal; consume it whole so a long run is not re-scanned per character
      let j = i;
      while (s[j] === c) j++;
      buf += s.slice(i, j);
      i = j;
      continue;
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Blocks

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})\s*([\w+-]{0,20})?.*$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const UL_RE = /^ {0,3}[-*+][ \t]+(.*)$/;
const OL_RE = /^ {0,3}(\d{1,9})[.)][ \t]+(.*)$/;

/** Tokenize Markdown source into blocks (pure, no HTML). */
export function tokenizeMarkdown(source: string): MdBlock[] {
  const src = (typeof source === 'string' ? source : '').slice(0, MAX_SOURCE).replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; start?: number; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) blocks.push({ kind: 'paragraph', children: parseInline(para.join('\n')) });
    para = [];
  };
  const flushList = () => {
    if (list) {
      const l = list;
      blocks.push({ kind: 'list', ordered: l.ordered, ...(l.ordered ? { start: l.start } : {}), items: l.items.map((it) => parseInline(it)) });
    }
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE_RE.exec(line);
    if (fence) {
      flushPara();
      flushList();
      const marker = fence[1];
      const body: string[] = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        // closing fence: the same character, at least as long as the opening one, nothing else on the line
        const t = lines[j].trim();
        if (t.length >= marker.length && t === marker[0].repeat(t.length)) break;
        body.push(lines[j]);
      }
      blocks.push({ kind: 'code', text: body.join('\n'), ...(fence[2] ? { lang: fence[2] } : {}) });
      i = j; // skip the closing fence (or end of input)
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    if (HR_RE.test(line)) {
      flushPara();
      flushList();
      blocks.push({ kind: 'hr' });
      continue;
    }
    const h = HEADING_RE.exec(line);
    if (h) {
      flushPara();
      flushList();
      blocks.push({ kind: 'heading', level: h[1].length as 1 | 2 | 3 | 4 | 5 | 6, children: parseInline(h[2] ?? '') });
      continue;
    }
    const ul = UL_RE.exec(line);
    const ol = ul ? null : OL_RE.exec(line);
    if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = ordered ? { ordered, start: Number(ol![1]), items: [] } : { ordered, items: [] };
      }
      list.items.push(ul ? ul[1] : ol![2]);
      continue;
    }
    // an indented line directly after a list item continues that item
    if (list && /^[ \t]{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += `\n${line.trim()}`;
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}

/** Link addresses that would be rejected (for the import report, §12.2 "Adjusted"). */
export function findRejectedLinks(source: string): string[] {
  const out: string[] = [];
  const src = (typeof source === 'string' ? source : '').slice(0, MAX_SOURCE);
  // the same label/address shape the tokenizer accepts; code spans are skipped
  const s = src.replace(/```[\s\S]*?(```|$)/g, '').replace(/`[^`\n]*`/g, '');
  for (let i = s.indexOf('['); i >= 0 && out.length < 100; i = s.indexOf('[', i + 1)) {
    const end = findLabelEnd(s, i + 1);
    if (end < 0 || s[end + 1] !== '(') continue;
    const close = findParenEnd(s, end + 2);
    if (close < 0) continue;
    const address = s.slice(end + 2, close);
    if (!safeHref(address)) out.push(address.trim());
    i = close;
  }
  return out;
}

/** Plain text of inline nodes (for accessible names, previews and tests). */
export function inlineText(nodes: readonly MdInline[]): string {
  return nodes.map((n) => (n.kind === 'text' || n.kind === 'code' ? n.text : n.kind === 'break' ? '\n' : inlineText(n.children))).join('');
}

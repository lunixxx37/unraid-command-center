// Markdown renderer of the Markdown widget (spec §7.10, G10): the MODEL tokenizer (model/markdown.ts) produces a
// plain data tree, this component turns it into React nodes. No HTML is produced or interpreted: every string is
// rendered as text. Links exist only for http:, https: and mailto: (validated by the tokenizer); they open in a
// new tab with rel="noopener noreferrer" and are inert where the content must not navigate (`navigable` off).
import { useMemo, type ReactNode } from 'react';
import { tokenizeMarkdown, type MdBlock, type MdInline } from '../../model/markdown';

const HEADING_CLASS: Record<number, string> = {
  1: 'text-xl font-semibold tracking-tight text-fg-1',
  2: 'text-lg font-semibold tracking-tight text-fg-1',
  3: 'text-base font-semibold text-fg-1',
  4: 'text-sm font-semibold text-fg-1',
  5: 'text-sm font-medium text-fg-2',
  6: 'text-xs font-medium uppercase tracking-wider text-fg-3',
};

function inline(nodes: readonly MdInline[], navigable: boolean, key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    switch (n.kind) {
      case 'text':
        return n.text;
      case 'break':
        return <br key={k} />;
      case 'code':
        return (
          <code key={k} className="rounded-[var(--cc-radius-sm)] bg-surface-2 px-1 py-px font-mono text-[0.9em] text-fg-1">
            {n.text}
          </code>
        );
      case 'strong':
        return (
          <strong key={k} className="font-semibold text-fg-1">
            {inline(n.children, navigable, `${k}.`)}
          </strong>
        );
      case 'em':
        return (
          <em key={k} className="italic">
            {inline(n.children, navigable, `${k}.`)}
          </em>
        );
      case 'link':
        return navigable ? (
          <a key={k} href={n.href} target="_blank" rel="noopener noreferrer" className="text-accent-fg underline decoration-from-font underline-offset-2 hover:text-fg-1">
            {inline(n.children, navigable, `${k}.`)}
          </a>
        ) : (
          // inert: same look, no target, not focusable
          <span key={k} className="text-accent-fg underline decoration-from-font underline-offset-2">
            {inline(n.children, navigable, `${k}.`)}
          </span>
        );
    }
  });
}

function block(b: MdBlock, i: number, navigable: boolean): ReactNode {
  switch (b.kind) {
    case 'heading': {
      const Tag = `h${b.level}` as 'h1';
      return (
        <Tag key={i} className={HEADING_CLASS[b.level]}>
          {inline(b.children, navigable)}
        </Tag>
      );
    }
    case 'paragraph':
      return <p key={i}>{inline(b.children, navigable)}</p>;
    case 'code':
      return (
        <pre key={i} className="overflow-hidden rounded-[var(--cc-radius-md)] bg-surface-2 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap text-fg-1 [overflow-wrap:anywhere]">
          <code>{b.text}</code>
        </pre>
      );
    case 'list': {
      const items = b.items.map((it, j) => <li key={j}>{inline(it, navigable, `${j}.`)}</li>);
      return b.ordered ? (
        <ol key={i} start={b.start} className="list-decimal space-y-0.5 pl-5 marker:text-fg-3">
          {items}
        </ol>
      ) : (
        <ul key={i} className="list-disc space-y-0.5 pl-5 marker:text-fg-3">
          {items}
        </ul>
      );
    }
    case 'hr':
      return <hr key={i} className="border-0 border-t border-line-2" />;
  }
}

export interface MarkdownViewProps {
  source: string;
  /** links are live (view mode); off = rendered as inert text with the link look */
  navigable: boolean;
  className?: string;
}

/** Markdown as React nodes (no innerHTML anywhere). */
export function MarkdownView({ source, navigable, className = '' }: MarkdownViewProps) {
  const blocks = useMemo(() => tokenizeMarkdown(source), [source]);
  return <div className={`flex flex-col gap-2 text-sm leading-relaxed text-fg-2 [overflow-wrap:anywhere] ${className}`}>{blocks.map((b, i) => block(b, i, navigable))}</div>;
}

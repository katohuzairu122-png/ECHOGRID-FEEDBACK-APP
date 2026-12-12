import type { ReactNode } from 'react';
import { parseOfficialContent, type BlockNode, type InlineNode } from '@echo-grid-feedback/shared-types';

/**
 * MEDIA-01C: the ONLY renderer for formatted publication text. It builds React elements from the typed tree produced by the shared parser; it never uses
 * dangerouslySetInnerHTML, so text can never become markup. Links are https-only (validated by the parser) and open with rel="noopener noreferrer nofollow ugc".
 * Mentions become links only when the server resolved them to a currently published business; otherwise they stay plain text. A legacy plain-text post
 * parses as ordinary paragraphs and looks as before.
 */
export interface ResolvedMention { slug: string; handle: string; name: string }

function inline(nodes: InlineNode[], mentions: ResolvedMention[], key: string): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}.${i}`;
    switch (n.t) {
      case 'text': return n.v;
      case 'br': return <br key={k} />;
      case 'bold': return <strong key={k}>{inline(n.c, mentions, k)}</strong>;
      case 'italic': return <em key={k}>{inline(n.c, mentions, k)}</em>;
      case 'hashtag': return <span key={k} className="font-medium" data-hashtag={n.norm} lang="und">#{n.tag}</span>;
      case 'mention': {
        const hit = mentions.find((m) => m.slug === n.slug);
        return hit
          ? <a key={k} href={`/b/${encodeURIComponent(hit.handle)}`} className="font-medium underline" data-mention={n.slug}>@{hit.name}</a>
          : `@${n.slug}`;
      }
      case 'link': return <a key={k} href={n.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="underline break-words">{inline(n.c, mentions, k)}</a>;
    }
  });
}

function block(b: BlockNode, mentions: ResolvedMention[], i: number): ReactNode {
  const k = `b${i}`;
  switch (b.t) {
    case 'p': return <p key={k}>{inline(b.c, mentions, k)}</p>;
    case 'h': return b.level === 1 ? <h3 key={k} className="text-lg font-semibold">{inline(b.c, mentions, k)}</h3> : <h4 key={k} className="font-semibold">{inline(b.c, mentions, k)}</h4>;
    case 'quote': return <blockquote key={k} className="border-l-4 pl-3 italic">{inline(b.c, mentions, k)}</blockquote>;
    case 'ul': return <ul key={k} className="list-disc pl-5">{b.items.map((it, j) => <li key={j}>{inline(it, mentions, `${k}.${j}`)}</li>)}</ul>;
    case 'ol': return <ol key={k} className="list-decimal pl-5">{b.items.map((it, j) => <li key={j}>{inline(it, mentions, `${k}.${j}`)}</li>)}</ol>;
  }
}

export function RichContent({ body, mentions = [], className }: { body: string; mentions?: ResolvedMention[]; className?: string }) {
  const { blocks } = parseOfficialContent(body);
  return <div className={className ?? 'space-y-3 break-words'} data-rich-content>{blocks.map((b, i) => block(b, mentions, i))}</div>;
}

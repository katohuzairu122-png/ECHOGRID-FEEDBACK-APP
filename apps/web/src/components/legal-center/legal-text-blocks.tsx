import type { LegalBlock } from '@/lib/legal/legal-center';

/** Plain-text legal blocks as headings, lists and paragraphs. Text nodes only: legal text is never interpreted as HTML. */
export function LegalTextBlocks({ blocks }: Readonly<{ blocks: LegalBlock[] }>) {
  return (
    <>
      {blocks.map((block, i) => {
        if (block.type === 'heading') {
          const Tag = (`h${block.level}`) as 'h2' | 'h3' | 'h4';
          return <Tag key={i} id={block.id} className="scroll-mt-6 pt-4 text-xl font-semibold text-neutral-950">{block.text}</Tag>;
        }
        if (block.type === 'list') return <ul key={i} className="list-disc space-y-1 ps-6">{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>;
        return <p key={i} className="whitespace-pre-line">{block.text}</p>;
      })}
    </>
  );
}

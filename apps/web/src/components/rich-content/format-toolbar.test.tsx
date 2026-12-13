// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { FormatToolbar } from './format-toolbar';

const labels = { formatting: 'Formatting', heading: 'Heading', bold: 'Bold', italic: 'Italic', bullet: 'Bulleted list', numbered: 'Numbered list', quote: 'Quotation', link: 'Link' };
function Harness() {
  const [v, setV] = useState('hello');
  const ref = useRef<HTMLTextAreaElement>(null);
  return <><FormatToolbar area={ref} value={v} onChange={setV} labels={labels} /><textarea ref={ref} value={v} onChange={(e) => setV(e.target.value)} aria-label="body" /></>;
}
describe('MEDIA-02G shared formatting toolbar', () => {
  it('offers only functional controls and rewrites the bound textarea', () => {
    render(<Harness />);
    expect(screen.getAllByRole('button')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect((screen.getByLabelText('body') as HTMLTextAreaElement).value).toContain('**');
  });
});

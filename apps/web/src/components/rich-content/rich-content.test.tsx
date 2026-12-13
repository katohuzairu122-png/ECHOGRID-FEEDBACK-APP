import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { RichContent } from './rich-content';
const WELCOME_BODY = 'One account. Every loyalty.\n\nWelcome to Tentaship.\nYour loyalty. Beyond boundaries.\n\n#Tentaship #OneAccountEveryLoyalty #CustomerLoyalty #ConnectedBusinesses #DigitalLoyalty #FutureOfLoyalty';

describe('RichContent (MEDIA-01C)', () => {
  it('renders formatting, hashtags and the Owner fixture without any raw HTML', () => {
    const { container } = render(<RichContent body={'# Big news\n\nHello **bold** and *italic*\nsecond line\n\n- one\n- two\n\n> quoted'} />);
    expect(container.querySelector('h3')?.textContent).toBe('Big news');
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelector('em')?.textContent).toBe('italic');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('blockquote')?.textContent).toBe('quoted');
    expect(container.querySelector('br')).not.toBeNull();
    const fixture = render(<RichContent body={WELCOME_BODY} />);
    expect(fixture.container.querySelectorAll('[data-hashtag]')).toHaveLength(6);
    expect(fixture.container.textContent).toContain('Your loyalty. Beyond boundaries.');
  });

  it('never turns text into markup or executable links', () => {
    const { container } = render(<RichContent body={'<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](https://ok.example/a)'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toMatch(/<script/i);
    expect(container.innerHTML).not.toMatch(/<img/i);
    const links = [...container.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://ok.example/a']);
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc');
  });

  it('links only resolved mentions and leaves unresolved ones as text; renders multilingual hashtags', () => {
    const { container } = render(<RichContent body={'Hi @cafe-one and @ghost-shop #Ödül #忠诚度 #الولاء'} mentions={[{ slug: 'cafe-one', handle: 'A'.repeat(22), name: 'Café One' }]} />);
    const a = container.querySelectorAll('a');
    expect(a).toHaveLength(1);
    expect(a[0]!.getAttribute('href')).toBe(`/b/${'A'.repeat(22)}`);
    expect(a[0]!.textContent).toBe('@Café One');
    expect(container.textContent).toContain('@ghost-shop');
    expect([...container.querySelectorAll('[data-hashtag]')].map((e) => e.textContent)).toEqual(['#Ödül', '#忠诚度', '#الولاء']);
  });

  it('renders a legacy plain-text post as ordinary paragraphs', () => {
    const { container } = render(<RichContent body={'First paragraph.\n\nSecond paragraph.'} />);
    expect(container.querySelectorAll('p')).toHaveLength(2);
  });
});

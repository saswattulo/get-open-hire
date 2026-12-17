import { describe, expect, it } from 'vitest';
import { sanitiseHtml } from '../src/index.js';

describe('sanitiseHtml', () => {
  it('keeps the allowlist and drops attributes', () => {
    expect(sanitiseHtml('<p class="x" style="color:red"><strong onclick="x()">Hi</strong> <em>there</em></p>')).toBe(
      '<p><strong>Hi</strong> <em>there</em></p>',
    );
  });
  it('removes script and style including content', () => {
    expect(sanitiseHtml('a<script>alert(1)</script>b<style>p{}</style>c')).toBe('abc');
  });
  it('drops an unclosed script and everything after it', () => {
    expect(sanitiseHtml('ok<script>alert(1)')).toBe('ok');
  });
  it('drops unknown tags but keeps their text', () => {
    expect(sanitiseHtml('<div><h1>Title</h1><img src=x onerror=alert(1)></div>')).toBe('Title');
  });
  it('allows http(s) and mailto links with safe rel, rejects javascript: and data:', () => {
    expect(sanitiseHtml('<a href="https://acme.ai/a?x=1&y=2" target="_blank">go</a>')).toBe(
      '<a href="https://acme.ai/a?x=1&amp;y=2" rel="nofollow noopener noreferrer">go</a>',
    );
    expect(sanitiseHtml('<a href="javascript:alert(1)">x</a>')).toBe('x');
    expect(sanitiseHtml('<a href="data:text/html;base64,AAAA">x</a>')).toBe('x');
    expect(sanitiseHtml('<a href=" JaVaScRiPt:alert(1)">x</a>')).toBe('x');
    expect(sanitiseHtml('<a>no href</a>')).toBe('no href');
  });
  it('escapes plain text so output is always safe HTML', () => {
    expect(sanitiseHtml('5 < 6 & 7 > 3')).toBe('5 &lt; 6 &amp; 7 &gt; 3');
    expect(sanitiseHtml('Fish &amp; chips')).toBe('Fish &amp; chips');
  });
  it('closes unbalanced tags and ignores stray closers', () => {
    expect(sanitiseHtml('<ul><li>one<li>two</ul></p>')).toBe('<ul><li>one<li>two</li></li></ul>');
  });
  it('handles void br and comments', () => {
    expect(sanitiseHtml('a<br/>b<!-- hidden -->c<br>')).toBe('a<br>bc<br>');
  });
  it('does not let broken markup smuggle tags', () => {
    expect(sanitiseHtml('<scr<script>ipt>alert(1)</scr</script>ipt>')).not.toMatch(/<script/i);
    expect(sanitiseHtml('<img src="x" onerror="a">')).toBe('');
    expect(sanitiseHtml('<p onmouseover=alert(1)>x')).toBe('<p>x</p>');
  });
  it('caps output length', () => {
    const out = sanitiseHtml('<p>' + 'a & b '.repeat(10000) + '</p>', 20000);
    expect(out.length).toBeLessThanOrEqual(20000);
    expect(out.startsWith('<p>')).toBe(true);
    expect(out.endsWith('</p>')).toBe(true);
  });
});

/**
 * Allowlist HTML sanitiser with no DOM dependency (Workers have none).
 * Allowed tags: p, ul, ol, li, strong, em, br, a. Everything else is dropped
 * (its text is kept, except script/style/iframe-like tags whose content is
 * dropped too). No attributes survive except a validated href on <a>.
 * Plain text passes through, entity-escaped, so output is always safe HTML.
 */

const ALLOWED = new Set(['p', 'ul', 'ol', 'li', 'strong', 'em', 'br', 'a']);
const VOID = new Set(['br']);
const DROP_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math']);

const TOKEN = /<!--[\s\S]*?-->|<!--[\s\S]*$|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>?|<|[^<]+/g;

function escapeText(text: string): string {
  return text
    .replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeHref(attrs: string): string | null {
  const m = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
  const raw = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
  if (!raw) return null;
  // decode the few entities that matter, then re-validate
  const decoded = raw.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"');
  try {
    const u = new URL(decoded);
    if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'mailto:') return null;
    return u.toString().replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  } catch {
    return null;
  }
}

function sanitiseOnce(html: string): string {
  const out: string[] = [];
  const stack: string[] = [];
  let skipping: string | null = null;
  let match: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(html)) !== null) {
    const token = match[0];
    const name = match[1]?.toLowerCase();
    if (skipping) {
      if (name === skipping && token.startsWith('</')) skipping = null;
      continue;
    }
    if (!name) {
      if (token.startsWith('<!--')) continue; // comment
      out.push(escapeText(token));
      continue;
    }
    const closing = token.startsWith('</');
    if (DROP_CONTENT.has(name)) {
      if (!closing && !token.endsWith('/>')) skipping = name;
      continue;
    }
    if (!ALLOWED.has(name)) continue; // drop tag, keep inner text
    if (closing) {
      const idx = stack.lastIndexOf(name);
      if (idx === -1) continue;
      while (stack.length > idx) out.push(`</${stack.pop()}>`);
      continue;
    }
    if (name === 'a') {
      const href = safeHref(match[2] ?? '');
      if (!href) {
        continue; // anchor without a safe href: keep text only
      }
      out.push(`<a href="${href}" rel="nofollow noopener noreferrer">`);
      stack.push('a');
      continue;
    }
    if (VOID.has(name)) {
      out.push(`<${name}>`);
      continue;
    }
    out.push(`<${name}>`);
    stack.push(name);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}

/** Sanitise and cap to `maxLength` output characters. */
export function sanitiseHtml(input: string, maxLength = 20000): string {
  let src = input.replace(/\u0000/g, '').trim();
  if (src.length > maxLength) src = src.slice(0, maxLength);
  let out = sanitiseOnce(src);
  while (out.length > maxLength && src.length > 0) {
    src = src.slice(0, Math.max(0, src.length - Math.max(1, out.length - maxLength)));
    out = sanitiseOnce(src);
  }
  return out.trim();
}

// HTML / markdown -> plain text helpers used for locating supporting passages.

const ENTITIES = {
  '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&apos;': "'",
  '&lt;': '<', '&gt;': '>', '&rsquo;': '’', '&lsquo;': '‘', '&ldquo;': '“', '&rdquo;': '”',
  '&ndash;': '–', '&mdash;': '—',
};

export function decodeEntities(s) {
  return s
    .replace(/&(nbsp|amp|quot|apos|lt|gt|rsquo|lsquo|ldquo|rdquo|ndash|mdash|#39|#x27);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

export function htmlToText(html) {
  let t = String(html);
  t = t.replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  t = t.replace(/<\/(p|li|h\d|div|tr|section|br)\s*>/gi, ' ').replace(/<br\s*\/?>/gi, ' ');
  t = t.replace(/<[^>]+>/g, ' ');
  return normalizeSpace(decodeEntities(t));
}

export function markdownToText(md) {
  let t = String(md);
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  t = t.replace(/[*_`>#]+/g, ' ');
  t = t.replace(/^\s*[-+]\s+/gm, ' ');
  return normalizeSpace(decodeEntities(t));
}

export function normalizeSpace(s) {
  return s.replace(/\s+/g, ' ').trim();
}

export function getTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? normalizeSpace(decodeEntities(m[1])) : null;
}

/** Locate a passage in text using a { start, end?, max? } locator. Returns verbatim text or null. */
export function extractPassage(text, find) {
  const start = find.start.exec(text);
  if (!start) return null;
  const from = start.index;
  const max = find.max || 700;
  let to;
  if (find.end) {
    const rest = text.slice(from);
    const end = find.end.exec(rest);
    if (!end) return null;
    to = from + end.index + end[0].length;
  } else {
    to = from + start[0].length;
  }
  if (to - from > max + 600) return null; // locator misfired; refuse an oversized passage
  return text.slice(from, to).trim();
}

/** Compare passages ignoring quote style and whitespace. */
export function canon(s) {
  return String(s).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Small, dependency-free XML reader and writer, enough for MusicXML.
 * Works the same in the browser and in Node tests (no DOMParser needed).
 */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Concatenated direct text content (entities decoded). */
  text: string;
}

const MAX_DEPTH = 256;

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_m, e: string) => {
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'amp') return '&';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : '';
  });
}

export class XmlError extends Error {}

export function parseXml(src: string): XmlElement {
  let i = 0;
  const len = src.length;
  const root: XmlElement = { name: '#document', attrs: {}, children: [], text: '' };
  const stack: XmlElement[] = [root];

  const top = (): XmlElement => {
    const el = stack[stack.length - 1];
    if (!el) throw new XmlError('Unbalanced XML');
    return el;
  };

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) {
      top().text += decodeEntities(src.slice(i));
      break;
    }
    if (lt > i) top().text += decodeEntities(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      if (end === -1) throw new XmlError('Unterminated comment');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      if (end === -1) throw new XmlError('Unterminated CDATA');
      top().text += src.slice(lt + 9, end);
      i = end + 3;
    } else if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2);
      if (end === -1) throw new XmlError('Unterminated processing instruction');
      i = end + 2;
    } else if (src.startsWith('<!', lt)) {
      // DOCTYPE, possibly with an internal subset in [...]
      let j = lt + 2;
      let depth = 0;
      while (j < len) {
        const c = src[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
        j++;
      }
      i = j + 1;
    } else if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt);
      if (end === -1) throw new XmlError('Unterminated end tag');
      const name = src.slice(lt + 2, end).trim();
      const el = stack.pop();
      if (!el || el.name !== name) throw new XmlError(`Mismatched end tag </${name}>`);
      i = end + 1;
    } else {
      // start tag
      let j = lt + 1;
      while (j < len && !/[\s/>]/.test(src[j] ?? '')) j++;
      const name = src.slice(lt + 1, j);
      if (!name) throw new XmlError('Empty tag name');
      const attrs: Record<string, string> = {};
      let selfClosing = false;
      for (;;) {
        while (j < len && /\s/.test(src[j] ?? '')) j++;
        const c = src[j];
        if (c === undefined) throw new XmlError('Unterminated start tag');
        if (c === '>') {
          j++;
          break;
        }
        if (c === '/' && src[j + 1] === '>') {
          selfClosing = true;
          j += 2;
          break;
        }
        const eqPos = src.indexOf('=', j);
        if (eqPos === -1) throw new XmlError('Malformed attribute');
        const attrName = src.slice(j, eqPos).trim();
        let k = eqPos + 1;
        while (k < len && /\s/.test(src[k] ?? '')) k++;
        const quote = src[k];
        if (quote !== '"' && quote !== "'") throw new XmlError('Unquoted attribute');
        const endQ = src.indexOf(quote, k + 1);
        if (endQ === -1) throw new XmlError('Unterminated attribute');
        attrs[attrName] = decodeEntities(src.slice(k + 1, endQ));
        j = endQ + 1;
      }
      const el: XmlElement = { name, attrs, children: [], text: '' };
      top().children.push(el);
      if (!selfClosing) {
        stack.push(el);
        if (stack.length > MAX_DEPTH) throw new XmlError('XML nested too deeply');
      }
      i = j;
    }
  }
  if (stack.length !== 1) throw new XmlError('Unclosed elements at end of document');
  const doc = root.children[0];
  if (!doc) throw new XmlError('Empty XML document');
  return doc;
}

export const child = (el: XmlElement | undefined, name: string): XmlElement | undefined =>
  el?.children.find((c) => c.name === name);
export const childrenNamed = (el: XmlElement | undefined, name: string): XmlElement[] =>
  el ? el.children.filter((c) => c.name === name) : [];
export const textOf = (el: XmlElement | undefined, name: string): string | undefined => {
  const c = child(el, name);
  return c ? c.text.trim() : undefined;
};
export const numOf = (el: XmlElement | undefined, name: string): number | undefined => {
  const t = textOf(el, name);
  if (t === undefined || t === '') return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
};

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Tiny XML builder: el('note', {default-x: 10}, [el('pitch', {}, [...])]) */
export type XmlNode =
  | string
  | { name: string; attrs?: Record<string, string | number | undefined>; children?: XmlNode[] };

export function el(
  name: string,
  attrs: Record<string, string | number | undefined> = {},
  children: XmlNode[] = []
): XmlNode {
  return { name, attrs, children };
}

export function serializeXml(node: XmlNode, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (typeof node === 'string') return escapeXml(node);
  const attrs = Object.entries(node.attrs ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join('');
  const kids = node.children ?? [];
  if (kids.length === 0) return `${pad}<${node.name}${attrs}/>`;
  if (kids.every((k) => typeof k === 'string')) {
    return `${pad}<${node.name}${attrs}>${kids.map((k) => serializeXml(k)).join('')}</${node.name}>`;
  }
  return `${pad}<${node.name}${attrs}>\n${kids.map((k) => serializeXml(k, indent + 1)).join('\n')}\n${pad}</${node.name}>`;
}

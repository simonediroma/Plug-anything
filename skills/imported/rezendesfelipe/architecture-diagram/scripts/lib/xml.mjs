// A small in-house XML tokenizer and tree builder for the draw.io files this skill writes and checks (Node has no XML parser).
// Strict on purpose: one root element, quoted attributes, the five predefined entities and numeric references, matching tags, no DOCTYPE,
// no CDATA, no processing instruction other than an optional XML declaration at the very start. Comments are PARSED and counted, so
// `check` can refuse them with their own message. Not a general XML parser: no namespaces, no DTD, no external entities (nothing to expand).
export class XmlError extends Error {
  constructor(message, offset) { super(`not well-formed: ${message}${offset === undefined ? "" : ` (at character ${offset})`}`); this.offset = offset; }
}

const NAME = /[A-Za-z_][A-Za-z0-9_.:-]*/y;
const ENTITY = /&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([0-9A-Fa-f]{1,6}));/y;
const decodeEntity = (m) => (m[1] ? { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[m[1]] : String.fromCodePoint(m[2] ? Number(m[2]) : parseInt(m[3], 16)));

/** Decodes the entities of a text or attribute value; an unknown entity or a lone & is an error. */
export function decode(raw, at = 0) {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "&") {
      ENTITY.lastIndex = i;
      const m = ENTITY.exec(raw);
      if (!m) throw new XmlError(`unknown or unterminated entity near "${raw.slice(i, i + 12)}"`, at + i);
      const cp = m[2] ? Number(m[2]) : m[3] ? parseInt(m[3], 16) : null;
      if (cp !== null && (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))) throw new XmlError(`character reference &#${m[2] ?? `x${m[3]}`}; is not a valid character`, at + i);
      out += decodeEntity(m);
      i += m[0].length - 1;
    } else if (ch === "<") throw new XmlError("'<' inside a value", at + i);
    else out += ch;
  }
  return out;
}

/** @returns {{name: string, attrs: Record<string,string>, children: object[], text: string, comments: number}} the root element */
export function parseXml(text) {
  if (typeof text !== "string" || !text.trim()) throw new XmlError("the document is empty");
  let i = 0;
  const n = text.length;
  let comments = 0;
  const skipWs = () => { while (i < n && /\s/.test(text[i])) i++; };
  if (text.startsWith("﻿")) i = 1;
  if (text.startsWith("<?xml", i)) {
    const end = text.indexOf("?>", i);
    if (end < 0) throw new XmlError("unterminated XML declaration", i);
    i = end + 2;
  }
  const stack = [];
  let root = null;
  const open = (el) => { if (stack.length) stack.at(-1).children.push(el); else if (root) throw new XmlError("more than one root element", i); else root = el; };
  while (i < n) {
    if (text[i] !== "<") {
      const j = text.indexOf("<", i);
      const raw = text.slice(i, j < 0 ? n : j);
      if (stack.length) stack.at(-1).text += decode(raw, i);
      else if (raw.trim()) throw new XmlError("text outside the root element", i);
      i = j < 0 ? n : j;
      continue;
    }
    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end < 0) throw new XmlError("unterminated comment", i);
      comments++;
      i = end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", i)) throw new XmlError("CDATA is not allowed", i);
    if (text.startsWith("<!", i)) throw new XmlError("DOCTYPE and other declarations are not allowed", i);
    if (text.startsWith("<?", i)) throw new XmlError("processing instructions are not allowed", i);
    if (text.startsWith("</", i)) {
      NAME.lastIndex = i + 2;
      const m = NAME.exec(text);
      if (!m) throw new XmlError("bad closing tag", i);
      let j = i + 2 + m[0].length;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] !== ">") throw new XmlError("bad closing tag", i);
      const top = stack.pop();
      if (!top || top.name !== m[0]) throw new XmlError(`closing tag </${m[0]}> does not match ${top ? `<${top.name}>` : "any open tag"}`, i);
      i = j + 1;
      continue;
    }
    // an opening or self-closing tag
    NAME.lastIndex = i + 1;
    const m = NAME.exec(text);
    if (!m) throw new XmlError("bad tag name", i);
    const el = { name: m[0], attrs: {}, children: [], text: "", comments: 0, selfClosing: false };
    let j = i + 1 + m[0].length;
    for (;;) {
      const before = j;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] === ">") { j++; break; }
      if (text[j] === "/" && text[j + 1] === ">") { el.selfClosing = true; j += 2; break; }
      if (j >= n) throw new XmlError(`unterminated tag <${el.name}>`, i);
      if (j === before) throw new XmlError(`missing space before an attribute of <${el.name}>`, j);
      NAME.lastIndex = j;
      const a = NAME.exec(text);
      if (!a) throw new XmlError(`bad attribute name in <${el.name}>`, j);
      j += a[0].length;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] !== "=") throw new XmlError(`attribute ${a[0]} of <${el.name}> has no value`, j);
      j++;
      while (j < n && /\s/.test(text[j])) j++;
      const q = text[j];
      if (q !== '"' && q !== "'") throw new XmlError(`attribute ${a[0]} of <${el.name}> is not quoted`, j);
      const end = text.indexOf(q, j + 1);
      if (end < 0) throw new XmlError(`unterminated value of ${a[0]}`, j);
      if (Object.hasOwn(el.attrs, a[0])) throw new XmlError(`attribute ${a[0]} of <${el.name}> appears twice`, j);
      el.attrs[a[0]] = decode(text.slice(j + 1, end), j + 1);
      j = end + 1;
    }
    open(el);
    if (!el.selfClosing) stack.push(el);
    i = j;
  }
  if (stack.length) throw new XmlError(`<${stack.at(-1).name}> is never closed`);
  if (!root) throw new XmlError("no root element");
  root.comments = comments;
  return root;
}

/** XML escape for a value written into an attribute or a text. Newlines are written as character references so they survive. */
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\r?\n/g, "&#10;");

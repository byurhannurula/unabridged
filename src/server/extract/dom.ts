import { parseHTML } from 'linkedom';
import xpath from 'xpath';

export type Doc = Document;

// The xpath package matches nothing on a linkedom document that has a doctype node.
const DOCTYPE = /^\s*<!doctype[^>]*>/i;

export function parseDocument(html: string): Doc {
  return parseHTML(html.replace(DOCTYPE, '')).document as unknown as Doc;
}

type XNode = Node;

/** Evaluate XPath in HTML mode; returns nodes, or an empty list when the expression is invalid. */
export function selectNodes(expr: string, context: XNode): XNode[] {
  try {
    const result = xpath.parse(expr).evaluate({ node: context as never, isHtml: true }) as unknown as {
      nodes?: XNode[];
      stringValue(): string;
    };
    return Array.isArray(result.nodes) ? result.nodes : [];
  } catch {
    return [];
  }
}

export function selectString(expr: string, context: XNode): string | null {
  try {
    const result = xpath.parse(expr).evaluate({ node: context as never, isHtml: true }) as unknown as {
      nodes?: XNode[];
      stringValue(): string;
    };
    if (Array.isArray(result.nodes)) {
      const first = result.nodes[0];
      return first ? normalize(first.textContent ?? (first as Attr).value ?? '') || null : null;
    }
    return normalize(result.stringValue()) || null;
  } catch {
    return null;
  }
}

export function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function removeNode(node: XNode): void {
  if (node.nodeType === 2) {
    const attr = node as Attr;
    attr.ownerElement?.removeAttribute(attr.name);
    return;
  }
  node.parentNode?.removeChild(node);
}

export function textLength(html: string | null | undefined): number {
  if (!html) return 0;
  return normalize(html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .length;
}

export function wordCount(html: string | null | undefined): number {
  if (!html) return 0;
  const text = normalize(html.replace(/<[^>]+>/g, ' '));
  return text ? text.split(' ').length : 0;
}

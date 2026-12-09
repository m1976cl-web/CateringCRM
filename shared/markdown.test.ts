import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseMarkdownBlocks,
  slugifyHeading,
  splitMarkdownSections,
  type InlineNode,
  type MarkdownBlock,
} from "./markdown";

function collectLinks(nodes: InlineNode[]): string[] {
  const hrefs: string[] = [];
  for (const n of nodes) {
    if (n.type === "link") {
      hrefs.push(n.href);
      hrefs.push(...collectLinks(n.label));
    } else if (n.type === "strong" || n.type === "em") {
      hrefs.push(...collectLinks(n.children));
    }
  }
  return hrefs;
}

function collectAnchorsFromBlocks(blocks: MarkdownBlock[]): {
  headingIds: Set<string>;
  internalLinks: string[];
} {
  const headingIds = new Set<string>();
  const internalLinks: string[] = [];

  for (const block of blocks) {
    if (block.type === "heading") {
      headingIds.add(block.id);
      internalLinks.push(...collectLinks(block.inlines));
    } else if (block.type === "paragraph") {
      internalLinks.push(...collectLinks(block.inlines));
    } else if (block.type === "blockquote") {
      const sub = collectAnchorsFromBlocks(block.blocks);
      for (const id of sub.headingIds) headingIds.add(id);
      internalLinks.push(...sub.internalLinks);
    } else if (block.type === "list") {
      for (const item of block.items) {
        internalLinks.push(...collectLinks(item.inlines));
        for (const child of item.children) {
          internalLinks.push(...collectLinks(child.inlines));
        }
      }
    }
  }

  return { headingIds, internalLinks: internalLinks.filter((href) => href.startsWith("#")) };
}

describe("markdown parser for user manual", () => {
  it("matches GitHub heading anchors for accents and paths", () => {
    expect(slugifyHeading("1. Primeros pasos y acceso")).toBe("1-primeros-pasos-y-acceso");
    expect(slugifyHeading("4. Inicio: portada de los próximos 7 días (`/`)")).toBe(
      "4-inicio-portada-de-los-próximos-7-días-",
    );
    expect(slugifyHeading("7. Eventos y Calendario (`/eventos`, `/calendario`)")).toBe(
      "7-eventos-y-calendario-eventos-calendario",
    );
    expect(
      slugifyHeading("10. Cotizaciones y enlace público para clientes (`/cotizaciones`, `/p/:token`)"),
    ).toBe("10-cotizaciones-y-enlace-público-para-clientes-cotizaciones-ptoken");
  });

  it("parses docs/manual-de-usuario.md cleanly and resolves every internal #anchor link", () => {
    const manualPath = resolve(process.cwd(), "docs/manual-de-usuario.md");
    const raw = readFileSync(manualPath, "utf8");
    const blocks = parseMarkdownBlocks(raw);
    const sections = splitMarkdownSections(blocks);

    expect(sections.length).toBeGreaterThanOrEqual(15);

    const { headingIds, internalLinks } = collectAnchorsFromBlocks(blocks);
    expect(internalLinks.length).toBeGreaterThanOrEqual(10);

    for (const href of internalLinks) {
      expect(headingIds.has(href.slice(1))).toBe(true);
    }
  });
});

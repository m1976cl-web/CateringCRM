export type InlineNode =
  | { type: "text"; text: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "code"; text: string }
  | { type: "link"; label: InlineNode[]; href: string };

export type ListItem = {
  inlines: InlineNode[];
  children: ListItem[];
};

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; id: string; text: string; inlines: InlineNode[] }
  | { type: "paragraph"; inlines: InlineNode[] }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; items: ListItem[] }
  | { type: "table"; headers: InlineNode[][]; rows: InlineNode[][][] }
  | { type: "hr" };

export type MarkdownSection = {
  id: string;
  title: string;
  level: 1 | 2;
  plainText: string;
  blocks: MarkdownBlock[];
};

/** Convierte texto de encabezado Markdown en un ancla estilo GitHub. */
export function slugifyHeading(rawText: string): string {
  const withoutLinks = rawText.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  const plain = withoutLinks.replace(/[`*_]/g, "").trim().toLowerCase();
  return plain.replace(/[^\p{L}\p{M}\p{N} \-]/gu, "").replace(/ /g, "-");
}

export function parseInlineMarkdown(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  const pushText = (value: string) => {
    if (!value) return;
    const prev = nodes[nodes.length - 1];
    if (prev && prev.type === "text") {
      prev.text += value;
    } else {
      nodes.push({ type: "text", text: value });
    }
  };

  while (i < input.length) {
    if (input[i] === "`") {
      const end = input.indexOf("`", i + 1);
      if (end !== -1) {
        nodes.push({ type: "code", text: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    if (input.startsWith("**", i)) {
      const end = input.indexOf("**", i + 2);
      if (end !== -1) {
        nodes.push({ type: "strong", children: parseInlineMarkdown(input.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    if (input[i] === "*" && input[i + 1] !== "*") {
      const end = input.indexOf("*", i + 1);
      if (end !== -1 && end > i + 1) {
        nodes.push({ type: "em", children: parseInlineMarkdown(input.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    if (input[i] === "[") {
      const closeBracket = input.indexOf("]", i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === "(") {
        const closeParen = input.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          const labelText = input.slice(i + 1, closeBracket);
          const href = input.slice(closeBracket + 2, closeParen).trim();
          nodes.push({ type: "link", label: parseInlineMarkdown(labelText), href });
          i = closeParen + 1;
          continue;
        }
      }
    }

    pushText(input[i]!);
    i += 1;
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function matchListLine(line: string): { indent: number; ordered: boolean; text: string } | null {
  const orderedMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
  if (orderedMatch) {
    return { indent: orderedMatch[1]!.length, ordered: true, text: orderedMatch[3]! };
  }
  const bulletMatch = /^(\s*)[-*]\s+(.*)$/.exec(line);
  if (bulletMatch) {
    return { indent: bulletMatch[1]!.length, ordered: false, text: bulletMatch[2]! };
  }
  return null;
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^#{1,3}\s+/.test(trimmed)) return true;
  if (/^---+$/.test(trimmed)) return true;
  if (trimmed.startsWith(">")) return true;
  if (matchListLine(line)) return true;
  if (trimmed.startsWith("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1]!)) {
    return true;
  }
  return false;
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3;
      const text = headingMatch[2]!.trim();
      blocks.push({
        type: "heading",
        level,
        id: slugifyHeading(text),
        text,
        inlines: parseInlineMarkdown(text),
      });
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        blocks: parseMarkdownBlocks(quoteLines.join("\n")),
      });
      continue;
    }

    if (trimmed.startsWith("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]!)) {
      const headers = splitTableRow(trimmed).map(parseInlineMarkdown);
      i += 2;
      const rows: InlineNode[][][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        rows.push(splitTableRow(lines[i]!).map(parseInlineMarkdown));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    const listStart = matchListLine(line);
    if (listStart) {
      const ordered = listStart.ordered;
      const rootIndent = listStart.indent;
      const items: ListItem[] = [];

      while (i < lines.length) {
        const current = matchListLine(lines[i]!);
        if (!current) break;
        if (current.indent <= rootIndent) {
          if (current.ordered !== ordered) break;
          items.push({ inlines: parseInlineMarkdown(current.text), children: [] });
        } else if (items.length > 0) {
          items[items.length - 1]!.children.push({
            inlines: parseInlineMarkdown(current.text),
            children: [],
          });
        }
        i += 1;
      }

      blocks.push({ type: "list", ordered, items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i]!.trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", inlines: parseInlineMarkdown(paraLines.join(" ")) });
    } else {
      i += 1;
    }
  }

  return blocks;
}

function extractInlineText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text" || node.type === "code") return node.text;
      if (node.type === "link") return extractInlineText(node.label);
      return extractInlineText(node.children);
    })
    .join(" ");
}

function extractBlockText(block: MarkdownBlock): string {
  if (block.type === "heading" || block.type === "paragraph") {
    return extractInlineText(block.inlines);
  }
  if (block.type === "blockquote") {
    return block.blocks.map(extractBlockText).join(" ");
  }
  if (block.type === "list") {
    return block.items
      .map((item) => [extractInlineText(item.inlines), ...item.children.map((c) => extractInlineText(c.inlines))].join(" "))
      .join(" ");
  }
  if (block.type === "table") {
    return [
      ...block.headers.map(extractInlineText),
      ...block.rows.flatMap((row) => row.map(extractInlineText)),
    ].join(" ");
  }
  return "";
}

/** Agrupa los bloques del manual por secciones `##` manteniendo la introducción inicial. */
export function splitMarkdownSections(blocks: MarkdownBlock[]): MarkdownSection[] {
  const sections: MarkdownSection[] = [];
  let current: MarkdownSection | null = null;

  for (const block of blocks) {
    if (block.type === "heading" && (block.level === 1 || block.level === 2)) {
      if (block.level === 1 && !current) {
        current = {
          id: block.id,
          title: block.text,
          level: 1,
          plainText: block.text,
          blocks: [block],
        };
        sections.push(current);
        continue;
      }
      if (block.level === 2) {
        current = {
          id: block.id,
          title: block.text,
          level: 2,
          plainText: block.text,
          blocks: [block],
        };
        sections.push(current);
        continue;
      }
    }

    if (!current) {
      current = {
        id: "introduccion",
        title: "Introducción",
        level: 1,
        plainText: "",
        blocks: [],
      };
      sections.push(current);
    }

    current.blocks.push(block);
    current.plainText = `${current.plainText} ${extractBlockText(block)}`.trim();
  }

  return sections;
}

import { Fragment, useMemo, useState } from "react";
import manualMarkdown from "../../docs/manual-de-usuario.md?raw";
import {
  parseMarkdownBlocks,
  splitMarkdownSections,
  type InlineNode,
  type ListItem,
  type MarkdownBlock,
} from "../../shared/markdown";
import { PageHeader } from "../components/EmptyState";

const parsedBlocks = parseMarkdownBlocks(manualMarkdown);
const manualSections = splitMarkdownSections(parsedBlocks);

function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderInlines(nodes: InlineNode[], onAnchorClick: (id: string) => void) {
  return nodes.map((node, index) => {
    if (node.type === "text") {
      return <Fragment key={index}>{node.text}</Fragment>;
    }
    if (node.type === "code") {
      return <code key={index}>{node.text}</code>;
    }
    if (node.type === "strong") {
      return <strong key={index}>{renderInlines(node.children, onAnchorClick)}</strong>;
    }
    if (node.type === "em") {
      return <em key={index}>{renderInlines(node.children, onAnchorClick)}</em>;
    }
    if (node.href.startsWith("#")) {
      const targetId = node.href.slice(1);
      return (
        <a
          key={index}
          href={`#manual-${targetId}`}
          className="manual-anchor"
          onClick={(e) => {
            e.preventDefault();
            onAnchorClick(targetId);
          }}
        >
          {renderInlines(node.label, onAnchorClick)}
        </a>
      );
    }
    if (node.href.startsWith("http://") || node.href.startsWith("https://")) {
      return (
        <a key={index} href={node.href} target="_blank" rel="noreferrer">
          {renderInlines(node.label, onAnchorClick)}
        </a>
      );
    }
    return <span key={index}>{renderInlines(node.label, onAnchorClick)}</span>;
  });
}

function renderListItems(items: ListItem[], onAnchorClick: (id: string) => void) {
  return items.map((item, idx) => (
    <li key={idx}>
      {renderInlines(item.inlines, onAnchorClick)}
      {item.children.length > 0 ? <ul>{renderListItems(item.children, onAnchorClick)}</ul> : null}
    </li>
  ));
}

function renderBlock(block: MarkdownBlock, key: number, onAnchorClick: (id: string) => void) {
  if (block.type === "hr") {
    return <hr key={key} className="manual-hr" />;
  }
  if (block.type === "heading") {
    if (block.level === 1) {
      return (
        <h1 key={key} id={block.id}>
          {renderInlines(block.inlines, onAnchorClick)}
        </h1>
      );
    }
    if (block.level === 2) {
      return (
        <h2 key={key} id={block.id}>
          {renderInlines(block.inlines, onAnchorClick)}
        </h2>
      );
    }
    return (
      <h3 key={key} id={block.id}>
        {renderInlines(block.inlines, onAnchorClick)}
      </h3>
    );
  }
  if (block.type === "paragraph") {
    return <p key={key}>{renderInlines(block.inlines, onAnchorClick)}</p>;
  }
  if (block.type === "blockquote") {
    return (
      <blockquote key={key} className="manual-quote">
        {block.blocks.map((inner, innerIdx) => renderBlock(inner, innerIdx, onAnchorClick))}
      </blockquote>
    );
  }
  if (block.type === "list") {
    if (block.ordered) {
      return <ol key={key}>{renderListItems(block.items, onAnchorClick)}</ol>;
    }
    return <ul key={key}>{renderListItems(block.items, onAnchorClick)}</ul>;
  }
  return (
    <div key={key} className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {block.headers.map((cell, cellIdx) => (
              <th key={cellIdx}>{renderInlines(cell, onAnchorClick)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIdx) => (
            <tr key={rowIdx}>
              {row.map((cell, cellIdx) => (
                <td key={cellIdx}>{renderInlines(cell, onAnchorClick)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ManualPage() {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();

  const visibleSections = useMemo(() => {
    if (!normalized) return manualSections;
    return manualSections.filter(
      (section) =>
        section.level === 2 && section.plainText.toLowerCase().includes(normalized),
    );
  }, [normalized]);

  const handleAnchorClick = (id: string) => {
    if (normalized) {
      setQuery("");
      setTimeout(() => scrollToSection(id), 0);
      return;
    }
    scrollToSection(id);
  };

  return (
    <div>
      <PageHeader
        title="Manual de uso"
        subtitle="Guía operativa y comercial de toda la plataforma. Se actualiza junto con cada avance."
        actions={
          <button
            type="button"
            className="btn no-print"
            onClick={() => window.print()}
          >
            Imprimir
          </button>
        }
      />

      <div className="toolbar no-print">
        <input
          type="search"
          className="search-input"
          placeholder="Buscar en el manual (ej. compras, roles, Supabase, cotizaciones, stock)…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query ? (
          <button type="button" className="btn" onClick={() => setQuery("")}>
            Ver todo
          </button>
        ) : null}
      </div>

      {visibleSections.length === 0 ? (
        <div className="empty">
          <h2>Sin coincidencias</h2>
          <p>No encontramos secciones del manual con &ldquo;{query}&rdquo;.</p>
          <button type="button" className="btn primary" onClick={() => setQuery("")}>
            Mostrar manual completo
          </button>
        </div>
      ) : (
        <article className="panel manual-doc">
          {visibleSections.map((section, idx) => (
            <section
              key={`${section.id}-${idx}`}
              className="manual-section"
              aria-labelledby={section.id}
            >
              {section.blocks.map((block, blockIdx) =>
                renderBlock(block, blockIdx, handleAnchorClick),
              )}
            </section>
          ))}
        </article>
      )}
    </div>
  );
}

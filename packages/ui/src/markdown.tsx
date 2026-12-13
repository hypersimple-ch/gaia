"use client";

import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { sanitizeMarkdownUrl } from "./markdown-url";

export type GaiaMarkdownProps = {
  children: string;
  className?: string;
};

const REMARK_PLUGINS = [remarkGfm];

function transformMarkdownUrl(url: string): string {
  return sanitizeMarkdownUrl(url) ?? "";
}

const markdownComponents: Components = {
  a({ href, title, children }) {
    const safeHref = sanitizeMarkdownUrl(href);
    if (!safeHref) {
      return <span className="gaia-markdown-unsafe-link">{children}</span>;
    }
    return (
      <a href={safeHref} title={title} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  table({ children }) {
    return (
      <div className="gaia-markdown-table-scroll">
        <table className="gaia-markdown-table">{children}</table>
      </div>
    );
  },
};

export function GaiaMarkdown({ children, className }: GaiaMarkdownProps) {
  return (
    <div className={className ? `gaia-markdown ${className}` : "gaia-markdown"}>
      <Markdown
        remarkPlugins={REMARK_PLUGINS}
        urlTransform={transformMarkdownUrl}
        components={markdownComponents}
      >
        {children}
      </Markdown>
    </div>
  );
}

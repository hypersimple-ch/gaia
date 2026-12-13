"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import { Button, Tooltip, TooltipTrigger } from "react-aria-components";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { extractCodeBlockText } from "./markdown-code";
import { sanitizeMarkdownUrl } from "./markdown-url";
import { Pictogram } from "./notice";

export type GaiaMarkdownProps = {
  children: string;
  className?: string;
  onCopyError?: () => void;
};

const REMARK_PLUGINS = [remarkGfm];
const COPY_FEEDBACK_MS = 2000;

const CopyErrorContext = createContext<(() => void) | undefined>(undefined);

function transformMarkdownUrl(url: string): string {
  return sanitizeMarkdownUrl(url) ?? "";
}

function MarkdownCodeBlock({ children }: ComponentPropsWithoutRef<"pre">) {
  const onCopyError = useContext(CopyErrorContext);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(copyTimer.current);
    };
  }, []);

  const codeText = extractCodeBlockText(children);

  async function handleCopy() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(codeText);
      if (!mounted.current) return;
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => {
        if (mounted.current) setCopied(false);
      }, COPY_FEEDBACK_MS);
    } catch {
      if (!mounted.current) return;
      clearTimeout(copyTimer.current);
      setCopied(false);
      onCopyError?.();
    }
  }

  return (
    <div className="gaia-markdown-code-block">
      <div className="gaia-markdown-code-toolbar">
        <span className="gaia-markdown-code-status" role="status">
          {copied ? "Copié" : ""}
        </span>
        <TooltipTrigger>
          <Button
            type="button"
            className="gaia-icon-button gaia-markdown-code-copy"
            aria-label="Copier le code"
            onPress={() => {
              void handleCopy();
            }}
          >
            <Pictogram name="copier" />
          </Button>
          <Tooltip className="chat-tooltip">Copier</Tooltip>
        </TooltipTrigger>
      </div>
      <pre className="gaia-markdown-pre">{children}</pre>
    </div>
  );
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
  pre: MarkdownCodeBlock,
  table({ children }) {
    return (
      <div className="gaia-markdown-table-scroll">
        <table className="gaia-markdown-table">{children}</table>
      </div>
    );
  },
};

export function GaiaMarkdown({ children, className, onCopyError }: GaiaMarkdownProps) {
  return (
    <div className={className ? `gaia-markdown ${className}` : "gaia-markdown"}>
      <CopyErrorContext.Provider value={onCopyError}>
        <Markdown
          remarkPlugins={REMARK_PLUGINS}
          urlTransform={transformMarkdownUrl}
          components={markdownComponents}
        >
          {children}
        </Markdown>
      </CopyErrorContext.Provider>
    </div>
  );
}

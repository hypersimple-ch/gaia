"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { Button, Tooltip } from "react-aria-components";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { createCopyController } from "./copy-controller";
import { extractCodeBlockText } from "./markdown-code";
import { rehypeAttachCursor } from "./markdown-cursor";
import { stabilizeStreamingMarkdown } from "./markdown-stream";
import { sanitizeMarkdownUrl } from "./markdown-url";
import { Pictogram } from "./notice";
import { TooltipTrigger } from "./tooltip";

export type GaiaMarkdownProps = {
  children: string;
  className?: string;
  onCopyError?: () => void;
  streaming?: boolean;
  cursor?: ReactNode;
};

const REMARK_PLUGINS = [remarkGfm];
const REHYPE_CURSOR_PLUGINS = [rehypeAttachCursor];

const CopyErrorContext = createContext<(() => void) | undefined>(undefined);
const CursorContext = createContext<ReactNode>(undefined);

function transformMarkdownUrl(url: string): string {
  return sanitizeMarkdownUrl(url) ?? "";
}

function CursorSlot() {
  const cursor = useContext(CursorContext);
  return <>{cursor}</>;
}

function MarkdownCodeBlock({ children }: ComponentPropsWithoutRef<"pre">) {
  const onCopyError = useContext(CopyErrorContext);
  const onCopyErrorRef = useRef(onCopyError);
  onCopyErrorRef.current = onCopyError;

  const [copied, setCopied] = useState(false);
  const controllerRef = useRef<ReturnType<typeof createCopyController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createCopyController({
      writeClipboard: async (text) => {
        if (!navigator.clipboard?.writeText) {
          throw new Error("Clipboard unavailable");
        }
        await navigator.clipboard.writeText(text);
      },
      onChange: (state) => {
        setCopied(state.copied);
        if (state.fallback) {
          onCopyErrorRef.current?.();
        }
      },
    });
  }
  const controller = controllerRef.current;

  const codeText = extractCodeBlockText(children);

  useEffect(() => {
    controller.mount();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    controller.resetForValueChange();
  }, [controller, codeText]);

  return (
    <div className="gaia-markdown-code-block">
      <div className="gaia-markdown-code-toolbar">
        {/* A copy made, the pictogram is a tick for two seconds; « Copié » is said to screen readers, not shown. */}
        <span className="gaia-visually-hidden" role="status">
          {copied ? "Copié" : ""}
        </span>
        <TooltipTrigger>
          <Button
            type="button"
            className="gaia-button gaia-icon-button gaia-markdown-code-copy"
            aria-label="Copier le code"
            onPress={() => {
              void controller.copy(codeText, { fallbackMessage: "Copie impossible." });
            }}
          >
            <Pictogram name={copied ? "coche" : "copier"} />
          </Button>
          <Tooltip className="gaia-tooltip">Copier</Tooltip>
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
  span({ node: _node, ...props }) {
    if ("data-gaia-cursor" in props) {
      return <CursorSlot />;
    }
    return <span {...props} />;
  },
  table({ children }) {
    return (
      <div className="gaia-markdown-table-scroll">
        <table className="gaia-markdown-table">{children}</table>
      </div>
    );
  },
};

export function GaiaMarkdown({
  children,
  className,
  onCopyError,
  streaming = false,
  cursor,
}: GaiaMarkdownProps) {
  const content = streaming ? stabilizeStreamingMarkdown(children) : children;
  const hasCursor = cursor !== undefined && cursor !== null && cursor !== false;

  return (
    <div className={className ? `gaia-markdown ${className}` : "gaia-markdown"}>
      <CopyErrorContext.Provider value={onCopyError}>
        <CursorContext.Provider value={cursor}>
          <Markdown
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={hasCursor ? REHYPE_CURSOR_PLUGINS : undefined}
            urlTransform={transformMarkdownUrl}
            components={markdownComponents}
          >
            {content}
          </Markdown>
        </CursorContext.Provider>
      </CopyErrorContext.Provider>
    </div>
  );
}

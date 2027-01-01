import { collectExplicitHtmlIds, uniqueHeadingId } from "./markdown-headings.js";

function addSourceLineAttributes(html, token) {
  if (!Number.isInteger(token.sourceLine)) return html;
  return html.replace(
    /^<([a-z][a-z0-9-]*)(?=[\s>])/i,
    `<$1 data-source-line="${token.sourceLine}" data-source-end-line="${token.sourceEndLine}"`,
  );
}

export function renderMarkdown(
  markdown,
  markdownParser,
  sanitizer,
  { sourceMetadata = false, highlightCodeBlocks = false } = {},
) {
  const usedHeadingIds = collectExplicitHtmlIds(markdown);
  const renderer = new markdownParser.Renderer();
  const tokens = markdownParser.lexer(markdown, { gfm: true, breaks: false });
  let sourceLine = 1;
  for (const token of tokens) {
    const raw = token.raw || "";
    if (sourceMetadata && token.type !== "space") {
      const lineBreaks = raw.match(/\r\n|\n|\r/g)?.length || 0;
      const hasTrailingLineBreak = /(?:\r\n|\n|\r)$/.test(raw);
      token.sourceLine = sourceLine;
      token.sourceEndLine = Math.max(sourceLine, sourceLine + lineBreaks - Number(hasTrailingLineBreak));
    }
    if (sourceMetadata) sourceLine += raw.match(/\r\n|\n|\r/g)?.length || 0;
  }

  renderer.heading = function (token) {
    const id = uniqueHeadingId(token.text, usedHeadingIds);
    const headingContent = this.parser.parseInline(token.tokens);
    return addSourceLineAttributes(
      `<h${token.depth}${id ? ` id="${id}"` : ""}>${headingContent}</h${token.depth}>\n`,
      token,
    );
  };
  const defaultRenderer = new markdownParser.Renderer();
  for (const method of ["paragraph", "list", "blockquote", "table", "hr", "html"]) {
    const defaultMethod = defaultRenderer[method];
    if (typeof defaultMethod !== "function") continue;
    renderer[method] = function (token) {
      return addSourceLineAttributes(defaultMethod.call(this, token), token);
    };
  }
  renderer.code = function (token) {
    let html = defaultRenderer.code.call(this, token);
    const openingLine = (token.raw || "").split(/\r\n|\n|\r/, 1)[0] || "";
    if (/^\s*(?:`{3,}|~{3,})/.test(openingLine)
      && Number.isInteger(token.sourceLine)
      && Number.isInteger(token.sourceEndLine)) {
      const contentStartLine = token.sourceLine + 1;
      const contentEndLine = Math.max(contentStartLine, token.sourceEndLine - 1);
      html = html.replace(
        /^<pre(?=[\s>])/,
        `<pre data-source-content-start-line="${contentStartLine}" data-source-content-end-line="${contentEndLine}"`,
      );
    }
    if (highlightCodeBlocks && token.lang) {
      const language = token.lang.trim().split(/\s+/, 1)[0].toLowerCase();
      const highlighter = globalThis.hljs;
      if (!highlighter) throw new Error("Highlight.js is required to highlight fenced code blocks.");
      if (highlighter.getLanguage(language)) {
        const highlighted = highlighter.highlight(token.text, { language, ignoreIllegals: true }).value;
        html = html.replace(/(<code\b[^>]*>)[\s\S]*?(<\/code>)/, `$1${highlighted}$2`);
      }
    }
    return addSourceLineAttributes(html, token);
  };

  const html = markdownParser.parser(tokens, {
    gfm: true,
    breaks: false,
    renderer,
  });
  return sanitizer.sanitize(html, {
    USE_PROFILES: { html: true },
  });
}

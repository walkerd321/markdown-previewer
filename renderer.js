import { collectExplicitHtmlIds, uniqueHeadingId } from "./markdown-headings.js";

function addSourceLineAttributes(html, token) {
  if (!Number.isInteger(token.sourceLine)) return html;
  return html.replace(
    /^<([a-z][a-z0-9-]*)(?=[\s>])/i,
    `<$1 data-source-line="${token.sourceLine}" data-source-end-line="${token.sourceEndLine}"`,
  );
}

export function renderMarkdown(markdown, markdownParser, sanitizer, { sourceMetadata = false } = {}) {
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
  for (const method of ["paragraph", "code", "list", "blockquote", "table", "hr", "html"]) {
    const defaultMethod = defaultRenderer[method];
    if (typeof defaultMethod !== "function") continue;
    renderer[method] = function (token) {
      return addSourceLineAttributes(defaultMethod.call(this, token), token);
    };
  }

  const html = markdownParser.parser(tokens, {
    gfm: true,
    breaks: false,
    renderer,
  });
  return sanitizer.sanitize(html, {
    USE_PROFILES: { html: true },
  });
}

import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import { marked } from "marked";
import { renderMarkdown } from "../renderer.js";

const window = new JSDOM("").window;
const sanitizer = createDOMPurify(window);

after(() => window.close());

describe("renderMarkdown", () => {
  it("renders headings and inline links", () => {
    const html = renderMarkdown("# Guide\n\n[Docs](https://example.com)", marked, sanitizer);

    assert.match(html, /<h1[^>]*id="guide">Guide<\/h1>/);
    assert.match(html, /<a href="https:\/\/example\.com">Docs<\/a>/);
  });

  it("adds unique heading IDs for working local links", () => {
    const html = renderMarkdown("# What's New\n\n[Jump](#whats-new)\n\n# What's New", marked, sanitizer);

    assert.match(html, /<h1[^>]*id="whats-new">What's New<\/h1>/);
    assert.match(html, /<a href="#whats-new">Jump<\/a>/);
    assert.match(html, /<h1[^>]*id="whats-new-1">What's New<\/h1>/);
  });

  it("renders inline and fenced code without interpreting its contents", () => {
    const html = renderMarkdown("Use `x < y`.\n\n```js\nalert(1)\n```", marked, sanitizer);

    assert.match(html, /<code>x &lt; y<\/code>/);
    assert.match(html, /<pre[^>]*><code class="language-js">alert\(1\)\n<\/code><\/pre>/);
  });

  it("renders nested lists", () => {
    const html = renderMarkdown("- Parent\n  - Child", marked, sanitizer);

    assert.match(html, /<ul[^>]*>[\s\S]*<li>Parent[\s\S]*<ul>[\s\S]*<li>Child<\/li>/);
  });

  it("adds source line ranges to rendered block elements", () => {
    const markdown = "Intro\n\n## Details\n\n```txt\nA\nB\n```\n\n|A|\n|-|\n|B|";
    const html = renderMarkdown(markdown, marked, sanitizer, { sourceMetadata: true });

    assert.match(html, /<p data-source-line="1" data-source-end-line="1">Intro<\/p>/);
    assert.match(html, /<h2 data-source-line="3" data-source-end-line="3" id="details">Details<\/h2>/);
    assert.match(html, /<pre[^>]*data-source-line="5" data-source-end-line="8"/);
    assert.match(html, /<pre[^>]*data-source-content-start-line="6" data-source-content-end-line="7"/);
    assert.match(html, /<table data-source-line="10" data-source-end-line="12">/);
  });

  it("renders GitHub-flavored Markdown tables", () => {
    const html = renderMarkdown("| Name | Value |\n| --- | ---: |\n| size | 3 |", marked, sanitizer);

    assert.match(html, /<table[^>]*>/);
    assert.match(html, /<th>Name<\/th>/);
    assert.match(html, /<td(?:\s[^>]*)?>3<\/td>/);
  });

  it("removes scripts, event handlers, and unsafe URL schemes", () => {
    const html = renderMarkdown(
      '<script>alert("x")</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">bad link</a>',
      marked,
      sanitizer,
    );
    const parsed = new window.DOMParser().parseFromString(html, "text/html");

    assert.equal(parsed.querySelector("script"), null);
    assert.equal(parsed.querySelector("img")?.hasAttribute("onerror"), false);
    assert.equal(parsed.querySelector("a")?.hasAttribute("href"), false);
  });
});

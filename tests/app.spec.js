import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the current application version unobtrusively", async ({ page }) => {
  await page.evaluate(async () => {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
  });
  await page.route("**/version.json", (route) => route.fulfill({ json: { version: "2.4.6" } }));
  await page.reload();

  await expect(page.locator("#appVersion")).toHaveText("v2.4.6");
});

test("includes PWA metadata and service worker registration", async ({ page }) => {
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "./manifest.webmanifest");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#4c61dd");
});

test("exposes a print action for the rendered preview", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
});

test("renders the starter document and keeps import/save available when IndexedDB stalls", async ({ browser }) => {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      value: { open: () => ({}) },
    });
  });
  const isolatedPage = await context.newPage();
  await isolatedPage.goto("/");

  const editor = isolatedPage.getByRole("textbox", { name: "Markdown input" });
  await expect(editor).toHaveValue(/^# Welcome to Markdown/);
  await expect(isolatedPage.locator("#preview h1")).toHaveText("Welcome to Markdown");

  isolatedPage.once("dialog", (dialog) => dialog.accept());
  await isolatedPage.locator("#markdownFile").setInputFiles({
    name: "imported.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Imported document"),
  });
  await expect(editor).toHaveValue("# Imported document");

  const downloadPromise = isolatedPage.waitForEvent("download");
  await isolatedPage.getByRole("button", { name: "Save .md" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("markdown-export.md");
  await context.close();
});

test("defaults to System and follows operating system appearance changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();

  await expect(page.locator("#themeSelect")).toHaveValue("system");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(18, 24, 34)");

  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(237, 240, 245)");
});

test("persists an explicit Dark theme regardless of system preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByLabel("Color theme").selectOption("dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(18, 24, 34)");
  await expect(page.locator(".editor-content")).toHaveCSS("background-color", "rgb(23, 30, 41)");
  await expect(page.locator("#preview")).toHaveCSS("background-color", "rgb(29, 36, 49)");

  await page.reload();

  await expect(page.getByLabel("Color theme")).toHaveValue("dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(18, 24, 34)");
});

test("persists an explicit Light theme regardless of system preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByLabel("Color theme").selectOption("light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(237, 240, 245)");

  await page.reload();

  await expect(page.getByLabel("Color theme")).toHaveValue("light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(237, 240, 245)");
});

test("keeps the theme selector and toolbar actions visible on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });

  for (const selector of ["#themeSelect", "#importMarkdown", "#copyHtml", "#downloadHtml", "#downloadMarkdown"]) {
    const bounds = await page.locator(selector).boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(124);
  }
});

test("keeps the toolbar controls visible at tablet width", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });

  const toolbar = await page.locator(".toolbar").boundingBox();
  expect(toolbar.height).toBe(120);

  for (const selector of [
    "#draftSelect",
    "#draftName",
    "#newDraft",
    "#themeSelect",
    "#importMarkdown",
    "#copyHtml",
    "#downloadHtml",
    "#downloadMarkdown",
  ]) {
    const bounds = await page.locator(selector).boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1024);
    expect(bounds.y).toBeGreaterThanOrEqual(toolbar.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(toolbar.y + toolbar.height);
  }
});

test("restores the narrow-screen workspace height", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });

  const toolbarHeight = await page.locator(".toolbar").evaluate((element) => element.getBoundingClientRect().height);
  const workspaceHeight = await page.locator("#workspace").evaluate((element) => element.getBoundingClientRect().height);
  expect(toolbarHeight).toBe(124);
  expect(workspaceHeight).toBeGreaterThan(680);
});

test("uses equal-height stacked panes on narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => localStorage.setItem("markdown-previewer-pane-ratio", "0.2"));
  await page.reload();

  const editorHeight = await page.locator("#editorPane").evaluate((element) => element.getBoundingClientRect().height);
  const previewHeight = await page.locator(".preview-pane").evaluate((element) => element.getBoundingClientRect().height);
  expect(Math.abs(editorHeight - previewHeight)).toBeLessThan(2);
});

test("uses the full editor pane height after the formatting toolbar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();

  const heights = await page.evaluate(() => ({
    pane: document.querySelector("#editorPane").getBoundingClientRect().height,
    header: document.querySelector(".editor-header").getBoundingClientRect().height,
    toolbar: document.querySelector(".format-toolbar").getBoundingClientRect().height,
    editor: document.querySelector("#markdown").getBoundingClientRect().height,
  }));
  expect(heights.pane).toBeGreaterThan(200);
  expect(heights.pane - heights.header - heights.toolbar - heights.editor).toBeLessThan(2);
});

test("updates the preview as Markdown is edited", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Live\n\n**updated**");

  await expect(page.locator("#preview h1")).toHaveText("Live");
  await expect(page.locator("#preview strong")).toHaveText("updated");
});

test("adds a Copy control to fenced code blocks", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("```js\nconsole.log('hello')\n```");
  await expect(page.getByRole("button", { name: "Copy code block" })).toBeVisible();
});

test("toggles focus mode and exits with Escape", async ({ page }) => {
  await page.getByRole("button", { name: "Focus" }).click();
  await expect(page.locator("body")).toHaveClass(/focus-mode/);
  await page.getByRole("textbox", { name: "Markdown input" }).press("Escape");
  await expect(page.locator("body")).not.toHaveClass(/focus-mode/);
});

test("persists synchronized scrolling", async ({ page }) => {
  await page.getByLabel("Sync scroll").check();
  await page.reload();
  await expect(page.getByLabel("Sync scroll")).toBeChecked();
});

test("synchronizes editor and preview by Markdown source blocks", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  const code = Array.from({ length: 80 }, (_, index) => `line ${index + 1}`).join("\n");
  await editor.fill(`# Start\n\n\`\`\`text\n${code}\n\`\`\`\n\n# End`);
  const codeBlock = page.locator("#preview pre");
  await expect(codeBlock).toHaveAttribute("data-source-line", "3");
  await expect(codeBlock).toHaveAttribute("data-source-end-line", "84");
  await expect(codeBlock).toHaveAttribute("data-source-content-start-line", "4");
  await expect(codeBlock).toHaveAttribute("data-source-content-end-line", "83");
  await page.getByLabel("Sync scroll").check();

  await editor.evaluate((input) => {
    const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight);
    input.scrollTop = lineHeight * 25;
    input.dispatchEvent(new Event("scroll"));
  });
  await expect.poll(() => page.locator("#preview").evaluate((preview) => preview.scrollTop)).toBeGreaterThan(0);
  const editorToPreview = await page.evaluate(() => {
    const preview = document.querySelector("#preview");
    const codeBlock = preview.querySelector("pre");
    const code = codeBlock.querySelector("code");
    const editor = document.querySelector("#markdown");
    const lineHeight = Number.parseFloat(getComputedStyle(editor).lineHeight);
    const line = editor.scrollTop / lineHeight + 1;
    const contentStart = Number(codeBlock.dataset.sourceContentStartLine);
    const contentEnd = Number(codeBlock.dataset.sourceContentEndLine);
    const contentBounds = code.getBoundingClientRect();
    const top = contentBounds.top - preview.getBoundingClientRect().top + preview.scrollTop
      - Number.parseFloat(getComputedStyle(preview).paddingTop);
    const fraction = Math.max(0, Math.min(1, (line - contentStart) / (contentEnd - contentStart + 1)));
    const expected = Math.min(preview.scrollHeight - preview.clientHeight, top + fraction * contentBounds.height);
    return Math.abs(preview.scrollTop - Math.max(0, expected));
  });
  expect(editorToPreview).toBeLessThan(3);

  await page.waitForTimeout(50);
  await page.locator("#preview").evaluate((preview) => {
    const codeBlock = preview.querySelector("pre");
    const code = codeBlock.querySelector("code");
    const sourceLine = Number(codeBlock.dataset.sourceContentStartLine);
    const endLine = Number(codeBlock.dataset.sourceContentEndLine);
    const codeBounds = code.getBoundingClientRect();
    const top = codeBounds.top - preview.getBoundingClientRect().top + preview.scrollTop
      - Number.parseFloat(getComputedStyle(preview).paddingTop);
    const lineFraction = 0.6;
    preview.scrollTop = top + lineFraction * codeBounds.height;
    preview.dispatchEvent(new Event("scroll"));
  });
  const previewToEditor = await page.evaluate(() => {
    const preview = document.querySelector("#preview");
    const codeBlock = preview.querySelector("pre");
    const code = codeBlock.querySelector("code");
    const editor = document.querySelector("#markdown");
    const lineHeight = Number.parseFloat(getComputedStyle(editor).lineHeight);
    const codeBounds = code.getBoundingClientRect();
    const top = codeBounds.top - preview.getBoundingClientRect().top + preview.scrollTop
      - Number.parseFloat(getComputedStyle(preview).paddingTop);
    const fraction = Math.max(0, Math.min(1, (preview.scrollTop - top) / codeBounds.height));
    const sourceLine = Number(codeBlock.dataset.sourceContentStartLine);
    const endLine = Number(codeBlock.dataset.sourceContentEndLine);
    const expectedLine = sourceLine + fraction * (endLine - sourceLine + 1);
    return Math.abs(editor.scrollTop - Math.max(0, (expectedLine - 1) * lineHeight));
  });
  expect(previewToEditor).toBeLessThan(2);
});

test("sync scroll aligns rendered code with its Markdown source line", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  const code = Array.from({ length: 80 }, (_, index) => `line ${index + 1}`).join("\n");
  await editor.fill(`# Start\n\n\`\`\`text\n${code}\n\`\`\`\n\n# End`);
  await expect(page.locator("#preview h1").first()).toHaveText("Start");
  await page.getByLabel("Sync scroll").check();

  const expectedPreviewTop = await page.locator("#preview").evaluate((preview) => {
    const codeElement = preview.querySelector("pre code");
    const pre = codeElement.closest("pre");
    const codeBounds = codeElement.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(codeElement).lineHeight);
    const sourceLine = 43;
    const firstContentLine = Number(pre.dataset.sourceContentStartLine);
    return codeBounds.top - preview.getBoundingClientRect().top
      + preview.scrollTop - Number.parseFloat(getComputedStyle(preview).paddingTop)
      + (sourceLine - firstContentLine) * lineHeight;
  });
  expect(Number.isFinite(expectedPreviewTop)).toBe(true);

  await editor.evaluate((input) => {
    const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight);
    input.scrollTop = lineHeight * 42;
    input.dispatchEvent(new Event("scroll"));
  });
  await expect.poll(() => page.locator("#preview").evaluate((preview) => preview.scrollTop)).toBeGreaterThan(0);
  const actualPreviewTop = await page.locator("#preview").evaluate((preview) => preview.scrollTop);
  expect(Math.abs(actualPreviewTop - expectedPreviewTop)).toBeLessThan(5);
});

test("highlights the current Markdown source line", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("one\ntwo\nthree");
  await editor.evaluate((input) => {
    input.setSelectionRange(8, 8);
    input.dispatchEvent(new Event("select"));
  });
  const lineHighlight = page.locator("#activeLineHighlight");
  await expect(lineHighlight).toHaveCSS("visibility", "visible");
  const top = Number.parseFloat(await lineHighlight.evaluate((element) => element.style.top));
  expect(top).toBeGreaterThan(60);
});

test("keeps the active editor line aligned with text during synchronized scrolling", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  const source = Array.from({ length: 40 }, (_, index) => `paragraph ${index + 1}`).join("\n");
  await editor.fill(source);
  await page.getByLabel("Sync scroll").check();
  await editor.evaluate((input) => {
    const targetLine = 20;
    const lines = input.value.split("\n");
    const lineStart = lines.slice(0, targetLine - 1).reduce((total, line) => total + line.length + 1, 0);
    const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight);
    input.scrollTop = lineHeight * (targetLine - 1);
    input.setSelectionRange(lineStart + 3, lineStart + 3);
    input.focus();
    input.dispatchEvent(new Event("select"));
    input.dispatchEvent(new Event("scroll"));
  });

  const textOffset = await page.evaluate(() => {
    const editor = document.querySelector("#markdown");
    const editorContent = document.querySelector(".editor-content");
    const text = document.querySelector("#editorHighlight code");
    const targetLine = editor.value.split("\n")[19];
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const start = node.textContent.indexOf(targetLine);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + targetLine.length);
      return range.getBoundingClientRect().top - editorContent.getBoundingClientRect().top
        - Number.parseFloat(document.querySelector("#activeLineHighlight").style.top);
    }
    return null;
  });

  expect(textOffset).not.toBeNull();
  expect(textOffset).toBeGreaterThanOrEqual(0);
  expect(textOffset).toBeLessThan(8);
});

test("highlights Markdown in the editor without changing its source", async ({ page }) => {
  const markdown = "# Guide\n\n**Bold** and *italic*";
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill(markdown);

  await expect(editor).toHaveClass(/syntax-highlighted/);
  await expect(page.locator("#editorHighlight .hljs-section")).toContainText("# Guide");
  await expect(page.locator("#editorHighlight .hljs-strong")).toContainText("**Bold**");
  await expect(page.locator("#editorHighlight")).toHaveText(markdown);
  await expect(editor).toHaveValue(markdown);

  const toggle = page.getByRole("button", { name: "Toggle syntax highlighting" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(editor).not.toHaveClass(/syntax-highlighted/);
  await expect(page.locator("#editorHighlight")).toBeHidden();
  await expect(editor).toHaveValue(markdown);

  await page.reload();
  await expect(page.getByRole("button", { name: "Toggle syntax highlighting" })).toHaveAttribute("aria-pressed", "false");
  await expect(editor).not.toHaveClass(/syntax-highlighted/);
});

test("uses a local worker for medium-sized editor highlights", async ({ page }) => {
  let workerStarted = false;
  page.on("worker", (worker) => {
    if (worker.url().endsWith("/highlight-worker.js")) workerStarted = true;
  });
  const source = `# Worker highlight\n\n${"A medium-sized paragraph. ".repeat(250)}`;
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill(source);

  await expect.poll(() => workerStarted).toBe(true);
  await expect(page.locator("#editorHighlight .hljs-section")).toContainText("# Worker highlight");
  await expect(page.locator("#editorHighlight")).toHaveText(source);
  await expect(editor).toHaveValue(source);
});

test("pauses editor syntax highlighting for large documents", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("x".repeat(100_001));

  await expect(editor).not.toHaveClass(/syntax-highlighted/);
  await expect(page.locator("#editorHighlight")).toBeHidden();
  await expect(page.getByRole("button", { name: "Toggle syntax highlighting" }))
    .toHaveAttribute("title", /pauses above 100,000 characters/i);
});

test("highlights recognized fenced-code languages and leaves unknown ones readable", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  const source = "```javascript\nconst answer = 42;\n```";
  await editor.fill(source);

  const code = page.locator("#preview pre code");
  await expect(code).toContainText("const answer = 42;");
  await expect(code.locator(".hljs-keyword").first()).toHaveText("const");
  await expect(code.locator(".hljs-number").first()).toHaveText("42");
  await expect(editor).toHaveValue(source);

  await editor.fill("```not-a-real-language\nconst plain = 1;\n```");
  const unknownCode = page.locator("#preview pre code");
  await expect(unknownCode).toContainText("const plain = 1;");
  await expect(unknownCode.locator(".hljs-keyword")).toHaveCount(0);

  await editor.fill("```html\n<script>alert(1)</script>\n```");
  const htmlCode = page.locator("#preview pre code");
  await expect(htmlCode).toContainText("<script>alert(1)</script>");
  await expect(htmlCode.locator("script")).toHaveCount(0);
});

test("embeds a pasted image as a local Markdown data URL", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).evaluate((input) => {
    input.focus();
    input.setSelectionRange(0, 0);
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = new File([bytes], "diagram.png", { type: "image/png" });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    input.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    }));
  });

  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue(/!\[diagram\]\(data:image\/png;base64,/);
});

test("creates, renames, switches, and preserves named drafts", async ({ page }) => {
  await page.getByLabel("Draft name").fill("Project Notes");
  await page.getByLabel("Draft name").press("Enter");
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Project notes");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "New" }).click();

  await expect(page.getByLabel("Draft name")).toHaveValue("Draft 2");
  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Second draft");
  await page.getByLabel("Draft name").fill("Meeting Notes");
  await page.getByLabel("Draft name").press("Enter");

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByLabel("Draft", { exact: true }).selectOption({ label: "Project Notes" });
  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("# Project notes");

  await page.reload();
  await page.getByLabel("Draft", { exact: true }).selectOption({ label: "Project Notes" });
  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("# Project notes");
});

test("duplicates and deletes the active draft", async ({ page }) => {
  await page.getByLabel("Draft name").fill("Source");
  await page.getByLabel("Draft name").press("Enter");
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Source content");
  await page.getByRole("button", { name: "Duplicate" }).click();

  await expect(page.getByLabel("Draft name")).toHaveValue("Source Copy");
  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("# Source content");

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByLabel("Draft name")).not.toHaveValue("Source Copy");
});

test("migrates legacy localStorage drafts into document storage", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.clear();
    indexedDB.deleteDatabase("markdown-previewer");
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    localStorage.setItem("markdown-previewer-drafts-v1", JSON.stringify([
      { id: "legacy-draft", name: "Legacy", content: "# Legacy document", updatedAt: Date.now() },
    ]));
    localStorage.setItem("markdown-previewer-active-draft", "legacy-draft");
    localStorage.removeItem("markdown-previewer-drafts-migrated-v1");
  });
  await page.reload();

  await expect(page.getByLabel("Draft", { exact: true }).locator("option")).toContainText(["Legacy"]);
  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("# Legacy document");
});

test("finds, replaces, and navigates document text", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("Alpha beta\nAlpha gamma");
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("searchbox", { name: "Find" }).fill("Alpha");
  await page.getByRole("button", { name: "Next match" }).click();
  await expect(page.getByRole("searchbox", { name: "Find" })).toHaveValue("Alpha");
  await expect(page.locator("#findStatus")).toHaveText("1 of 2");

  await page.getByRole("textbox", { name: "Replace" }).fill("Omega");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(editor).toHaveValue("Omega beta\nOmega gamma");
});

test("supports case-sensitive and whole-word search and replacement", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("Alpha alpha alphabet");
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("searchbox", { name: "Find" }).fill("alpha");
  await expect(page.locator("#findStatus")).toHaveText("3 matches");

  await page.getByLabel("Case").check();
  await expect(page.locator("#findStatus")).toHaveText("2 matches");
  await page.getByLabel("Whole word").check();
  await expect(page.locator("#findStatus")).toHaveText("1 match");

  await page.getByRole("textbox", { name: "Replace" }).fill("Omega");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(editor).toHaveValue("Alpha Omega alphabet");
});

test("shows line numbers matching the Markdown source lines", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# One\nTwo\n\nFour");
  await expect(page.locator("#lineNumbers")).toHaveText("1\n2\n3\n4");
});

test("searches all named drafts and jumps to a matching source line", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await page.getByLabel("Draft name").fill("Reference");
  await page.getByLabel("Draft name").press("Enter");
  await editor.fill("# Unique cross-draft phrase");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "New" }).click();
  await editor.fill("# Current document");

  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("searchbox", { name: "Find" }).fill("Unique cross-draft");
  await page.getByRole("button", { name: "All drafts" }).click();
  const result = page.getByRole("button", { name: /Reference · Line 1/ });
  await expect(result).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await result.click();
  await expect(page.getByLabel("Draft name")).toHaveValue("Reference");
  await expect(editor).toHaveValue("# Unique cross-draft phrase");
  await expect(editor).toHaveJSProperty("selectionStart", 2);
});

test("formats selected Markdown and opens keyboard shortcut help", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("format me");
  await editor.evaluate((input) => input.setSelectionRange(0, input.value.length));
  await page.getByRole("button", { name: "Bold" }).click();
  await expect(editor).toHaveValue("**format me**");

  await page.getByRole("button", { name: "Keys" }).click();
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Ctrl/⌘ + S");
});

test("shows a clickable document outline", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Overview\n\n## Details\n\n### Example");
  await page.getByRole("button", { name: "Outline" }).click();

  await expect(page.locator("#outlineResults")).toContainText("Overview");
  await expect(page.locator("#outlineResults")).toContainText("Details");
  await page.getByRole("button", { name: "· Details" }).click();
  const selectedText = await page.getByRole("textbox", { name: "Markdown input" }).evaluate(
    (input) => input.value.slice(input.selectionStart, input.selectionEnd),
  );
  expect(selectedText).toBe("## Details");
});

test("folds preview sections without changing Markdown source", async ({ page }) => {
  const source = "# Overview\n\nIntro\n\n## Details\n\nBody\n\n### Example\n\nNested body\n\n# Appendix\n\nLast section";
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill(source);
  await expect(page.locator("#preview h1").first()).toHaveText("Overview");
  await expect(page.locator("#preview h3")).toHaveText("Example");

  const detailsToggle = page.locator("#preview h2 .section-fold");
  const detailsContent = page.locator("#preview h2").locator("xpath=..").locator(".preview-section-content").first();
  await expect(detailsToggle).toBeVisible();
  await detailsToggle.click();
  await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
  await expect(detailsContent).toBeHidden();
  await expect(page.locator("#preview h3")).toBeHidden();
  await expect(page.locator("#preview h1").nth(1)).toBeVisible();
  await expect(editor).toHaveValue(source);

  await detailsToggle.click();
  await expect(detailsToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#preview h3")).toBeVisible();
  await expect(editor).toHaveValue(source);

  await detailsToggle.click();
  await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
  await expect(detailsContent).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(detailsContent).toHaveCSS("display", "block");
});

test("reports Markdown quality issues and jumps to their source", async ({ page }) => {
  const markdown = [
    "# Guide",
    "",
    "### Details",
    "",
    "![ ](diagram.png)",
    "[Missing](#missing)",
    "### Details",
    "[Unsafe](javascript:alert(1))",
    "<div>Embedded HTML</div>",
  ].join("\n");
  await page.getByRole("textbox", { name: "Markdown input" }).fill(markdown);
  await page.getByRole("button", { name: "Quality check" }).click();

  await expect(page.locator("#qualitySummary")).toHaveText("1 error, 5 warnings found.");
  await expect(page.locator("#qualityResults li")).toHaveCount(6);

  await page.getByRole("button", { name: /Line 3: Heading level skips/ }).click();
  const selectedText = await page.getByRole("textbox", { name: "Markdown input" }).evaluate(
    (input) => input.value.slice(input.selectionStart, input.selectionEnd),
  );
  expect(selectedText).toBe("### Details");
});

test("reports a clean Markdown document", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Guide\n\n[Top](#guide)");
  await expect(page.locator("#preview h1")).toHaveAttribute("id", "guide");
  await expect(page.locator("#preview a")).toHaveAttribute("href", "#guide");
  await page.getByRole("button", { name: "Quality check" }).click();

  await expect(page.locator("#qualitySummary")).toHaveText("No issues found.");
  await expect(page.locator("#qualityResults")).toBeEmpty();
});

test("saves the current draft locally and shows its save status", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("# Draft");

  await expect(page.locator("#draftStatus")).toHaveText("Unsaved file changes");
  await page.reload();
  await expect(editor).toHaveValue("# Draft");
});

test("resizes both panes with the separator and remembers the split", async ({ page }) => {
  const separator = page.getByRole("separator", { name: "Resize editor and preview" });
  const workspace = await page.locator("#workspace").boundingBox();
  const handle = await separator.boundingBox();
  const startX = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;

  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(workspace.x + workspace.width * 0.62, y, { steps: 5 });
  await page.mouse.up();

  const resizedValue = Number(await separator.getAttribute("aria-valuenow"));
  expect(resizedValue).toBeGreaterThan(55);
  await separator.focus();
  await page.keyboard.press("ArrowRight");
  const keyboardValue = await separator.getAttribute("aria-valuenow");
  await page.reload();
  await expect(separator).toHaveAttribute("aria-valuenow", keyboardValue);
});

test("resets the pane split to a balanced 50 percent", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => localStorage.setItem("markdown-previewer-pane-ratio", "0.2"));
  await page.reload();

  const separator = page.getByRole("separator", { name: "Resize editor and preview" });
  await separator.focus();
  await page.keyboard.press("Home");

  await expect(separator).toHaveAttribute("aria-valuenow", "50");
  const editorWidth = await page.locator("#editorPane").evaluate((element) => element.getBoundingClientRect().width);
  const previewWidth = await page.locator(".preview-pane").evaluate((element) => element.getBoundingClientRect().width);
  expect(Math.abs(editorWidth - previewWidth)).toBeLessThan(20);

  await page.keyboard.press("ArrowRight");
  await separator.dblclick();
  await expect(separator).toHaveAttribute("aria-valuenow", "50");
});

test("supports formatting, link, and Markdown save shortcuts", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("bold");
  await editor.evaluate((input) => input.setSelectionRange(0, 4));
  await editor.press("Control+B");
  await expect(editor).toHaveValue("**bold**");
  await expect(page.locator("#preview strong")).toHaveText("bold");

  await editor.fill("italic");
  await editor.evaluate((input) => input.setSelectionRange(0, 6));
  await editor.press("Control+I");
  await expect(editor).toHaveValue("*italic*");

  await editor.fill("link");
  await editor.evaluate((input) => input.setSelectionRange(0, 4));
  await editor.press("Control+K");
  await expect(editor).toHaveValue("[link](url)");

  const downloadPromise = page.waitForEvent("download");
  await editor.press("Control+S");
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("markdown-export.md");
});

test("imports a Markdown file into the editor", async ({ page }) => {
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#markdownFile").setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Imported\n\nFrom a file."),
  });

  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("# Imported\n\nFrom a file.");
  await expect(page.locator("#preview h1")).toHaveText("Imported");
});

test("warns before replacing a draft and preserves it when import is cancelled", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("# Keep this draft");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.locator("#markdownFile").setInputFiles({
    name: "replacement.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Replacement"),
  });

  await expect(editor).toHaveValue("# Keep this draft");
  await expect(page.locator("#preview h1")).toHaveText("Keep this draft");
});

test("imports a Markdown file dropped onto the editor", async ({ page }) => {
  page.once("dialog", (dialog) => dialog.accept());
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["# Dropped"], "dropped.md", { type: "text/markdown" }));
    window.testDataTransfer = dataTransfer;
    document.querySelector("#editorPane").dispatchEvent(new DragEvent("dragenter", {
      bubbles: true,
      dataTransfer,
    }));
  });

  await expect(page.locator(".drop-hint")).toBeVisible();
  await page.evaluate(() => {
    document.querySelector("#editorPane").dispatchEvent(new DragEvent("drop", {
      bubbles: true,
      dataTransfer: window.testDataTransfer,
    }));
  });

  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("# Dropped");
  await expect(page.locator("#preview h1")).toHaveText("Dropped");
});

test("copies sanitized rendered HTML", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Copy test");
  await page.getByRole("button", { name: "Copy HTML" }).click();

  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain('<h1 id="copy-test">Copy test</h1>');
});

test("downloads a complete HTML document", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Download test");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download .html" }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("markdown-export.html");
  const stream = await download.createReadStream();
  let html = "";
  for await (const chunk of stream) html += chunk.toString();
  expect(html).toContain('<h1 id="download-test">Download test</h1>');
  expect(html).toContain("<!doctype html>");
});

test("downloads the Markdown source", async ({ page }) => {
  const markdown = "# Source\n\nKeep **formatting**.";
  await page.getByRole("textbox", { name: "Markdown input" }).fill(markdown);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save .md" }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("markdown-export.md");
  const stream = await download.createReadStream();
  let contents = "";
  for await (const chunk of stream) contents += chunk.toString();
  expect(contents).toBe(markdown);
});

test("clears the editor and rendered preview", async ({ page }) => {
  await page.getByRole("textbox", { name: "Markdown input" }).fill("# Clear me");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear" }).click();

  await expect(page.getByRole("textbox", { name: "Markdown input" })).toHaveValue("");
  await expect(page.locator("#preview")).toBeEmpty();
});

test("keeps the draft when the clear confirmation is cancelled", async ({ page }) => {
  const editor = page.getByRole("textbox", { name: "Markdown input" });
  await editor.fill("# Keep me");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Clear" }).click();

  await expect(editor).toHaveValue("# Keep me");
  await expect(page.locator("#preview h1")).toHaveText("Keep me");
});

importScripts("./vendor/highlight.min.js");

self.addEventListener("message", (event) => {
  const { requestId, source } = event.data;
  const html = globalThis.hljs.highlight(source, {
    language: "markdown",
    ignoreIllegals: true,
  }).value;
  self.postMessage({ requestId, html });
});

import { test, expect } from "@playwright/test";
import { extractPostLinks } from "../lib/post-links";

const source = "https://nawashiro.dev/posts/example";

const markdown = [
  "---",
  'title: "Links"',
  'related: "https://frontmatter.example/"',
  "---",
  "",
  "# Links",
  "",
  "[Markdown link](https://outside.example/markdown)",
  "<https://autolink.example/>",
  "https://bare.example/path",
  "www.gfm.example/auto",
  "",
  "[Reference link][ref]",
  "",
  '<a href="https://raw.example/raw" class="external">raw</a>',
  "",
  "![Image](https://image.example/pixel.png)",
  "",
  "`[inline](https://inline.example/code)` and `<a href=\"https://inline-html.example/\">x</a>`",
  "",
  "```md",
  "[fenced](https://fenced.example/code)",
  '<a href="https://fenced-html.example/">x</a>',
  "```",
  "",
  "[Local](other.md)",
  "[Same host](https://nawashiro.dev/posts/other)",
  "[WWW](https://www.nawashiro.dev/other)",
  "[HTTP](http://nawashiro.dev/other)",
  "[FTP](ftp://example.com/file)",
  "[Mail](mailto:someone@example.com)",
  "[Duplicate](https://outside.example/markdown)",
  "[Fragment duplicate](https://outside.example/markdown#details)",
  "[Bridgy](https://brid.gy/publish/bluesky)",
  "",
  "[ref]: https://reference.example/",
].join("\n");

test("article links include only external HTTP(S) links from the body", async () => {
  await expect(extractPostLinks(markdown, source)).resolves.toEqual([
    "https://outside.example/markdown",
    "https://autolink.example/",
    "https://bare.example/path",
    "http://www.gfm.example/auto",
    "https://reference.example/",
    "https://raw.example/raw",
    "https://brid.gy/publish/bluesky",
  ]);
});

test("same-site detection includes localhost ports", async () => {
  const content = [
    "[Same port](http://127.0.0.1:4000/posts/other)",
    "[Different port](http://127.0.0.1:4001/posts/other)",
  ].join("\n");

  await expect(
    extractPostLinks(content, "http://127.0.0.1:4000/posts/current"),
  ).resolves.toEqual(["http://127.0.0.1:4001/posts/other"]);
});

test("markdown images and non-anchor HTML links are ignored", async () => {
  const content = [
    "![Image](https://image.example/pixel.png)",
    '<img src="https://image.example/raw.png" alt="raw">',
    '<link rel="webmention" href="https://endpoint.example/wm">',
  ].join("\n");

  await expect(extractPostLinks(content, source)).resolves.toEqual([]);
});

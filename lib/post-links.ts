import matter from "gray-matter";
import rehypeRaw from "rehype-raw";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { canonicalizeOutboundUrl } from "./outbound-webmentions";
import type { HastNode } from "./post-summary";

const getSiteKey = (url: URL): string =>
  `${url.hostname.toLowerCase().replace(/^www\./, "")}:${url.port}`;

const getHref = (node: HastNode): string | null => {
  const href = node.properties?.href;
  return typeof href === "string" ? href : null;
};

export async function extractPostLinks(
  fileContents: string,
  sourceUrl: string,
): Promise<string[]> {
  let baseUrl: URL;
  try {
    baseUrl = new URL(sourceUrl);
  } catch {
    throw new Error(`Invalid post source URL: ${sourceUrl}`);
  }
  if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
    throw new Error(`Invalid post source URL: ${sourceUrl}`);
  }

  const content = matter(fileContents).content;
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw);
  const tree = (await processor.run(processor.parse(content))) as HastNode;

  const sourceSite = getSiteKey(baseUrl);
  const links: string[] = [];
  const seen = new Set<string>();

  const collect = (node: HastNode) => {
    if (node.type === "element" && node.tagName === "a") {
      const href = getHref(node);
      if (href !== null) {
        try {
          const resolved = new URL(href, baseUrl);
          if (
            (resolved.protocol === "http:" || resolved.protocol === "https:") &&
            getSiteKey(resolved) !== sourceSite
          ) {
            const key = canonicalizeOutboundUrl(resolved.toString());
            if (key && !seen.has(key)) {
              seen.add(key);
              links.push(resolved.toString());
            }
          }
        } catch {}
      }
    }

    for (const child of node.children ?? []) collect(child);
  };

  collect(tree);
  return links;
}

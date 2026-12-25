import fs from "fs";
import path from "path";
import type { Root } from "mdast";
import matter, { type GrayMatterFile } from "gray-matter";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import { unified } from "unified";
import remarkCodeTitles from "remark-flexible-code-titles";
import remarkPrism from "remark-prism";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Feed } from "feed";
import { remarkMermaid } from "./mermaid";
import remarkToc from "remark-toc";
import rehypeSlug from "rehype-slug";
import rehypeRaw from "rehype-raw";
import { renderTwemojiInHast } from "./twemoji";
import { readPostTimestamps, compareUpdatedDescending, type PostTimestamps } from "./post-timestamps";
import {
  extractPSummaryFromHast,
  type HastNode,
} from "./post-summary";
import { normalizePostTitle, resolvePostDisplayTitle } from "./post-title";
const postsDirectory = path.join(process.cwd(), "posts");
const postImageOrigin = "https://img.nawashiro.dev/attachments/";

type PostFrontMatter = PostTimestamps & {
  title?: string;
  image?: string;
  tags?: string[];
  [key: string]: unknown;
};

export type PostMeta = PostFrontMatter & {
  id: string;
  displayTitle: string;
};

export type BackLink = {
  displayTitle: string;
  id: string;
};

export type PostData = PostFrontMatter & {
  id: string;
  displayTitle: string;
  contentHtml: string;
  pSummary?: string;
  backLinks: BackLink[];
  imageUrl: string | null;
};

function isLocalPostImageUrl(url: string) {
  return !/^(?:[a-z]+:|\/\/|#|\/)/i.test(url);
}

function normalizePostImageUrl(url: string) {
  if (!isLocalPostImageUrl(url)) return url;
  return new URL(url, postImageOrigin).toString();
}

function addPostImagePrefix(content: string) {
  const markdownImagePattern = /!\[([^\]]*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g;
  const htmlImagePattern = /(<img\b[^>]*\bsrc=["'])([^"']+)(["'][^>]*>)/gi;

  return content
    .replace(markdownImagePattern, (_match, alt, url, title = "") => {
      return `![${alt}](${normalizePostImageUrl(url)}${title})`;
    })
    .replace(htmlImagePattern, (_match, prefix, url, suffix) => {
      return `${prefix}${normalizePostImageUrl(url)}${suffix}`;
    });
}

// 共通の関数を抽出
function getPostBasicData(fileName: string) {
  const id = fileName.replace(/\.md$/, "");
  const fullPath = path.join(postsDirectory, fileName);
  const fileContents = fs.readFileSync(fullPath, "utf8");
  const matterResult = matter(
    fileContents.replaceAll(/(\[.+?\]\([a-z0-9\-]+)\.md(\))/g, "$1$2"),
  ) as GrayMatterFile<string> & { data: PostFrontMatter };
  readPostTimestamps(matterResult.data, fileName);
  const title = normalizePostTitle(matterResult.data.title);
  if (title === undefined) {
    delete matterResult.data.title;
  } else {
    matterResult.data.title = title;
  }

  return {
    id,
    fileContents,
    matterResult,
    displayTitle: resolvePostDisplayTitle(id, title),
  };
}

function omitFrontMatterDescription(data: PostFrontMatter) {
  const sanitized = { ...data };
  delete (sanitized as Record<string, unknown>).description;
  return sanitized;
}

export function getSortedPostsData(): PostMeta[] {
  const fileNames = fs.readdirSync(postsDirectory).filter((fileName) => fileName.endsWith('.md'));
  const allPostsData = fileNames.map((fileName) => {
    const { id, matterResult, displayTitle } = getPostBasicData(fileName);
    return {
      ...omitFrontMatterDescription(matterResult.data),
      id,
      displayTitle,
    };
  });

  return allPostsData.sort(compareUpdatedDescending);
}

export function getIndexPagesData(): PostMeta[] {
  const fileNames = fs
    .readdirSync(postsDirectory)
    .filter((fileName) => fileName.endsWith('.md') && /categories-.+\.md$/.test(fileName));

  const indexPosts = fileNames.map((fileName) => {
    const { id, matterResult, displayTitle } = getPostBasicData(fileName);
    return {
      ...omitFrontMatterDescription(matterResult.data),
      id,
      displayTitle,
    };
  });

  return indexPosts.sort(compareUpdatedDescending);
}

export function getAllPostIds() {
  const fileNames = fs.readdirSync(postsDirectory).filter((fileName) => fileName.endsWith('.md'));

  // Returns an array that looks like this:
  // [
  //   {
  //     params: {
  //       id: 'ssg-ssr'
  //     }
  //   },
  //   {
  //     params: {
  //       id: 'pre-rendering'
  //     }
  //   }
  // ]
  return fileNames.map((fileName) => {
    return {
      params: {
        id: fileName.replace(/\.md$/, ""),
      },
    };
  });
}

export function getVersion() {
  const nowUTC = new Date().toISOString().slice(0, 10); // 0 UTC オフセット。日本時間ではない。
  return nowUTC;
}

type AlertType = "NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION";
type AlertColor = "info" | "success" | "warning" | "error";

type MarkdownNodeData = {
  hName?: string;
  hProperties?: Record<string, unknown>;
};

type MarkdownNode = {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: MarkdownNodeData;
};

type AlertDefinition = {
  title: string;
  color: AlertColor;
};

type AlertMatch = {
  definition: AlertDefinition;
  body: MarkdownNode[];
};

const alertDefinitions: Record<AlertType, AlertDefinition> = {
  NOTE: { title: "Note", color: "info" },
  TIP: { title: "Tip", color: "success" },
  IMPORTANT: { title: "Important", color: "info" },
  WARNING: { title: "Warning", color: "warning" },
  CAUTION: { title: "Caution", color: "error" },
};

function extractAlert(node: MarkdownNode | undefined): AlertMatch | null {
  if (node?.type !== "paragraph" || !node.children) return null;

  const first = node.children[0];
  if (first?.type !== "text" || !first.value) return null;

  for (const [alertType, definition] of Object.entries(
    alertDefinitions,
  ) as [AlertType, AlertDefinition][]) {
    const marker = `[!${alertType}]`;
    const exactMarker = first.value === marker;
    const markerWithLineBreak = `${marker}\n`;
    const hasSoftLineBreak = first.value.startsWith(markerWithLineBreak);
    const hasHardLineBreak = node.children[1]?.type === "break";

    if (!exactMarker && !hasSoftLineBreak) continue;
    if (exactMarker && node.children[1] && !hasHardLineBreak) continue;

    const bodyChildren = hasSoftLineBreak
      ? [
          ...(first.value.slice(markerWithLineBreak.length)
            ? [
                {
                  ...first,
                  value: first.value.slice(markerWithLineBreak.length),
                },
              ]
            : []),
          ...node.children.slice(1),
        ]
      : node.children.slice(1);

    while (bodyChildren[0]?.type === "break") bodyChildren.shift();

    return {
      definition,
      body: bodyChildren.length
        ? [{ ...node, children: bodyChildren }]
        : [],
    };
  }

  return null;
}

function makeAlertTitle(title: string): MarkdownNode {
  return {
    type: "paragraph",
    children: [{ type: "text", value: title }],
    data: {
      hProperties: {
        className: ["alert-title"],
      },
    },
  };
}

function makeAlertContent(title: string, body: MarkdownNode[]): MarkdownNode {
  return {
    type: "githubAlertContent",
    children: [
      makeAlertTitle(title),
      {
        type: "githubAlertBody",
        children: body,
        data: {
          hName: "div",
          hProperties: {
            className: ["alert-body"],
          },
        },
      },
    ],
    data: {
      hName: "div",
      hProperties: {
        className: ["alert-content"],
      },
    },
  };
}

function transformAlertChildren(nodes: MarkdownNode[], insideAlert: boolean) {
  for (const node of nodes) {
    if (node.type === "blockquote") {
      const alert = extractAlert(node.children?.[0]);
      const definition = alert?.definition;

      if (definition && !insideAlert) {
        node.data = {
          ...node.data,
          hName: "div",
          hProperties: {
            ...node.data?.hProperties,
            className: [
              "alert",
              `alert-${definition.color}`,
              "alert-soft",
            ],
          },
        };
        node.children = [
          makeAlertContent(definition.title, [
            ...(alert?.body ?? []),
            ...(node.children?.slice(1) ?? []),
          ]),
        ];
        continue;
      }
    }

    if (node.children) {
      transformAlertChildren(
        node.children,
        insideAlert || node.type === "blockquote",
      );
    }
  }
}

const remarkGithubAlerts = () => (tree: Root) => {
  transformAlertChildren(tree.children as unknown as MarkdownNode[], false);
};

export type RenderedMarkdown = {
  contentHtml: string;
  pSummary?: string;
};

export async function renderMarkdownDocument(
  content: string,
  location = "Markdown",
  target: "page" | "feed" = "page",
): Promise<RenderedMarkdown> {
  const normalizedContent = addPostImagePrefix(content);
  let pSummary: string | undefined;
  const processor = unified()
    .use(remarkToc, {
      maxDepth: 3,
      heading: "TOC",
    })
    .use(remarkParse)
    .use(remarkMath)
    .use(remarkCodeTitles)
    .use(remarkMermaid, location)
    .use(remarkPrism)
    .use(remarkGfm)
    .use(remarkGithubAlerts)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(() => (tree: unknown) => {
      pSummary = extractPSummaryFromHast(tree as HastNode);
    })
    .use(rehypeSlug)
    .use(rehypeKatex, { output: "mathml" })
    .use(() => (tree: unknown) => {
      if (target === "page") renderTwemojiInHast(tree as Parameters<typeof renderTwemojiInHast>[0]);
    })
    .use(rehypeStringify);

  const processed = await processor.process(normalizedContent);
  return {
    contentHtml: processed.toString(),
    pSummary,
  };
}

export async function renderMarkdown(content: string): Promise<string> {
  const { contentHtml } = await renderMarkdownDocument(content);
  return contentHtml;
}

export function resolveOgImageUrl(
  imageUrl: string | null,
  siteUrl: string,
): string | null {
  if (!imageUrl) return null;
  if (!siteUrl) return imageUrl;

  try {
    const resolved = new URL(imageUrl, siteUrl);
    return resolved.toString();
  } catch {
    return imageUrl;
  }
}

export async function getPostData(id: string, target: "page" | "feed" = "page"): Promise<PostData> {
  const { matterResult, displayTitle } = getPostBasicData(`${id}.md`);

  const { contentHtml, pSummary } = await renderMarkdownDocument(
    matterResult.content,
    id,
    target,
  );

  // 画像URLを取得
  const imageMatch = matterResult.content.match(/!\[.*?\]\((.*?)\)/);
  const rawImageUrl = imageMatch ? imageMatch[1] : null;
  const imageUrl = resolveOgImageUrl(
    rawImageUrl ? normalizePostImageUrl(rawImageUrl) : null,
    process.env.NEXT_PUBLIC_SITE_URL || "",
  );

  // バックリンクの取得
  const backLinks = fs
    .readdirSync(postsDirectory)
    .filter((fileName) => fileName.endsWith('.md'))
    .map((fileName) => getPostBasicData(fileName))
    .filter(({ fileContents }) =>
      fileContents.match(new RegExp(`\\[.+?\\]\\(${id}\\.md\\)`)),
    )
    .map(({ id, displayTitle }) => ({
      displayTitle,
      id,
    }));

  return {
    id,
    contentHtml,
    ...omitFrontMatterDescription(matterResult.data),
    displayTitle,
    ...(pSummary ? { pSummary } : {}),
    backLinks,
    imageUrl,
  };
}


// 記事の概要を生成する関数を追加
function generateExcerpt(content: string, maxLength = 200) {
  // HTMLタグを除去
  const plainText = content.replace(/<[^>]+>/g, "");
  // 改行を空白に置換
  const singleLine = plainText.replace(/\n/g, " ").trim();
  // 指定された長さで切り取り、必要に応じて「...」を追加
  return singleLine.length <= maxLength
    ? singleLine
    : singleLine.slice(0, maxLength) + "...";
}

export async function generateRssFeed() {
  const posts = getSortedPostsData().slice(0, 50);
  const siteURL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const date = new Date();
  const updated = posts.length
    ? new Date(Math.max(...posts.map(post => new Date(post.updated).getTime())))
    : new Date(0);

  const author = {
    name: "Nawashiro",
    link: siteURL,
  };

  const feed = new Feed({
    title: "Nawashiro",
    description: "Nawashiroの個人サイト",
    id: siteURL,
    link: siteURL,
    language: "ja",
    favicon: `${siteURL}/favicon.ico`,
    copyright: `All rights reserved ${date.getFullYear()}, ${author.name}`,
    updated,
    generator: "Feed for Node.js",
    feedLinks: {
      rss2: `${siteURL}/rss/feed.xml`,
      json: `${siteURL}/rss/feed.json`,
      atom: `${siteURL}/rss/atom.xml`,
    },
    author,
  });

  for (const post of posts) {
    const postData = await getPostData(post.id, "feed");
    const url = `${siteURL}/posts/${post.id}`;

    feed.addItem({
      title: post.displayTitle,
      id: url,
      link: url,
      description: postData.pSummary || generateExcerpt(postData.contentHtml),
      content: postData.contentHtml,
      author: [author],
      published: new Date(post.published),
      date: new Date(post.updated),
    });
  }

  // RSSフィードの出力ディレクトリを作成
  const rssDir = path.join(process.cwd(), "public", "rss");
  fs.mkdirSync(rssDir, { recursive: true });

  // 各フォーマットで出力
  fs.writeFileSync(path.join(rssDir, "feed.xml"), feed.rss2());
  fs.writeFileSync(path.join(rssDir, "atom.xml"), feed.atom1());
  fs.writeFileSync(path.join(rssDir, "feed.json"), feed.json1());
}

export async function runServerBuildTasks(
  generateRssFeedFn: () => Promise<void> = generateRssFeed,
) {
  await generateRssFeedFn();
}

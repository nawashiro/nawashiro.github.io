import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import matter from "gray-matter";
import { xml2js } from "xml-js";
import { buildStandardDocumentRecord } from "../lib/sync-standard-site";

const root = path.resolve(__dirname, "..");
const siteUrl = "https://titleless-fixture.example";
const posts = {
  "20251212-example.md": `---\ntitle: ""\npublished: '2025-01-01'\nupdated: '2025-01-02'\n---\n本文\n\n[タイトル付きへのリンク](20260101-titled.md)\n`,
  "20260101-titled.md": `---\ntitle: "タイトル付き"\npublished: '2025-01-01'\nupdated: '2025-01-03'\n---\n[タイトルなしへのリンク](20251212-example.md)\n`,
  "categories-test.md": `---\ntitle: ""\npublished: '2025-01-01'\nupdated: '2025-01-01'\n---\nカテゴリ\n`,
};

type XmlEntry = Record<string, { _text?: string; _cdata?: string }>;

function build(cwd: string): Promise<{ code: number | null; signal: string | null; output: string }> {
  return new Promise((resolve, reject) => {
    // Deliberately bypass npm's build/postbuild hooks and standard.site sync.
    execFile(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "build"], {
      cwd,
      env: {
        ...process.env,
        NEXT_PUBLIC_SITE_URL: siteUrl,
        NEXT_TELEMETRY_DISABLED: "1",
      },
      timeout: 240_000,
      maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error && (typeof error.code !== "number" || error.killed || error.signal)) {
        reject(error);
        return;
      }
      resolve({ code: error ? Number(error.code) : 0, signal: error?.signal ?? null, output: stdout + stderr });
    });
  });
}

function anchorFor(html: string, href: string) {
  const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return html.match(new RegExp(`<a\\b[^>]*href="${escaped}"[^>]*>[\\s\\S]*?<\\/a>`))?.[0] ?? "";
}

function metaContent(html: string, attribute: string, key: string) {
  const pattern = new RegExp(`<meta(?=[^>]*${attribute}="${key}")(?=[^>]*content="([^"]*)")[^>]*>`);
  return html.match(pattern)?.[1];
}

const xmlText = (value: { _text?: string; _cdata?: string } | undefined) => value?._cdata ?? value?._text;

let fixtureDirectory: string;
let indexHtml: string;
let titlelessPostHtml: string;
let titledPostHtml: string;
let rssXml: string;
let atomXml: string;
let jsonFeed: string;

test.beforeAll(async () => {
  test.setTimeout(420_000);
  fixtureDirectory = await mkdtemp(path.join(tmpdir(), "titleless-posts-build-"));
  for (const directory of ["pages", "components", "lib", "styles", "public", "types"]) {
    await cp(path.join(root, directory), path.join(fixtureDirectory, directory), { recursive: true });
  }
  for (const file of ["tsconfig.json", "next-env.d.ts", "postcss.config.js", "tailwind.config.js", "global.d.ts"]) {
    await cp(path.join(root, file), path.join(fixtureDirectory, file));
  }
  await symlink(path.join(root, "node_modules"), path.join(fixtureDirectory, "node_modules"), "dir");
  await writeFile(path.join(fixtureDirectory, "package.json"), JSON.stringify({ private: true }));
  await mkdir(path.join(fixtureDirectory, "posts"));
  for (const [name, content] of Object.entries(posts)) {
    await writeFile(path.join(fixtureDirectory, "posts", name), content);
  }
  await writeFile(path.join(fixtureDirectory, "next.config.js"), `require("ts-node").register({
    transpileOnly: true,
    compilerOptions: { module: "CommonJS", moduleResolution: "Node" },
  });
  module.exports = {
    output: "export",
    eslint: { ignoreDuringBuilds: true },
    images: { unoptimized: true },
    webpack(config, { isServer }) {
      if (isServer) {
        const { runServerBuildTasks } = require("./lib/posts");
        class RssFeedPlugin {
          apply(compiler) {
            compiler.hooks.beforeRun.tapPromise("RssFeedPlugin", async () => {
              await runServerBuildTasks();
            });
          }
        }
        config.plugins = config.plugins || [];
        config.plugins.push(new RssFeedPlugin());
      }
      return config;
    },
  };\n`);

  const result = await build(fixtureDirectory);
  if (result.code !== 0) {
    throw new Error(`Next build failed (${result.code}):\n${result.output.slice(-8_000)}`);
  }

  indexHtml = await readFile(path.join(fixtureDirectory, "out/index.html"), "utf8");
  titlelessPostHtml = await readFile(path.join(fixtureDirectory, "out/posts/20251212-example.html"), "utf8");
  titledPostHtml = await readFile(path.join(fixtureDirectory, "out/posts/20260101-titled.html"), "utf8");
  rssXml = await readFile(path.join(fixtureDirectory, "out/rss/feed.xml"), "utf8");
  atomXml = await readFile(path.join(fixtureDirectory, "out/rss/atom.xml"), "utf8");
  jsonFeed = await readFile(path.join(fixtureDirectory, "out/rss/feed.json"), "utf8");
});

test.afterAll(async () => {
  if (fixtureDirectory) await rm(fixtureDirectory, { recursive: true, force: true });
});

test("index shows the fallback label without a p-name for titleless posts", () => {
  const titlelessAnchor = anchorFor(indexHtml, "/posts/20251212-example");
  expect(titlelessAnchor).toContain("つぶやき-7c22");
  expect(titlelessAnchor).not.toMatch(/\bp-name\b|\bentry-title\b/);
  expect(titlelessAnchor).toContain('href="/posts/20251212-example"');

  const titledAnchor = anchorFor(indexHtml, "/posts/20260101-titled");
  expect(titledAnchor).toContain("タイトル付き");
  expect(titledAnchor).toContain("p-name");
  expect(titledAnchor).toContain("entry-title");

  const categoriesSection = indexHtml.match(/<h2[^>]*>Categories<\/h2>[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(anchorFor(categoriesSection, "/posts/categories-test")).toContain("つぶやき-103a");
});

test("titleless post page omits p-name and keeps e-content", () => {
  expect(titlelessPostHtml).not.toMatch(/<h1[^>]*class="[^"]*\bp-name\b/);
  expect(titlelessPostHtml).toMatch(/<article[^>]*class="[^"]*\bh-entry\b/);
  expect(titlelessPostHtml).toMatch(/<div[^>]*class="[^"]*\be-content\b/);
  expect(titlelessPostHtml).toContain("本文");
});

test("titled post page keeps h1.p-name", () => {
  expect(titledPostHtml).toMatch(/<h1[^>]*class="[^"]*\bp-name\b[^"]*"[^>]*>[\s\S]*?タイトル付き[\s\S]*?<\/h1>/);
});

test("titleless post metadata uses displayTitle", () => {
  expect(titlelessPostHtml).toMatch(/<title\b[^>]*>[^<]*つぶやき-7c22[^<]*<\/title>/);
  expect(metaContent(titlelessPostHtml, "property", "og:title")).toContain("つぶやき-7c22");
  expect(metaContent(titlelessPostHtml, "name", "twitter:title")).toContain("つぶやき-7c22");
  expect(metaContent(titlelessPostHtml, "name", "description")).not.toContain("undefined");
  const jsonLd = JSON.parse(
    titlelessPostHtml.match(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "{}",
  );
  expect(jsonLd.headline).toBe("つぶやき-7c22");
});

test("backlinks use the displayTitle of the linked post", () => {
  const titlelessBacklinks = titlelessPostHtml.slice(titlelessPostHtml.indexOf("バックリンク"));
  const titledBacklinks = titledPostHtml.slice(titledPostHtml.indexOf("バックリンク"));
  expect(anchorFor(titlelessBacklinks, "/posts/20260101-titled")).toContain("タイトル付き");
  expect(anchorFor(titledBacklinks, "/posts/20251212-example")).toContain("つぶやき-7c22");
});

test("feeds use displayTitle for titleless post titles", () => {
  const titlelessUrl = `${siteUrl}/posts/20251212-example`;
  const titledUrl = `${siteUrl}/posts/20260101-titled`;

  const rss = xml2js(rssXml, { compact: true }) as {
    rss: { channel: { item: XmlEntry[] } };
  };
  const rssItem = rss.rss.channel.item.find((item) => xmlText(item.guid) === titlelessUrl);
  expect(rssItem).toBeDefined();
  expect(xmlText(rssItem!.title)).toBe("つぶやき-7c22");
  expect(xmlText(rssItem!.link)).toBe(titlelessUrl);
  expect(xmlText(rssItem!.pubDate)).toBe("Wed, 01 Jan 2025 00:00:00 GMT");
  expect(xmlText(rssItem!.description)).not.toContain("undefined");

  const atom = xml2js(atomXml, { compact: true }) as {
    feed: { entry: XmlEntry[] };
  };
  const atomEntry = atom.feed.entry.find((entry) => xmlText(entry.id) === titlelessUrl);
  expect(atomEntry).toBeDefined();
  expect(xmlText(atomEntry!.title)).toBe("つぶやき-7c22");
  expect(xmlText(atomEntry!.published)).toBe("2025-01-01T00:00:00.000Z");
  expect(xmlText(atomEntry!.updated)).toBe("2025-01-02T00:00:00.000Z");

  const json = JSON.parse(jsonFeed) as {
    items: Array<{ id: string; url: string; title: string; summary?: string; date_published: string; date_modified: string }>;
  };
  const jsonItem = json.items.find((item) => item.id === titlelessUrl);
  expect(jsonItem).toBeDefined();
  expect(jsonItem!.title).toBe("つぶやき-7c22");
  expect(jsonItem!.url).toBe(titlelessUrl);
  expect(jsonItem!.date_published).toBe("2025-01-01T00:00:00.000Z");
  expect(jsonItem!.date_modified).toBe("2025-01-02T00:00:00.000Z");
  expect(jsonItem!.summary).not.toContain("undefined");
  expect(json.items.find((item) => item.id === titledUrl)?.title).toBe("タイトル付き");
});

test("standard.site record generated from the titleless fixture uses displayTitle", async () => {
  const parsed = matter(await readFile(path.join(fixtureDirectory, "posts/20251212-example.md"), "utf8"));
  const record = buildStandardDocumentRecord(
    "site.standard.document",
    "at://did:plc:example/site.standard.publication/pub",
    "20251212-example",
    parsed.data as { title?: string; published: string; updated: string },
  );

  expect(record.title).toBe("つぶやき-7c22");
  expect(record.path).toBe("/posts/20251212-example");
  expect(record.publishedAt).toBe("2025-01-01T00:00:00.000Z");
  expect(record.updatedAt).toBe("2025-01-02T00:00:00.000Z");
});

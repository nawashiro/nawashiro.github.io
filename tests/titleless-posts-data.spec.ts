import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const fixtureFiles = {
  "20250101-titleless.md": `---\ntitle: ""\npublished: '2025-01-01'\nupdated: '2025-01-02'\n---\n[タイトル付きへ](20250102-titled.md)\n`,
  "20250102-titled.md": `---\ntitle: "タイトル付き"\npublished: '2025-01-01'\nupdated: '2025-01-03'\n---\n[タイトルなしへ](20250101-titleless.md)\n`,
  "20250103-missing-title.md": `---\npublished: '2025-01-01'\nupdated: '2025-01-01'\n---\n本文\n`,
  "categories-test.md": `---\ntitle: ""\npublished: '2025-01-01'\nupdated: '2025-01-01'\n---\nカテゴリ\n`,
};

test("titleless posts expose displayTitle and displayTitle backlinks", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "titleless-posts-data-"));
  try {
    fs.mkdirSync(path.join(directory, "posts"));
    fs.mkdirSync(path.join(directory, "pages"));
    fs.copyFileSync("pages/_document.tsx", path.join(directory, "pages/_document.tsx"));
    for (const [name, content] of Object.entries(fixtureFiles)) {
      fs.writeFileSync(path.join(directory, "posts", name), content);
    }

    const result = JSON.parse(execFileSync("npx", ["--no-install", "tsx", "-e", `
      process.chdir(${JSON.stringify(directory)});
      const fs = require("fs");
      const { getSortedPostsData, getIndexPagesData, getPostData } = require(${JSON.stringify(path.resolve("lib/posts.ts"))});
      (async () => {
        const before = getSortedPostsData();
        const categories = getIndexPagesData();
        const titleless = await getPostData("20250101-titleless");
        const titled = await getPostData("20250102-titled");
        fs.appendFileSync("posts/20250101-titleless.md", "\\n本文だけ変更\\n");
        const after = getSortedPostsData();
        const pickPost = (post) => ({ id: post.id, title: post.title, displayTitle: post.displayTitle });
        const pickData = (post) => ({ id: post.id, title: post.title, displayTitle: post.displayTitle, backLinks: post.backLinks });
        console.log(JSON.stringify({
          before: before.map(pickPost),
          after: after.map(pickPost),
          categories: categories.map(pickPost),
          titleless: pickData(titleless),
          titled: pickData(titled),
        }));
      })().catch((error) => {
        console.error(error);
        process.exit(1);
      });
    `], { encoding: "utf8", timeout: 45_000 }));

    expect(result.before.find((post: { id: string }) => post.id === "20250101-titleless")).toEqual({
      id: "20250101-titleless",
      displayTitle: "つぶやき-6afd",
    });
    expect(result.before.find((post: { id: string }) => post.id === "20250103-missing-title")).toEqual({
      id: "20250103-missing-title",
      displayTitle: "つぶやき-6fc7",
    });
    expect(result.before.find((post: { id: string }) => post.id === "20250102-titled")).toEqual({
      id: "20250102-titled",
      title: "タイトル付き",
      displayTitle: "タイトル付き",
    });
    expect(result.categories).toEqual([
      { id: "categories-test", displayTitle: "つぶやき-103a" },
    ]);
    expect(result.after).toEqual(result.before);
    expect(result.titleless.displayTitle).toBe("つぶやき-6afd");
    expect(result.titleless.title).toBeUndefined();
    expect(result.titleless.backLinks).toEqual([
      { id: "20250102-titled", displayTitle: "タイトル付き" },
    ]);
    expect(result.titled.backLinks).toEqual([
      { id: "20250101-titleless", displayTitle: "つぶやき-6afd" },
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

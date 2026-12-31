import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serializeOutboundWebMentionState } from "../lib/outbound-webmentions";
import { seedOutboundWebMentionsFromGitRef } from "../lib/outbound-webmentions-seed";

const git = (cwd: string, args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

const writePost = (directory: string, fileName: string, body: string) => {
  fs.mkdirSync(path.join(directory, "posts"), { recursive: true });
  fs.writeFileSync(path.join(directory, "posts", fileName), body, "utf8");
};

test("seed uses only the requested git ref and marks every external pair legacy", async () => {
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "outbound-seed-test-"),
  );

  try {
    git(temporaryDirectory, ["init", "-b", "main"]);
    git(temporaryDirectory, ["config", "user.name", "Test"]);
    git(temporaryDirectory, ["config", "user.email", "test@example.com"]);

    writePost(
      temporaryDirectory,
      "20260101-main.md",
      [
        "---",
        'title: "Main"',
        "published: '2026-01-01'",
        "updated: '2026-01-01'",
        "---",
        "[External](https://external.example/a)",
        "[Internal](https://seed.example/posts/other)",
        "[Bridgy](https://brid.gy/publish/bluesky)",
        "[Duplicate](https://external.example/a#again)",
      ].join("\n"),
    );
    git(temporaryDirectory, ["add", "."]);
    git(temporaryDirectory, ["commit", "-m", "main"]);

    git(temporaryDirectory, ["checkout", "-b", "dev"]);
    writePost(
      temporaryDirectory,
      "20260102-draft.md",
      [
        "---",
        'title: "Draft"',
        "published: '2026-01-02'",
        "updated: '2026-01-02'",
        "---",
        "[Draft link](https://draft.example/)",
      ].join("\n"),
    );
    git(temporaryDirectory, ["add", "."]);
    git(temporaryDirectory, ["commit", "-m", "draft"]);

    const state = await seedOutboundWebMentionsFromGitRef("main", {
      repoDir: temporaryDirectory,
      siteUrl: "https://seed.example",
    });

    expect(state).toEqual({
      version: 1,
      entries: [
        {
          source: "https://seed.example/posts/20260101-main",
          target: "https://brid.gy/publish/bluesky",
          status: "legacy",
        },
        {
          source: "https://seed.example/posts/20260101-main",
          target: "https://external.example/a",
          status: "legacy",
        },
      ],
    });

    const again = await seedOutboundWebMentionsFromGitRef("main", {
      repoDir: temporaryDirectory,
      siteUrl: "https://seed.example",
    });
    expect(serializeOutboundWebMentionState(again)).toBe(
      serializeOutboundWebMentionState(state),
    );
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("seed does not read the working tree when the ref lacks a post", async () => {
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "outbound-seed-test-"),
  );

  try {
    git(temporaryDirectory, ["init", "-b", "main"]);
    git(temporaryDirectory, ["config", "user.name", "Test"]);
    git(temporaryDirectory, ["config", "user.email", "test@example.com"]);

    writePost(
      temporaryDirectory,
      "20260101-main.md",
      "---\ntitle: 'Main'\npublished: '2026-01-01'\nupdated: '2026-01-01'\n---\n[Link](https://main.example/)\n",
    );
    git(temporaryDirectory, ["add", "."]);
    git(temporaryDirectory, ["commit", "-m", "main"]);

    writePost(
      temporaryDirectory,
      "20260102-uncommitted.md",
      "---\ntitle: 'Uncommitted'\npublished: '2026-01-02'\nupdated: '2026-01-02'\n---\n[Link](https://uncommitted.example/)\n",
    );

    const state = await seedOutboundWebMentionsFromGitRef("main", {
      repoDir: temporaryDirectory,
      siteUrl: "https://seed.example",
    });

    expect(state.entries).toEqual([
      {
        source: "https://seed.example/posts/20260101-main",
        target: "https://main.example/",
        status: "legacy",
      },
    ]);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

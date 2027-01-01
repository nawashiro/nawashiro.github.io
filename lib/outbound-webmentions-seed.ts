import { execFileSync } from "node:child_process";
import { extractPostLinks } from "./post-links";
import {
  outboundPairKey,
  sortOutboundWebMentionEntries,
  type OutboundWebMentionEntry,
  type OutboundWebMentionState,
} from "./outbound-webmentions";
import { getPostCanonicalUrl, resolveSiteUrl } from "./site-url";

export type SeedOutboundWebMentionsOptions = {
  repoDir?: string;
  siteUrl?: string;
};

const getPostFiles = (ref: string, repoDir: string): string[] => {
  const output = execFileSync(
    "git",
    [
      "-C",
      repoDir,
      "ls-tree",
      "-r",
      "-z",
      "--name-only",
      ref,
      "--",
      "posts",
    ],
    { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );

  return output
    .split("\0")
    .filter((filePath) => /^posts\/[^/]+\.md$/.test(filePath))
    .sort();
};

const readPostAtRef = (
  ref: string,
  filePath: string,
  repoDir: string,
): string =>
  execFileSync("git", ["-C", repoDir, "show", `${ref}:${filePath}`], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });

export async function seedOutboundWebMentionsFromGitRef(
  ref: string,
  options: SeedOutboundWebMentionsOptions = {},
): Promise<OutboundWebMentionState> {
  if (!ref.trim() || ref.startsWith("-")) {
    throw new Error("A git ref is required to seed outbound Webmentions");
  }

  const repoDir = options.repoDir ?? process.cwd();
  const siteUrl = resolveSiteUrl(options.siteUrl);
  const entries = new Map<string, OutboundWebMentionEntry>();

  for (const filePath of getPostFiles(ref, repoDir)) {
    const id = filePath.replace(/^posts\//, "").replace(/\.md$/, "");
    const source = getPostCanonicalUrl(id, siteUrl);
    const targets = await extractPostLinks(
      readPostAtRef(ref, filePath, repoDir),
      source,
    );

    for (const target of targets) {
      const key = outboundPairKey(source, target);
      if (!key || entries.has(key)) continue;
      entries.set(key, { source, target, status: "legacy" });
    }
  }

  return {
    version: 1,
    entries: sortOutboundWebMentionEntries([...entries.values()]),
  };
}

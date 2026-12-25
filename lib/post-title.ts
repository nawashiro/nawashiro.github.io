import { createHash } from "crypto";

export function normalizePostTitle(title: unknown): string | undefined {
  return typeof title === "string" && title.trim() ? title : undefined;
}

export function resolvePostDisplayTitle(id: string, title: unknown): string {
  return (
    normalizePostTitle(title) ??
    `つぶやき-${createHash("sha256").update(id).digest("hex").slice(0, 4)}`
  );
}

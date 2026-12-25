import { test, expect } from "@playwright/test";
import { normalizePostTitle, resolvePostDisplayTitle } from "../lib/post-title";

test("normalizes missing, null and blank titles", () => {
  expect(normalizePostTitle(undefined)).toBeUndefined();
  expect(normalizePostTitle(null)).toBeUndefined();
  expect(normalizePostTitle("")).toBeUndefined();
  expect(normalizePostTitle("   \n\t")).toBeUndefined();
  expect(normalizePostTitle("タイトル")).toBe("タイトル");
  expect(normalizePostTitle("  タイトル  ")).toBe("  タイトル  ");
});

test("derives a stable display title from the post id", () => {
  expect(resolvePostDisplayTitle("20251212-example", undefined)).toBe("つぶやき-7c22");
  expect(resolvePostDisplayTitle("20251212-example", "")).toBe("つぶやき-7c22");
  expect(resolvePostDisplayTitle("20251212-example", "   ")).toBe("つぶやき-7c22");
  expect(resolvePostDisplayTitle("20251212-example", "タイトル")).toBe("タイトル");
});

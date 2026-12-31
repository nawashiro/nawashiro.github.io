export const DEFAULT_SITE_URL = "https://nawashiro.dev";

export const resolveSiteUrl = (
  value: string | undefined = process.env.NEXT_PUBLIC_SITE_URL,
): string => {
  const candidate = value?.trim() || DEFAULT_SITE_URL;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid site URL: ${candidate}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid site URL: ${candidate}`);
  }
  return parsed.toString().replace(/\/+$/, "");
};

export const getPostCanonicalUrl = (
  postId: string,
  siteUrl?: string,
): string => `${resolveSiteUrl(siteUrl)}/posts/${postId}`;

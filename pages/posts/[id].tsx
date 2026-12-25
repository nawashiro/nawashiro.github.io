import Layout from "../../components/layout";
import {
  getAllPostIds,
  getPostData,
  type PostData,
} from "../../lib/posts";
import { resolvePostDescription } from "../../lib/post-description";
import Head from "next/head";
import Date from "../../components/date";
import utilStyles from "../../styles/utils.module.css";
import cx from "classnames";
import Link from "next/link";
import WebMention from "../../components/WebMention";
import type { GetStaticPaths, GetStaticProps } from "next";
import SectionLayout from "../../components/sectionLayout";
import TwemojiText from "../../components/TwemojiText";
import rawMapping from "../../lib/data/standard-site.json";
import type { WebMentionEntry } from "../../lib/webmentions";
import { Span } from "next/dist/trace";

type PostParams = {
  id: string;
};

type PostProps = {
  id: string;
  postData: PostData;
  webmentions: WebMentionEntry[];
};

const productionSiteUrl = "https://nawashiro.dev";

const getWebmentionPageUrl = (id: string) => {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const webmentionBaseUrl =
    process.env.NODE_ENV === "development"
      ? productionSiteUrl
      : siteUrl || productionSiteUrl;

  return `${webmentionBaseUrl.replace(/\/+$/, "")}/posts/${id}`;
};

export const getStaticProps: GetStaticProps<PostProps, PostParams> = async ({
  params,
}) => {
  if (!params) {
    return {
      notFound: true,
    };
  }

  const id = params.id;
  const postData = await getPostData(id);
  const rawWebMentionArchive = (
    await import("../../lib/data/webmentions.json")
  ).default;
  const { filterWebMentionsForTargets, parseWebMentionArchive } =
    await import("../../lib/webmentions");
  const webmentionArchive = parseWebMentionArchive(rawWebMentionArchive);
  const webmentionPageUrl = getWebmentionPageUrl(id);
  const webmentions = filterWebMentionsForTargets(
    webmentionArchive.mentions,
    [webmentionPageUrl],
  );

  return {
    props: {
      id,
      postData,
      webmentions,
    },
  };
};

export const getStaticPaths: GetStaticPaths<PostParams> = async () => {
  const paths = getAllPostIds();
  return {
    paths,
    fallback: false,
  };
};

export default function Post({ id, postData, webmentions }: PostProps) {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const canonicalUrl = `${siteUrl}/posts/${id}`;
  const webmentionPageUrl = getWebmentionPageUrl(id);
  const publishedDate = postData.published;
  const updatedDate = postData.updated;

  const description = resolvePostDescription(postData);

  // standard-site対応
  const mapping = rawMapping as {
    did: string;
    publicationRkey: string | null;
    documents: Record<string, string>;
  }
  const publicationUri = mapping.publicationRkey
    ? `at://${mapping.did}/site.standard.publication/${mapping.publicationRkey}`
    : undefined;
  const documentRkey = mapping.documents[`/posts/${id}`];
  const documentUri = documentRkey
    ? `at://${mapping.did}/site.standard.document/${documentRkey}`
    : undefined;

  return (
    <Layout
      title={postData.displayTitle}
      blog={id}
      postDescription={description}
      imageUrl={postData.imageUrl}
    >
      <Head>
        <title>{postData.displayTitle}</title>
        <meta property="article:published_time" content={publishedDate} />
        <meta property="article:modified_time" content={updatedDate} />
        <meta property="article:author" content="Nawashiro" />
        {postData.tags &&
          postData.tags.map((tag) => (
            <meta property="article:tag" content={tag} key={tag} />
          ))
        }
        {
          publicationUri &&
          <link rel="site.standard.publication" href={publicationUri} />
        }
        {
          documentUri &&
          <link rel="site.standard.document" href={documentUri} />
        }
        <link
          rel="webmention"
          href="https://webmention.io/nawashiro.dev/webmention"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BlogPosting",
              headline: postData.displayTitle,
              description: description,
              datePublished: publishedDate,
              dateModified: updatedDate,
              author: {
                "@type": "Person",
                name: "Nawashiro",
                url: siteUrl,
              },
              publisher: {
                "@type": "Person",
                name: "Nawashiro",
                url: siteUrl,
              },
              mainEntityOfPage: {
                "@type": "WebPage",
                "@id": canonicalUrl,
              },
              url: canonicalUrl,
            }),
          }}
        ></script>
      </Head>

      <SectionLayout>
        <article className="h-entry">
          {postData.title && (
            <h1 className="p-name"><TwemojiText text={postData.title} /></h1>
          )}
          <dl className={cx(utilStyles.lightBlogText, utilStyles.lightText, "grid", "grid-cols-[5rem_1fr]", "gap-x-2")}>
            <dt>Published</dt><dd><Date dateString={publishedDate} kind="published" /></dd>
            <dt>Updated</dt><dd><Date dateString={updatedDate} kind="updated" /></dd>
          </dl>
          <div className="p-author h-card hidden">
            <span
              className="p-name"
            >
              Nawashiro
            </span>
            <a rel="author" className="u-url u-uid" href={siteUrl} ></a>
            <img className="u-photo" src="https://img.nawashiro.dev/attachments/VRChat_256x256.webp" />
          </div>
          <div
            className={cx(
              "blog",
              "e-content",
              "prose",
              "prose-stone",
              "max-w-none",
            )}
            dangerouslySetInnerHTML={{ __html: postData.contentHtml }}
          />
        </article>
      </SectionLayout>

      <SectionLayout className="mt-16 bg-accent text-accent-content">

        {postData.backLinks.length > 0 && (
          <>
            <h2>バックリンク</h2>
            <ul>
              {postData.backLinks.map(({ id, displayTitle }) => (
                <li key={id} className="list-disc ml-8">
                  <Link href={id} className="underline text-accent-content">
                    <TwemojiText text={displayTitle} />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}

        <WebMention
          pageUrl={webmentionPageUrl}
          mentions={webmentions}
        />

        <h2><TwemojiText text="☕コーヒーをおごる" /></h2>
        <p>Nawashiroは現在、労働災害で負った障害により、通常の仕事に就くことができません。貯金を切り崩して生活しています。継続的な支援があれば、活動を続けることができるかもしれません。支援をお願いします。</p>
        <iframe
          id="kofiframe"
          src="https://ko-fi.com/nawashiro/?hidefeed=true&widget=true&embed=true&preview=true"
          height="712"
          title="nawashiroにコーヒーをおごる"
          className="rounded-sm mx-auto mt-10"
        ></iframe>

      </SectionLayout>
    </Layout>
  );
}

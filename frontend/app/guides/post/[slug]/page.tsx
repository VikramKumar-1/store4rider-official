import { getRobotsMetadata, getSiteUrl } from "@/core/utils/seo-schema";
import { normalizeExternalImageUrl } from "@/core/utils/mediaUrlHelper";
import { decodeHtmlEntities } from "@store4riders/shared-utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { redirectIfMatchedOrNotFound } from "@/core/utils/urlRedirects";
import {
  GuideDetailModule,
  fetchGuideOrBlogPost,
  fetchStaticBlogPostSlugs,
  fetchRelatedBlogPosts,
  buildAuthorSchema,
  buildBlogPostingSchema,
  buildBreadcrumbSchema,
} from "@/modules/guides";

export const revalidate = 3600;
export const dynamicParams = true;

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const postSlugs = await fetchStaticBlogPostSlugs();
  return postSlugs.map((slug) => ({
    slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = await fetchGuideOrBlogPost(slug);

  if (!post) {
    return {
      title: "Guide Not Found | Store4Riders",
      description: "The requested motorcycle guide could not be found.",
    };
  }

  const decodedTitle = decodeHtmlEntities(post.title);
  const decodedCategoryName = decodeHtmlEntities(post.categoryName);
  const title = decodeHtmlEntities(post.metaTitle?.trim()) || `${decodedTitle} | Store4Riders Guides`;
  const description =
    decodeHtmlEntities(post.metaDescription?.trim()) ||
    decodeHtmlEntities(post.excerpt?.trim()) ||
    "Expert motorcycle riding guides, gear care advice, and maintenance tips by Store4Riders.";
  const canonical = `${getSiteUrl()}/guides/post/${post.slug}`;
  const rawPublished = post.publishedAt || new Date().toISOString();
  const rawModified = post.updatedAt || rawPublished;
  const ogImage = normalizeExternalImageUrl(post.featuredImage);

  return {
    title,
    description,
    keywords: post.tags,
    alternates: {
      canonical,
    },
    robots: getRobotsMetadata(),
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "Store4Riders",
      type: "article",
      publishedTime: typeof rawPublished === "string" ? rawPublished : rawPublished.toISOString?.() || undefined,
      modifiedTime: typeof rawModified === "string" ? rawModified : rawModified.toISOString?.() || undefined,
      authors: [post.author?.name || "Store4Riders Team"],
      section: decodedCategoryName || "Motorcycle Guides",
      images: ogImage
        ? [
            {
              url: ogImage,
              width: 1200,
              height: 630,
              alt: decodedTitle,
            },
          ]
        : [],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ogImage ? [ogImage] : [],
    },
  };
}

export default async function GuidePostPage({ params }: Props) {
  const { slug } = await params;
  const [post, relatedPosts] = await Promise.all([
    fetchGuideOrBlogPost(slug),
    fetchRelatedBlogPosts(slug, 3),
  ]);

  if (!post) {
    await redirectIfMatchedOrNotFound(`/guides/post/${slug}`);
    notFound();
  }
  const siteUrl = getSiteUrl();
  const authorSchema = buildAuthorSchema(post.author, siteUrl);
  const blogPostingSchema = buildBlogPostingSchema(post, siteUrl);
  const breadcrumbItems = [
    { name: "Home", url: "/" },
    { name: "Guides", url: "/guides" },
    ...(post.categorySlug && post.categoryName
      ? [{ name: decodeHtmlEntities(post.categoryName), url: `/guides/category/${post.categorySlug}` }]
      : []),
    { name: decodeHtmlEntities(post.title), url: `/guides/post/${post.slug}` },
  ];
  const breadcrumbSchema = buildBreadcrumbSchema(breadcrumbItems, siteUrl);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(authorSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(blogPostingSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <GuideDetailModule
        slug={slug}
        initialPost={post}
        initialRelatedPosts={relatedPosts}
      />
    </>
  );
}

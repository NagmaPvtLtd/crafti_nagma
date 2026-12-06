import type { Metadata } from "next";

import { websiteLink } from "../main.util";

/* -------------------------------------------------------------------------- */
/*  Storefront SEO — one place that builds the metadata every public page      */
/*  shares, so a canonical URL, an hreflang pair and an Open Graph card can     */
/*  never disagree between pages.                                              */
/* -------------------------------------------------------------------------- */

export const SITE_NAME = "Crafti Nagma";
export const SITE_URL = websiteLink;
export const SITE_TAGLINE = "Handmade Crochet & Embroidery";
export const SITE_DESCRIPTION =
  "Shop handmade crochet gifts, embroidery hoops, and custom decor. Made with love by Crafti Nagma";

/**
 * @brief The canonical path of one page in one locale.
 * @description English stays prefix-free (`localePrefix: "as-needed"`), Hindi
 *              lives under `/hi`. `"/"` maps to `/` and `/hi`.
 * @param {string} locale - Request locale (`en` or `hi`)
 * @param {string} path - Locale-free path, e.g. `/collections/hampers`
 * @returns {string} The path including its locale prefix when needed
 */
export function localePath(locale: string, path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, "");

  if (locale === "hi") return clean ? `/hi/${clean}` : "/hi";
  return clean ? `/${clean}` : "/";
}

/**
 * @brief Decodes a route segment without ever throwing.
 * @description A malformed `%` sequence in the URL must not turn metadata into
 *              a 500, so the raw segment is used when decoding fails.
 * @param {string} value - Route segment
 * @returns {string} The decoded segment, or the original on failure
 */
export function safeDecodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * @brief The hreflang set for a page: both storefront languages plus x-default.
 * @param {string} path - Locale-free path, e.g. `/about`
 * @returns {Record<string, string>} Language code → canonical path
 */
export function localeAlternates(path: string): Record<string, string> {
  return {
    en: localePath("en", path),
    hi: localePath("hi", path),
    "x-default": localePath("en", path),
  };
}

type PageMetadataInput = {
  /** Request locale (`en` or `hi`). */
  locale: string;
  /** Locale-free path the metadata describes, e.g. `/care-guide`. */
  path: string;
  /** Complete page title, including the brand when it reads well. */
  title: string;
  /** Meta description and the Open Graph / Twitter description. */
  description: string;
  /** Open Graph type — `website` for every storefront page. */
  type?: "website" | "article";
};

/**
 * @brief Builds the title, description, canonical, hreflang, Open Graph and
 *        Twitter metadata one public page needs.
 * @description The title is written as `title.absolute`, so a page that already
 *              carries the brand (or a product's manager-written meta title) is
 *              never suffixed twice by the root layout's title template. The
 *              Open Graph image is supplied by the route's `opengraph-image`
 *              file convention, so no `images` key is set here.
 * @param {PageMetadataInput} input - Locale, path, title and description
 * @returns {Metadata} Metadata for the page
 */
export function buildPageMetadata({
  locale,
  path,
  title,
  description,
  type = "website",
}: PageMetadataInput): Metadata {
  const canonical = localePath(locale, path);
  const isHi = locale === "hi";

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical,
      languages: localeAlternates(path),
    },
    openGraph: {
      type,
      siteName: SITE_NAME,
      locale: isHi ? "hi_IN" : "en_US",
      alternateLocale: isHi ? "en_US" : "hi_IN",
      url: canonical,
      title,
      description,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

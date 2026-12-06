import { ImageResponse } from "next/og";

/* -------------------------------------------------------------------------- */
/*  Shared Open Graph card renderer.                                          */
/*                                                                            */
/*  Every public route's `opengraph-image.tsx` calls `renderOG`, so the cards   */
/*  share one gradient, one type scale and one brand line. A catalogue route    */
/*  passes the first photo of the version on screen, and the card switches to a */
/*  photo-beside-copy layout automatically.                                    */
/* -------------------------------------------------------------------------- */

type Options = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  /** Cover photo as a data URL, or `null` for the text-only card. */
  imageUrl?: string | null;
};

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

/**
 * @brief Trims copy to a budget without cutting a word in half.
 * @param {string} value - Raw copy
 * @param {number} max - Character budget
 * @returns {string} The copy, ellipsised when it was too long
 */
function clamp(value: string, max: number): string {
  if (value.length <= max) return value;

  const cut = value.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Satori does not shrink text to fit, so long copy is trimmed and stepped down. */
function fitTitle(
  title: string,
  hasImage: boolean,
): { text: string; size: number } {
  const text = title.length > 92 ? `${title.slice(0, 90).trimEnd()}…` : title;

  if (hasImage) {
    if (text.length > 62) return { text, size: 44 };
    if (text.length > 40) return { text, size: 52 };
    return { text, size: 62 };
  }

  if (text.length > 52) return { text, size: 62 };
  if (text.length > 30) return { text, size: 74 };
  return { text, size: 88 };
}

/**
 * @brief Fetches a catalogue photo once and hands it to the image renderer as a
 *        data URL.
 * @description Satori fetches remote `src` values itself, which fails the whole
 *              card when one photo is missing. Reading the bytes here means a
 *              broken or slow photo only drops the picture, never the card.
 * @param {string | null | undefined} url - Remote image URL
 * @returns {Promise<string | null>} A data URL, or `null` when unusable
 */
export async function loadImageDataUrl(
  url: string | null | undefined,
): Promise<string | null> {
  if (!url) return null;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
    if (!res.ok) return null;

    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return null;

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > 6 * 1024 * 1024)
      return null;

    return `data:${type};base64,${Buffer.from(buffer).toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * @brief Renders a 1200×630 Open Graph card.
 * @param {Options} options - Eyebrow, title, optional subtitle and cover photo
 * @returns {ImageResponse} The rendered PNG
 */
export function renderOG({ eyebrow, title, subtitle, imageUrl }: Options) {
  const hasImage = Boolean(imageUrl);
  const fitted = fitTitle(title, hasImage);
  const shortSubtitle = subtitle ? clamp(subtitle, 140) : subtitle;

  const blobs = (
    <>
      <div
        style={{
          position: "absolute",
          top: -120,
          right: -120,
          width: 360,
          height: 360,
          borderRadius: 9999,
          background: "rgba(253, 164, 175, 0.35)",
          filter: "blur(60px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: -120,
          left: -120,
          width: 360,
          height: 360,
          borderRadius: 9999,
          background: "rgba(254, 205, 211, 0.45)",
          filter: "blur(60px)",
        }}
      />
    </>
  );

  const eyebrowPill = eyebrow ? (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        alignSelf: hasImage ? "flex-start" : "center",
        border: "1px solid rgba(254, 205, 211, 0.8)",
        background: "rgba(255, 255, 255, 0.7)",
        color: "#e11d48",
        fontSize: 20,
        fontWeight: 600,
        letterSpacing: "0.15em",
        textTransform: "uppercase",
        padding: "10px 20px",
        borderRadius: 9999,
        maxWidth: 900,
      }}
    >
      {eyebrow}
    </div>
  ) : null;

  const titleBlock = (
    <div
      style={{
        display: "flex",
        fontSize: fitted.size,
        fontWeight: 700,
        letterSpacing: "-0.03em",
        color: "#1c1917",
        marginTop: 28,
        lineHeight: 1.06,
        textAlign: hasImage ? "left" : "center",
        maxWidth: hasImage ? 620 : 1000,
      }}
    >
      {fitted.text}
    </div>
  );

  const subtitleBlock = shortSubtitle ? (
    <div
      style={{
        display: "flex",
        fontSize: hasImage ? 28 : 32,
        color: "#57534e",
        marginTop: 20,
        textAlign: hasImage ? "left" : "center",
        maxWidth: hasImage ? 620 : 900,
        lineHeight: 1.35,
      }}
    >
      {shortSubtitle}
    </div>
  ) : null;

  const brandLine = (
    <div
      style={{
        display: "flex",
        fontSize: 20,
        color: "#a8a29e",
        marginTop: hasImage ? 36 : 48,
        alignSelf: hasImage ? "flex-start" : "center",
      }}
    >
      www.craftinagma.com
    </div>
  );

  return new ImageResponse(
    hasImage ? (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          position: "relative",
          background:
            "linear-gradient(135deg, #fff1f2 0%, #ffffff 55%, #fdf2f8 100%)",
          fontFamily: "sans-serif",
          padding: "72px 64px",
        }}
      >
        {blobs}

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            flex: 1,
            minWidth: 0,
            paddingRight: 40,
          }}
        >
          {eyebrowPill}
          {titleBlock}
          {subtitleBlock}
          {brandLine}
        </div>

        {/* Satori draws this card itself; `next/image` does not apply here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl ?? undefined}
          alt=""
          width={430}
          height={430}
          style={{
            width: 430,
            height: 430,
            objectFit: "cover",
            borderRadius: 36,
            border: "8px solid rgba(255, 255, 255, 0.85)",
          }}
        />
      </div>
    ) : (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          background:
            "linear-gradient(135deg, #fff1f2 0%, #ffffff 55%, #fdf2f8 100%)",
          fontFamily: "sans-serif",
          padding: "80px",
        }}
      >
        {blobs}
        {eyebrowPill}
        {titleBlock}
        {subtitleBlock}
        {brandLine}
      </div>
    ),
    { ...OG_SIZE },
  );
}

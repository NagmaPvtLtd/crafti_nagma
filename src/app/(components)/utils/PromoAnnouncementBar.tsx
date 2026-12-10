"use client";

import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";

/* The close button hides the strip for three hours. The deadline is stored
   as an absolute timestamp, so a reload — or a second tab — reads the same
   answer instead of restarting the timer. */
const STORAGE_KEY = "crafti:promo-bar-hidden-until";
const HIDE_FOR_MS = 3 * 60 * 60 * 1000;

/* The strip pins to the top and the navbar sticks below it. The navbar reads
   this variable for its `top`, so it never slides under the strip. `0px` when
   the strip is absent, which is exactly the old behaviour. */
const HEIGHT_VAR = "--promo-bar-height";

/** Pixels per second. Slow enough to read, fast enough to finish a pass. */
const SPEED = 45;

/** True when the shopper closed the strip less than three hours ago. */
function isHidden(): boolean {
  try {
    const until = Number(window.localStorage.getItem(STORAGE_KEY) ?? 0);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    /* Private mode or a blocked storage; show the strip. */
    return false;
  }
}

/** Stores the deadline three hours from now. */
function hideForThreeHours(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(Date.now() + HIDE_FOR_MS));
  } catch {
    /* Storage is unavailable; the strip only hides for this page view. */
  }
}

/**
 * The promo strip pinned above the navbar.
 *
 * The text is `PROMO_ANNOUNCEMENT_BAR` from the manager, fetched from
 * `/api/public/landing-page/promo-announcement-bar`. An empty response
 * means no strip.
 *
 * The text starts fully off the right edge, crosses to the left, and only
 * when it has left the left edge does the next pass start. The travel
 * distance and the duration are measured from the text and the strip, so
 * the speed stays the same on a phone and on a desktop.
 *
 * While it is on screen the component publishes its height as
 * `--promo-bar-height`, so the sticky navbar can sit below it.
 */
export default function PromoAnnouncementBar() {
  const t = useTranslations("common");
  const [text, setText] = useState("");
  const [hidden, setHidden] = useState(true);

  const barRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (isHidden()) return;

    let cancelled = false;

    void axios
      .get<{ ok: boolean; text: string }>(
        "/api/public/landing-page/promo-announcement-bar",
      )
      .then((res) => {
        if (cancelled) return;
        const next =
          typeof res.data.text === "string" ? res.data.text.trim() : "";
        if (!next) return;
        setText(next);
        setHidden(false);
      })
      .catch(() => {
        /* No strip when the request fails; the page must not wait for it. */
      });

    return () => {
      cancelled = true;
    };
  }, []);

  /* Measure the pass and publish the height the navbar needs. */
  useEffect(() => {
    const root = document.documentElement;

    if (hidden || !text) {
      root.style.setProperty(HEIGHT_VAR, "0px");
      return () => {
        root.style.setProperty(HEIGHT_VAR, "0px");
      };
    }

    const measure = () => {
      const bar = barRef.current;
      const label = textRef.current;
      if (!bar || !label) return;

      root.style.setProperty(HEIGHT_VAR, `${bar.offsetHeight}px`);

      const span = bar.clientWidth + label.scrollWidth;
      /* Right to left: enter past the right edge, leave past the left edge. */
      bar.style.setProperty("--promo-from", `${bar.clientWidth}px`);
      bar.style.setProperty("--promo-to", `-${label.scrollWidth}px`);
      bar.style.setProperty("--promo-duration", `${span / SPEED}s`);
    };

    measure();
    window.addEventListener("resize", measure);

    return () => {
      window.removeEventListener("resize", measure);
      root.style.setProperty(HEIGHT_VAR, "0px");
    };
  }, [hidden, text]);

  if (hidden || !text) return null;

  return (
    <div
      ref={barRef}
      className="sticky top-0 z-50 w-full overflow-hidden bg-rose-600 text-white"
    >
      <span
        ref={textRef}
        className="inline-block py-2 text-sm font-semibold tracking-wide whitespace-nowrap sm:text-base"
        style={{
          animation: "promo-marquee var(--promo-duration, 20s) linear infinite",
        }}
      >
        {text}
      </span>

      <button
        type="button"
        onClick={() => {
          hideForThreeHours();
          setHidden(true);
        }}
        aria-label={t("close")}
        title={t("close")}
        className="absolute top-1/2 right-3 inline-flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center text-white/90 transition-colors hover:text-white"
      >
        <X className="h-5 w-5" aria-hidden />
      </button>

      {/* Keeps the moving text from running under the cross button. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-rose-600 to-transparent"
      />
    </div>
  );
}

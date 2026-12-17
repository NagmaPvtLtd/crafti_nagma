"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Loader2 } from "lucide-react";

/** Time between two slides while the pointer rests on a side zone. */
const SLIDE_INTERVAL_MS = 1600;

type HoverSlideGalleryProps = {
  images: string[];
  alt: string;
  sizes: string;
  eager?: boolean;
  imageClassName?: string;
  showLoader?: boolean;
};

/**
 * Product card photo gallery with desktop-only hover sliding.
 *
 * On a mouse device the photo area is split into two invisible side zones:
 * left 20% slides to the previous photo and right 20% slides to the next one,
 * slowly and with a horizontal slide. The middle 60% stays open for the card
 * link. Cloned first/last slides make the loop seamless. Touch devices keep a
 * single static photo and never run a timer.
 */
export default function HoverSlideGallery({
  images,
  alt,
  sizes,
  eager = false,
  imageClassName = "object-cover",
  showLoader = false,
}: HoverSlideGalleryProps) {
  const count = images.length;
  const isLoop = count > 1;
  const slides = isLoop ? [images[count - 1], ...images, images[0]] : images;
  const firstSlide = isLoop ? 1 : 0;

  const [position, setPosition] = useState(firstSlide);
  const [animate, setAnimate] = useState(true);
  const [canHover, setCanHover] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  /* Only the first photo loads with the card. Other photos mount on hover,
     three ahead in the hovered direction, so a page with many cards does not
     fetch every photo of every product. */
  const [allowed, setAllowed] = useState<Set<string>>(
    () => new Set(count > 0 ? [images[0]] : []),
  );
  const timerRef = useRef<number | null>(null);
  const snapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setCanHover(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const activeIndex = isLoop
    ? ((position - 1) % count + count) % count
    : 0;
  const activeIndexRef = useRef(activeIndex);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const allowAhead = useCallback(
    (fromIndex: number, direction: 1 | -1) => {
      if (count < 2) return;
      setAllowed((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (let step = 1; step <= 3; step += 1) {
          const index = (((fromIndex + direction * step) % count) + count) % count;
          const url = images[index];
          if (url && !next.has(url)) {
            next.add(url);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [count, images],
  );

  const start = useCallback(
    (direction: 1 | -1) => {
      if (!canHover || !isLoop) return;
      stop();
      allowAhead(activeIndexRef.current, direction);
      timerRef.current = window.setInterval(() => {
        const nextIndex =
          (activeIndexRef.current + direction + count) % count;
        activeIndexRef.current = nextIndex;
        allowAhead(nextIndex, direction);
        setAnimate(true);
        setPosition((current) => current + direction);
      }, SLIDE_INTERVAL_MS);
    },
    [allowAhead, canHover, count, isLoop, stop],
  );

  const reset = useCallback(() => {
    stop();
    if (!isLoop) return;
    setAnimate(true);
    setPosition(1);
  }, [isLoop, stop]);

  useEffect(() => {
    return () => {
      stop();
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
      }
    };
  }, [stop]);

  const activeUrl = images[activeIndex];

  function handleTransitionEnd() {
    if (!isLoop) return;

    /* Reached a cloned slide: jump to the matching real slide with no
       animation, then turn the transition back on for the next move. */
    let target: number | null = null;
    if (position === 0) target = count;
    if (position === count + 1) target = 1;
    if (target === null) return;

    setAnimate(false);
    setPosition(target);
    snapTimerRef.current = window.setTimeout(() => {
      setAnimate(true);
      snapTimerRef.current = null;
    }, 40);
  }

  function keepClick(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      onMouseLeave={reset}
    >
      <div
        className={`flex h-full w-full ${
          animate ? "transition-transform duration-700 ease-in-out" : ""
        }`}
        style={{ transform: `translateX(-${position * 100}%)` }}
        onTransitionEnd={handleTransitionEnd}
      >
        {slides.map((url, index) => {
          const isAllowed = allowed.has(url);
          const isFirstPhoto = url === images[0];
          return (
            <div
              key={`${url}-${index}`}
              className="relative h-full w-full shrink-0 basis-full"
            >
              {isAllowed && (
                <Image
                  src={url}
                  alt={index === firstSlide ? alt : ""}
                  fill
                  loading={
                    isFirstPhoto
                      ? eager && index === firstSlide
                        ? "eager"
                        : "lazy"
                      : "eager"
                  }
                  sizes={sizes}
                  draggable={false}
                  onLoad={() =>
                    setLoaded((prev) =>
                      prev[url] ? prev : { ...prev, [url]: true },
                    )
                  }
                  className={`${imageClassName} ${
                    loaded[url] ? "opacity-100" : "opacity-0"
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {showLoader && activeUrl && !loaded[activeUrl] && (
        <div
          aria-hidden
          className="absolute inset-0 flex items-center justify-center"
        >
          <Loader2 className="h-5 w-5 animate-spin text-rose-300" />
        </div>
      )}

      {canHover && isLoop && (
        <>
          <div
            aria-hidden
            className="absolute inset-y-0 left-0 z-20 w-[20%] cursor-pointer"
            onPointerEnter={() => start(-1)}
            onPointerLeave={stop}
            onPointerCancel={stop}
            onClick={keepClick}
          />
          <div
            aria-hidden
            className="absolute inset-y-0 right-0 z-20 w-[20%] cursor-pointer"
            onPointerEnter={() => start(1)}
            onPointerLeave={stop}
            onPointerCancel={stop}
            onClick={keepClick}
          />
        </>
      )}
    </div>
  );
}

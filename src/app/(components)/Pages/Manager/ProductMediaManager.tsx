"use client";

import Image from "next/image";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import useEmblaCarousel from "embla-carousel-react";
import toast from "react-hot-toast";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Maximize2,
  Trash2,
} from "lucide-react";

import StudioModal from "./StudioModal";
import PhotoViewer from "../../utils/PhotoViewer";
import ConfirmDialog from "../../utils/ConfirmDialog";
import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import type { ProductMediaItem } from "../../../../utils/zod/product/manager.productDetail.zod";
import axios from "axios";

const MEDIA_URL = "/api/manager/product-studio/media";

/* ------------------------------------------------------------------ */
/*  Slider                                                            */
/* ------------------------------------------------------------------ */

export function MediaGallery({
  images,
  alt,
  emptyLabel,
  className = "",
}: {
  images: ProductMediaItem[];
  alt: string;
  emptyLabel?: string;
  className?: string;
}) {
  const t = useTranslations("manager.media");
  const [index, setIndex] = useState(0);
  const safeIndex =
    images.length === 0 ? 0 : Math.min(index, images.length - 1);

  /* ---- Full-screen viewer ---------------------------------------- */
  const [viewerOpen, setViewerOpen] = useState(false);

  /* ---- Slider + thumbnails (Embla) -------------------------------- */
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: images.length > 1,
    align: "start",
  });
  const [thumbsRef, thumbsApi] = useEmblaCarousel({
    containScroll: "keepSnaps",
    dragFree: true,
    align: "start",
  });

  useEffect(() => {
    if (!emblaApi) return;

    const onSelect = () => {
      const next = emblaApi.selectedScrollSnap();
      setIndex(next);
      thumbsApi?.scrollTo(next);
    };

    emblaApi.on("select", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
    };
  }, [emblaApi, thumbsApi]);

  /* Photos are replaced after an upload, delete or reorder — re-measure and
     start again from the cover. */
  useEffect(() => {
    const reset = () => {
      emblaApi?.reInit();
      thumbsApi?.reInit();
      emblaApi?.scrollTo(0, true);
    };
    reset();
  }, [images, emblaApi, thumbsApi]);

  if (images.length === 0) {
    return (
      <div
        className={`flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/60 dark:bg-stone-800/60 text-center ${className}`}
      >
        <ImagePlus className="h-5 w-5 text-stone-300 dark:text-stone-500" />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          {emptyLabel ?? t("emptyLabel")}
        </p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="relative overflow-hidden rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60">
        <div className="overflow-hidden" ref={emblaRef}>
          <div className="flex touch-pan-y select-none">
            {images.map((image, i) => (
              <div
                key={image.id}
                className="relative aspect-square min-w-0 shrink-0 grow-0 basis-full"
              >
                <button
                  type="button"
                  onClick={() => setViewerOpen(true)}
                  aria-label={t("viewFullOf", { index: i + 1 })}
                  className="absolute inset-0 cursor-zoom-in"
                >
                  <Image
                    src={image.url}
                    alt={image.altText || alt}
                    fill
                    loading={"eager"}
                    sizes="(max-width: 640px) 100vw, 50vw"
                    className="object-cover"
                    draggable={false}
                    priority={i === 0}
                  />
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setViewerOpen(true)}
          aria-label={t("viewFull")}
          className="absolute top-2 right-2 z-10 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-700 dark:text-stone-200 shadow-md ring-1 ring-stone-200/60 dark:ring-stone-700/60 transition-colors hover:bg-white dark:hover:bg-stone-800"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        {images.length > 1 && (
          <>
            <button
              type="button"
              aria-label={t("prevImage")}
              onClick={() => emblaApi?.scrollPrev()}
              className="absolute top-1/2 left-2 z-10 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-700 dark:text-stone-200 shadow-md transition-colors hover:bg-white dark:hover:bg-stone-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label={t("nextImage")}
              onClick={() => emblaApi?.scrollNext()}
              className="absolute top-1/2 right-2 z-10 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-700 dark:text-stone-200 shadow-md transition-colors hover:bg-white dark:hover:bg-stone-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="absolute right-2 bottom-2 z-10 rounded-full bg-stone-900/70 px-2 py-0.5 text-[10px] font-semibold text-white">
              {safeIndex + 1} / {images.length}
            </span>
          </>
        )}
      </div>

      {images.length > 1 && (
        <div className="mt-2 overflow-hidden" ref={thumbsRef}>
          <div className="flex touch-pan-y gap-2 pb-1">
            {images.map((image, i) => (
              <button
                key={image.id}
                type="button"
                onClick={() => {
                  emblaApi?.scrollTo(i);
                  thumbsApi?.scrollTo(i);
                }}
                aria-pressed={i === safeIndex}
                aria-label={t("showPhoto", { index: i + 1 })}
                className={`relative h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 transition-colors ${
                  i === safeIndex
                    ? "border-rose-400 dark:border-rose-500/50"
                    : "border-transparent"
                }`}
              >
                <Image
                  src={image.url}
                  alt={image.altText || alt}
                  fill
                  loading={"eager"}
                  sizes="48px"
                  className="object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      )}

      <PhotoViewer
        open={viewerOpen}
        onClose={() => setViewerOpen(false)}
        images={images}
        index={safeIndex}
        onIndexChange={(next) => {
          setIndex(next);
          emblaApi?.scrollTo(next);
        }}
        title={alt}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Manager                                                           */
/* ------------------------------------------------------------------ */

/** One photo of the current upload run, listed row by row. */
type UploadItem = {
  id: string;
  name: string;
  /** Local object URL, so the row shows the photo before it is uploaded. */
  preview: string;
  progress: number;
  status: "pending" | "uploading" | "done" | "failed";
};

/** A single row of the upload panel: thumbnail, name, state. */
function UploadRow({ item }: { item: UploadItem }) {
  const t = useTranslations("manager.media");

  return (
    <li className="flex items-center gap-2">
      <Image
        src={item.preview}
        alt=""
        width={26}
        height={26}
        unoptimized
        className="h-6.5 w-6.5 shrink-0 rounded-lg object-cover ring-1 ring-stone-200 dark:ring-stone-700"
      />
      <span className="min-w-0 flex-1 truncate text-[11px] text-stone-600 dark:text-stone-300">
        {item.name}
      </span>

      {item.status === "uploading" ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="h-1 w-14 overflow-hidden rounded-full bg-rose-100 dark:bg-rose-500/15">
            <span
              className="block h-full rounded-full bg-rose-400 transition-[width] duration-200 ease-out"
              style={{ width: `${item.progress}%` }}
            />
          </span>
          <span className="w-7 text-right text-[10px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {item.progress}%
          </span>
        </span>
      ) : item.status === "done" ? (
        <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          {t("uploadStatusDone")}
        </span>
      ) : item.status === "failed" ? (
        <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-3 w-3" />
          {t("uploadStatusFailed")}
        </span>
      ) : (
        <span className="shrink-0 text-[10px] text-stone-400 dark:text-stone-500">
          {t("uploadWaiting")}
        </span>
      )}
    </li>
  );
}

export default function ProductMediaManager({
  open,
  onClose,
  productId,
  variantId,
  images,
  onChange,
  title,
}: {
  open: boolean;
  onClose: () => void;
  productId: string;
  variantId?: string | null;
  images: ProductMediaItem[];
  onChange: () => void;
  title?: string;
}) {
  const t = useTranslations("manager.media");
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [queue, setQueue] = useState<UploadItem[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<ProductMediaItem | null>(
    null,
  );

  /* Local previews are ours to release: the panel can be dismissed before the
     browser would. */
  const previewUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const urls = previewUrlsRef;
    return () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current = [];
    };
  }, []);

  /* Nothing may start, and nothing may leave, while a request is in flight. */
  const uploadBusy = uploading;
  const mediaBusy = deletingId !== null || movingId !== null;
  const busy = uploadBusy || mediaBusy;

  const finishedCount = queue.filter(
    (item) => item.status === "done" || item.status === "failed",
  ).length;
  const failedCount = queue.filter((item) => item.status === "failed").length;
  const activeItem = queue.find((item) => item.status === "uploading");
  const overallPercent =
    queue.length === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            ((finishedCount + (activeItem ? activeItem.progress / 100 : 0)) /
              queue.length) *
              100,
          ),
        );

  /** Updates one row without disturbing the rest of the run. */
  function patchItem(id: string, patch: Partial<UploadItem>) {
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  /** Drops the panel and releases the previews behind it. */
  function clearQueue() {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current = [];
    setQueue([]);
  }

  /*
   * One request per photo, one after another — a batch never trips an upload
   * size limit or a rate limit, and every row can report its own progress.
   * A photo that fails does not stop the ones behind it.
   */
  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0 || uploading) return;

    const list = Array.from(files);
    const items: UploadItem[] = list.map((file, index) => {
      const preview = URL.createObjectURL(file);
      previewUrlsRef.current.push(preview);
      return {
        id: `${Date.now()}-${index}-${file.name}`,
        name: file.name,
        preview,
        progress: 0,
        status: "pending",
      };
    });

    setQueue(items);
    setUploading(true);

    let uploaded = 0;
    let failed = 0;

    for (const [index, file] of list.entries()) {
      const item = items[index];
      patchItem(item.id, { status: "uploading" });

      const form = new FormData();
      form.append("file", file);
      form.append("productId", productId);
      if (variantId) form.append("variantId", variantId);
      form.append("altText", title ?? "");

      try {
        await axios.post(MEDIA_URL, form, {
          withCredentials: true,
          onUploadProgress: (event) => {
            const total = event.total ?? 0;
            const percent =
              total > 0 ? Math.round((event.loaded / total) * 100) : 0;
            patchItem(item.id, { progress: Math.min(percent, 100) });
          },
        });
        uploaded += 1;
        patchItem(item.id, { status: "done", progress: 100 });
      } catch {
        failed += 1;
        patchItem(item.id, { status: "failed" });
      }
    }

    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";

    if (uploaded > 0) onChange();

    if (failed === 0) {
      toast.success(
        uploaded === 1
          ? t("uploadedOne")
          : t("uploadedMany", { count: uploaded }),
      );
      /* Everything landed: the panel has nothing left to report. */
      clearQueue();
    } else {
      /* The rows stay, so the shopper can see which photo needs a retry. */
      toast.error(t("uploadFailedSummary", { count: failed }));
    }
  }

  /* Leaving mid-run would orphan the requests already sent, so it waits. */
  function handleClose() {
    if (busy) return;
    clearQueue();
    onClose();
  }

  /* The backend keeps a variant's last photo, so explain the rule before
     opening a delete dialog that could never succeed. */
  function requestRemoval(media: ProductMediaItem) {
    if (busy) return;
    if (images.length <= 1) {
      toast.error(t("lastImageError"));
      return;
    }
    setPendingRemoval(media);
  }

  async function remove(media: ProductMediaItem) {
    setDeletingId(media.id);
    try {
      if (media.isLinked) {
        if (!variantId) {
          throw new Error(t("missingVariant"));
        }
        await axios.delete(
          `/api/manager/product-studio/${productId}/variants/${variantId}/linked-images?id=${encodeURIComponent(media.id)}`,
          { withCredentials: true },
        );
        toast.success(t("removedLinked"));
      } else {
        await axios.delete(`${MEDIA_URL}?id=${encodeURIComponent(media.id)}`, {
          withCredentials: true,
        });
        toast.success(t("imageDeleted"));
      }
      onChange();
    } catch (err) {
      toast.error(
        getAxiosErrorMessage(
          err,
          media.isLinked ? t("removeLinkedFailed") : t("deleteFailed"),
        ),
      );
    } finally {
      setDeletingId(null);
    }
  }

  /** Swap this photo with its neighbour and persist the whole order. */
  async function move(media: ProductMediaItem, direction: -1 | 1) {
    if (!variantId || busy) return;

    const index = images.findIndex((image) => image.id === media.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= images.length) return;

    setMovingId(media.id);
    try {
      await axios.put(
        MEDIA_URL,
        {
          productId,
          variantId,
          imageId: media.id,
          direction: direction === -1 ? "earlier" : "later",
        },
        { withCredentials: true },
      );
      onChange();
    } catch (err) {
      toast.error(getAxiosErrorMessage(err, t("orderFailed")));
    } finally {
      setMovingId(null);
    }
  }

  return (
    <>
      <StudioModal
        open={open}
        onClose={handleClose}
        title={title ?? t("title")}
        subtitle={t("subtitle")}
        wide
        busy={busy}
        footer={
          <button
            type="button"
            onClick={handleClose}
            disabled={busy}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors ${
              busy
                ? "cursor-not-allowed border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 text-stone-400 dark:text-stone-500"
                : "cursor-pointer border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/60"
            }`}
          >
            {uploadBusy && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-400" />
            )}
            {t("done")}
          </button>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {t("count", { count: images.length })}
            {images.some((image) => image.isLinked)
              ? t("linkedSuffix", {
                  count: images.filter((image) => image.isLinked).length,
                })
              : ""}
            {t("coverHint")}
          </p>
          <label
            aria-disabled={uploading}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors ${
              uploading
                ? "cursor-not-allowed bg-rose-300 dark:bg-rose-500/30"
                : "cursor-pointer bg-rose-500 hover:bg-rose-600"
            }`}
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" />
            )}
            {uploading ? t("uploading") : t("addImages")}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              disabled={uploading}
              onChange={(e) => void uploadFiles(e.target.files)}
              className="hidden"
            />
          </label>
        </div>

        {queue.length > 0 && (
          <section
            role="status"
            aria-live="polite"
            aria-busy={uploading}
            className="mt-3 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-rose-50/60 dark:bg-rose-500/10 p-3"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-100">
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-rose-500 dark:text-rose-400" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                )}
                <span className="truncate">
                  {uploading
                    ? t("uploadTitle")
                    : t("uploadFailedSummary", { count: failedCount })}
                </span>
              </p>
              <span className="shrink-0 text-[11px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                {overallPercent}%
              </span>
            </div>

            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-rose-100 dark:bg-rose-500/15">
              <div
                className="h-full rounded-full bg-linear-to-r from-rose-300 dark:from-rose-500/30 via-rose-400 to-rose-500 transition-[width] duration-300 ease-out"
                style={{ width: `${overallPercent}%` }}
              />
            </div>

            <p className="mt-1.5 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              {t("uploadProgressLine", {
                done: finishedCount,
                total: queue.length,
              })}
              {uploading ? ` · ${t("uploadHint")}` : ""}
            </p>

            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto overscroll-contain pr-1">
              {queue.map((item) => (
                <UploadRow key={item.id} item={item} />
              ))}
            </ul>

            {!uploading && (
              <button
                type="button"
                onClick={clearQueue}
                className="mt-2 cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1 text-[11px] font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
              >
                {t("uploadDismiss")}
              </button>
            )}
          </section>
        )}

        <p className="mt-2 text-[11px] text-stone-500 dark:text-stone-400">
          {t("ratioHint")}
        </p>

        {images.length === 0 ? (
          <div className="mt-4 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/60 dark:bg-stone-800/60 py-10 text-center">
            <ImagePlus className="h-5 w-5 text-stone-300 dark:text-stone-500" />
            <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
              {t("emptyTitle")}
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              {t("emptyBody")}
            </p>
          </div>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {images.map((image, index) => (
              <li
                key={image.id}
                className={`group relative aspect-square overflow-hidden rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 transition-opacity ${
                  movingId === image.id ? "opacity-60" : ""
                }`}
              >
                <Image
                  src={image.url}
                  alt={image.altText || title || t("title")}
                  fill
                  loading={"eager"}
                  sizes="(max-width: 640px) 50vw, 33vw"
                  className="object-cover"
                />
                {image.isLinked && (
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-stone-900/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                    {t("linked")}
                  </span>
                )}
                {image.isLinked && image.ownerSku && (
                  <span className="absolute bottom-1.5 left-1.5 max-w-[80%] truncate rounded bg-white/90 dark:bg-stone-900/90 px-1.5 py-0.5 font-mono text-[9px] text-stone-600 dark:text-stone-300">
                    {image.ownerSku}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => requestRemoval(image)}
                  disabled={busy}
                  aria-label={
                    image.isLinked ? t("removeLinkedAria") : t("deleteAria")
                  }
                  className="absolute top-1.5 right-1.5 cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-500 dark:text-stone-400 shadow-md transition-colors hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {deletingId === image.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                </button>

                {images.length > 1 && (
                  <div className="absolute right-1.5 bottom-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void move(image, -1)}
                      disabled={index === 0 || busy}
                      aria-label={t("moveEarlierAria")}
                      title={t("moveEarlier")}
                      className="cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-600 dark:text-stone-300 shadow-md transition-colors hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {movingId === image.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ChevronLeft className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void move(image, 1)}
                      disabled={index === images.length - 1 || busy}
                      aria-label={t("moveLaterAria")}
                      title={t("moveLater")}
                      className="cursor-pointer rounded-full bg-white/90 dark:bg-stone-900/90 p-1.5 text-stone-600 dark:text-stone-300 shadow-md transition-colors hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </StudioModal>
      <ConfirmDialog
        open={pendingRemoval !== null}
        title={
          pendingRemoval?.isLinked
            ? t("removeDialogTitle")
            : t("deleteDialogTitle")
        }
        description={
          pendingRemoval?.isLinked
            ? t("removeDialogBody")
            : pendingRemoval && pendingRemoval.linkedVariantCount > 0
              ? t("deleteSharedBody", {
                  count: pendingRemoval.linkedVariantCount,
                })
              : t("deleteDialogBody")
        }
        confirmLabel={pendingRemoval?.isLinked ? t("remove") : t("delete")}
        loading={pendingRemoval !== null && deletingId === pendingRemoval.id}
        onConfirm={() => {
          const media = pendingRemoval;
          setPendingRemoval(null);
          if (media) void remove(media);
        }}
        onClose={() => setPendingRemoval(null)}
      />
    </>
  );
}

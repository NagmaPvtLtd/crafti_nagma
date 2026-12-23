"use client";

import Image from "next/image";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Check, ImagePlus, Link2, Loader2 } from "lucide-react";

import StudioModal from "./StudioModal";
import getAxiosErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import type {
  AvailableImageGroup,
  AvailableImagesResponse,
} from "../../../../utils/zod/product/manager.productDetail.zod";

type Props = {
  open: boolean;
  onClose: () => void;
  productId: string;
  variantId: string;
  onLinked: () => void;
};

export default function ExistingPhotosModal({
  open,
  onClose,
  productId,
  variantId,
  onLinked,
}: Props) {
  const t = useTranslations("manager.photos");
  const [groups, setGroups] = useState<AvailableImageGroup[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    const run = async () => {
      setLoading(true);
      setError(null);
      setSelected([]);
      try {
        const res = await axios.get<AvailableImagesResponse>(
          `/api/manager/product-studio/${productId}/variants/${variantId}/available-images`,
          { withCredentials: true },
        );
        setGroups(res.data.groups);
      } catch (err) {
        setError(getAxiosErrorMessage(err, t("loadFailed")));
      } finally {
        setLoading(false);
      }
    };

    void run();
  }, [open, productId, variantId, t]);

  const photoCount = useMemo(
    () => groups.reduce((total, group) => total + group.images.length, 0),
    [groups],
  );

  function toggle(imageId: string, alreadyLinked: boolean) {
    if (alreadyLinked) return;
    setSelected((prev) =>
      prev.includes(imageId)
        ? prev.filter((id) => id !== imageId)
        : [...prev, imageId],
    );
  }

  async function linkSelected() {
    if (selected.length === 0 || linking) return;

    setLinking(true);
    setError(null);
    try {
      const res = await axios.post<{ linkedCount: number }>(
        `/api/manager/product-studio/${productId}/variants/${variantId}/linked-images`,
        { imageIds: selected },
        { withCredentials: true },
      );
      const linked = res.data.linkedCount;
      toast.success(
        linked === 1 ? t("toastOne") : t("toastMany", { count: linked }),
      );
      onLinked();
      onClose();
    } catch (err) {
      setError(getAxiosErrorMessage(err, t("linkFailed")));
    } finally {
      setLinking(false);
    }
  }

  return (
    <StudioModal
      open={open}
      onClose={onClose}
      title={t("title")}
      subtitle={t("subtitle")}
      wide
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            onClick={() => void linkSelected()}
            disabled={selected.length === 0 || linking}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {linking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Link2 className="h-3.5 w-3.5" />
            )}
            {selected.length > 0
              ? t("linkCount", { count: selected.length })
              : t("linkPhotos")}
          </button>
        </div>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-stone-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("loading")}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 py-9 text-center">
          <p className="text-xs font-medium text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 transition-colors hover:bg-rose-100 dark:hover:bg-rose-500/15"
          >
            {t("close")}
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/60 dark:bg-stone-800/60 py-12 text-center">
          <ImagePlus className="h-5 w-5 text-stone-300 dark:text-stone-500" />
          <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            {t("emptyTitle")}
          </p>
          <p className="max-w-sm text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
            {t("emptyBody")}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {t("summary", { photos: photoCount, groups: groups.length })}
          </p>

          {groups.map((group) => (
            <section key={group.variantId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                  {group.variantName || group.sku}
                </p>
                <p className="font-mono text-[10px] text-stone-400 dark:text-stone-500">
                  {group.sku}
                </p>
              </div>

              <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {group.images.map((image) => {
                  const isSelected = selected.includes(image.id);
                  return (
                    <li key={image.id}>
                      <button
                        type="button"
                        onClick={() => toggle(image.id, image.alreadyLinked)}
                        aria-pressed={isSelected || image.alreadyLinked}
                        className={`group relative block aspect-square w-full cursor-pointer overflow-hidden rounded-xl border-2 transition-colors ${
                          image.alreadyLinked
                            ? "cursor-not-allowed border-emerald-300 dark:border-emerald-500/40"
                            : isSelected
                              ? "border-rose-400 dark:border-rose-500/50"
                              : "border-transparent hover:border-rose-200 dark:hover:border-rose-500/30"
                        }`}
                      >
                        <Image
                          src={image.url}
                          alt={image.altText || group.sku}
                          fill
                          loading={"eager"}
                          sizes="(max-width: 640px) 50vw, 25vw"
                          className="object-cover"
                        />

                        {image.alreadyLinked ? (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-600/90 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                            <Check className="h-2.5 w-2.5" />
                            {t("linked")}
                          </span>
                        ) : (
                          <span
                            className={`absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 transition-colors ${
                              isSelected
                                ? "border-rose-500 bg-rose-500 text-white"
                                : "border-white/90 dark:border-stone-700/90 bg-white/70 dark:bg-stone-900/70 text-transparent"
                            }`}
                          >
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </StudioModal>
  );
}

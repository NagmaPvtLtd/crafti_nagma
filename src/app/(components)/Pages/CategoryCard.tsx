"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowRight, Flower2, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CollectionCategory } from "../../../types/Collection.types";
import { Link } from "../../../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  One category tile — thumbnail, name and how many products it holds        */
/* -------------------------------------------------------------------------- */

export default function CategoryCard({
  category,
}: {
  category: CollectionCategory;
}) {
  /* The photo area shows a spinner until the image is actually painted. */
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const t = useTranslations("category");

  return (
    <Link
      href={category.href}
      className="group flex flex-col rounded-(--card-radius) border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 backdrop-blur-sm transition-all duration-300 [--card-radius:1rem] hover:scale-[1.02] hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40"
    >
      <div className="relative aspect-square overflow-hidden rounded-t-(--card-radius) bg-linear-to-b from-rose-100 dark:from-rose-500/15 via-rose-50 dark:via-rose-500/10 to-white dark:to-stone-950">
        {category.thumbnailUrl ? (
          <>
            {!photoLoaded && (
              <div
                aria-hidden
                className="absolute inset-0 flex items-center justify-center"
              >
                <Loader2 className="h-4 w-4 animate-spin text-rose-300" />
              </div>
            )}
            <Image
              src={category.thumbnailUrl}
              alt={category.name}
              fill
              loading="lazy"
              sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 20vw"
              onLoad={() => setPhotoLoaded(true)}
              className={`card-photo object-cover transition-opacity duration-300 ${
                photoLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          </>
        ) : (
          <div className="flex h-full items-center justify-center">
            <Flower2 className="h-7 w-7 text-rose-300" />
          </div>
        )}
      </div>

      <div className="p-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <h3 className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100 group-hover:text-rose-600 dark:group-hover:text-rose-400">
            {category.name}
          </h3>
          <ArrowRight className="h-3 w-3 shrink-0 text-rose-500 dark:text-rose-400 transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="mt-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
          {t("productsAvailable", { count: category.totalProductCount })}
        </p>
      </div>
    </Link>
  );
}

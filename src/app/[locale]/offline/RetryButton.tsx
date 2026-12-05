"use client";

import { useCallback, useEffect } from "react";
import { RefreshCw } from "lucide-react";

export default function RetryButton({ label }: { label: string }) {
  const reload = useCallback(() => {
    window.location.reload();
  }, []);

  useEffect(() => {
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }, [reload]);

  return (
    <button
      type="button"
      onClick={reload}
      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-500 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rose-600"
    >
      <RefreshCw className="h-4 w-4" />
      {label}
    </button>
  );
}

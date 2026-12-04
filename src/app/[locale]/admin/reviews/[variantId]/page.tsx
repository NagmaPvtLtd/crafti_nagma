"use client";

import { useParams } from "next/navigation";
import AdminReviewDetailClient from "../../../../(components)/Pages/Admin/ReviewDetailClient";

export default function ReviewVariantPage() {
  const { variantId } = useParams<{ variantId: string }>();

  return <AdminReviewDetailClient variantId={variantId} />;
}

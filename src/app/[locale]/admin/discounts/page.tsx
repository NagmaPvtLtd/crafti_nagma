import type { Metadata } from "next";

import AdminComingSoonPage, {
  adminComingSoonMetadata,
} from "../../../(components)/Pages/Admin/AdminComingSoonPage";

export async function generateMetadata(): Promise<Metadata> {
  return adminComingSoonMetadata("discounts");
}

export default function AdminDiscountsPage() {
  return <AdminComingSoonPage route="discounts" />;
}

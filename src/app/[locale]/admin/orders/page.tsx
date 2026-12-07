import type { Metadata } from "next";

import AdminComingSoonPage, {
  adminComingSoonMetadata,
} from "../../../(components)/Pages/Admin/AdminComingSoonPage";

export async function generateMetadata(): Promise<Metadata> {
  return adminComingSoonMetadata("orders");
}

export default function AdminOrdersPage() {
  return <AdminComingSoonPage route="orders" />;
}

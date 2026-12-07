import type { Metadata } from "next";

import AdminComingSoonPage, {
  adminComingSoonMetadata,
} from "../../../(components)/Pages/Admin/AdminComingSoonPage";

export async function generateMetadata(): Promise<Metadata> {
  return adminComingSoonMetadata("transactions");
}

export default function AdminTransactionsPage() {
  return <AdminComingSoonPage route="transactions" />;
}

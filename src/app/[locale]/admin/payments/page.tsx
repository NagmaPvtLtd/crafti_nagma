import type { Metadata } from "next";

import AdminComingSoonPage, {
  adminComingSoonMetadata,
} from "../../../(components)/Pages/Admin/AdminComingSoonPage";

export async function generateMetadata(): Promise<Metadata> {
  return adminComingSoonMetadata("payments");
}

export default function AdminPaymentsPage() {
  return <AdminComingSoonPage route="payments" />;
}

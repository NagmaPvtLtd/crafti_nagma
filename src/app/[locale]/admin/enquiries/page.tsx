import type { Metadata } from "next";

import AdminComingSoonPage, {
  adminComingSoonMetadata,
} from "../../../(components)/Pages/Admin/AdminComingSoonPage";

export async function generateMetadata(): Promise<Metadata> {
  return adminComingSoonMetadata("enquiries");
}

export default function AdminEnquiriesPage() {
  return <AdminComingSoonPage route="enquiries" />;
}

import AdminDashboardClient from "../../(components)/Pages/Admin/DashboardClient";

export const metadata = { title: "Super Admin Dashboard · Crafti Nagma" };

/*
 * The super admin landing page, linked from the "Super Admin" menu section.
 *
 * It shares the dashboard client with /admin/dashboard rather than forking a
 * second view: GET /api/admin/dashboard reads the caller's role and returns the
 * full analytics block only for super_admin, so this route shows the wider
 * picture and /admin/dashboard shows the lean admin one, from the same code.
 */
export default function Page() {
  return <AdminDashboardClient />;
}
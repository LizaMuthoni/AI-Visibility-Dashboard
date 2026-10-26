import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminClientsTable from "@/components/AdminClientsTable";

export default async function AdminClientsPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/clients");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="Clients"
        meta="Create and manage client logins. Each client can only sign in and see their own category's dashboard."
      />
      <div className="mt-6">
        <AdminClientsTable />
      </div>
    </div>
  );
}

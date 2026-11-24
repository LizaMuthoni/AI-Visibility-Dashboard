import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminClientsSection from "@/components/AdminClientsSection";

export default async function AdminClientsPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/clients");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="Clients"
        meta="Invite people who requested access, and create and manage client logins. Each client can only sign in and see their own category's dashboard."
      />
      <div className="mt-6">
        <AdminClientsSection />
      </div>
    </div>
  );
}

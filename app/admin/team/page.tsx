import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminTeamTable from "@/components/AdminTeamTable";

export default async function AdminTeamPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/team");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="Management"
        meta="The internal team roster - who has access to manage Agent Squared and their role."
      />
      <div className="mt-6">
        <AdminTeamTable />
      </div>
    </div>
  );
}

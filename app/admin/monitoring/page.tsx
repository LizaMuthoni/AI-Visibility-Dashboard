import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminMonitoringTable from "@/components/AdminMonitoringTable";
import AdminAlertsCheckButton from "@/components/AdminAlertsCheckButton";

export default async function AdminMonitoringPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/monitoring");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="Monitoring"
        meta="Sign-in activity across clients and team members - who logged in, when, and when they logged out."
        right={<AdminAlertsCheckButton />}
      />
      <div className="mt-6">
        <AdminMonitoringTable />
      </div>
    </div>
  );
}

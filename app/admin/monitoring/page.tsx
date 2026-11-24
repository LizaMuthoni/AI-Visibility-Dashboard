import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminMonitoringTabs from "@/components/AdminMonitoringTabs";
import AdminAlertsCheckButton from "@/components/AdminAlertsCheckButton";

export default async function AdminMonitoringPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/monitoring");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="Monitoring"
        meta="Sign-in activity, Agent Squared Plugin connections, and background job health across clients."
        right={<AdminAlertsCheckButton />}
      />
      <div className="mt-6">
        <AdminMonitoringTabs />
      </div>
    </div>
  );
}

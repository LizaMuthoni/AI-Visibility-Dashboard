import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminOverview from "@/components/AdminOverview";

export default async function AdminOverviewPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/overview");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="All clients"
        meta="Every client in one place: where each study stands, the fix pipeline, who is working on what, estimated spend, and the results to quote in sales calls."
      />
      <div className="mt-6">
        <AdminOverview />
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import AdminGithubIssues from "@/components/AdminGithubIssues";

export default async function AdminGithubPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/admin/github");
  if (session.role !== "admin") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="GitHub Issues"
        meta="Every fix pushed to the tracker, across every client, with one place to create new ones."
      />
      <div className="mt-6">
        <AdminGithubIssues />
      </div>
    </div>
  );
}

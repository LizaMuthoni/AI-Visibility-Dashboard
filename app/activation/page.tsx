import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import PageHeader from "@/components/PageHeader";
import ActivationQueue from "@/components/ActivationQueue";

export const dynamic = "force-dynamic";

export default async function ActivationPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/activation");
  if (session.role !== "admin" && session.role !== "team") redirect("/overview");

  return (
    <div className="p-8">
      <PageHeader
        title="Activation queue"
        meta="Fixes customers asked the Agent Squared team to carry out. Each ticket carries the evidence and what was already tried; resolving one needs the deliverable and proof it is live."
      />
      <div className="mt-6">
        <ActivationQueue />
      </div>
    </div>
  );
}

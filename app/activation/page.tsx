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
        meta="Team only. Fixes clients have asked us to carry out, with the evidence and what they already tried. Resolve one once the change is live and you have proof."
      />
      <div className="mt-6">
        <ActivationQueue />
      </div>
    </div>
  );
}

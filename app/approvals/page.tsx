import PageHeader from "@/components/PageHeader";
import ApprovalQueue from "@/components/ApprovalQueue";
import { requireCategory } from "@/lib/auth/session";
import { requireFeature } from "@/lib/featureGate";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const params = await searchParams;
  const category = await requireCategory(params.category);
  await requireFeature("approvals", category);
  return (
    <div className="p-8">
      <PageHeader title="Approvals" meta="Review customer-system actions, inspect pre-execution checks, and roll back completed actions." />
      <ApprovalQueue category={category} />
    </div>
  );
}
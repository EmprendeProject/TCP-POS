import { getAppContext } from "@/lib/auth/context";
import { BranchesView } from "@/modules/directory/branches-view";

export const dynamic = "force-dynamic";

export default async function BranchesPage() {
  const ctx = await getAppContext();
  return (
    <BranchesView
      businessId={ctx.business.id}
      activeBranchId={ctx.branch.id}
      branches={ctx.branches}
    />
  );
}

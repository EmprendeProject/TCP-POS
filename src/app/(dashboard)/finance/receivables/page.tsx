import { DebtsView } from "@/modules/debts/debts-view";
import { loadDebtsPageData } from "@/modules/debts/load-debts";

export const dynamic = "force-dynamic";

export default async function ReceivablesPage() {
  const data = await loadDebtsPageData();
  return <DebtsView {...data} defaultDirection="receivable" />;
}

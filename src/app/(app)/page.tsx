import { getAppContext, requirePagePermission } from "@/lib/context";
import { isGeminiConfigured } from "@/features/ai/gemini";
import { HomeView } from "@/features/home/home-view";
import { getHomeData } from "@/features/home/queries";

export const metadata = { title: "Inicio · TCP POS" };

export default async function HomePage() {
  const ctx = await getAppContext();
  requirePagePermission(ctx, "dashboard.view");
  const data = await getHomeData(ctx);
  return <HomeView ctx={ctx} data={data} aiConfigured={isGeminiConfigured()} />;
}

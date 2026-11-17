import { Suspense } from "react";
import AtlasDashboard from "@/components/AtlasDashboard";

export default function Page() {
  return (
    <Suspense fallback={<p className="boot">Chargement de l&apos;atlas...</p>}>
      <AtlasDashboard />
    </Suspense>
  );
}

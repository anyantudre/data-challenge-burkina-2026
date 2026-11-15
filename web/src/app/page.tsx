import { Suspense } from "react";
import Atlas from "@/components/Atlas";

export default function Page() {
  return (
    <Suspense fallback={<p className="boot">Chargement de l&apos;atlas...</p>}>
      <Atlas />
    </Suspense>
  );
}

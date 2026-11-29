import type { Metadata } from "next";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { ChildSectionPicker } from "@/features/children/components/child-section";

export const metadata: Metadata = { title: "Study materials" };

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <ChildSectionPicker section="materials" />
    </Suspense>
  );
}

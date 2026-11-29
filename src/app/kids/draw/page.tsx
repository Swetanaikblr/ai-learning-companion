import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Sketchpad } from "@/features/draw/components/sketchpad";
import { listDrawings } from "@/features/draw/server";
import { requireKidSession } from "@/features/kids/session";

export const metadata = { title: "Sketchpad" };

async function Draw() {
  const { child } = await requireKidSession();
  const drawings = await listDrawings(child);
  return <Sketchpad childName={child.display_name || child.first_name} initial={drawings} />;
}

export default function DrawPage() {
  return (
    <main className="w-full px-3 py-5 sm:px-4 sm:py-6">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Draw />
      </Suspense>
    </main>
  );
}

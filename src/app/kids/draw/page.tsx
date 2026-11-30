import { IntroCard } from "@/features/guide/components/intro-card";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Sketchpad } from "@/features/draw/components/sketchpad";
import { listDrawings } from "@/features/draw/server";
import { requireKidApp } from "@/features/kids/settings";

export const metadata = { title: "Sketchpad" };

async function Draw() {
  const { child } = await requireKidApp("draw");
  const drawings = await listDrawings(child);
  return (
    <>
      <div className="mx-auto w-full max-w-7xl"><IntroCard guide="draw" audience="child" storageId={child.id} /></div>
      <Sketchpad childName={child.display_name || child.first_name} initial={drawings} />
    </>
  );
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

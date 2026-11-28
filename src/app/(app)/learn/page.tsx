import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Learn" };

export default function LearnPage() {
  return (
    <>
      <PageHeader title="Learn" description="Chat with your AI tutor and study your own material." />
      <EmptyState
        icon={MessagesSquare}
        title="Tutor module not built yet"
        description="The Claude client and Voyage embeddings are configured in src/lib; the tutor chat will be built here."
      />
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { listChildren } from "@/features/children/queries";
import { requireParent } from "@/lib/auth/parent";

export type ChildSection = "progress" | "tests" | "videos" | "materials" | "apps";

const SECTIONS: Record<ChildSection, { title: string; emoji: string; description: string }> = {
  progress: { title: "Learning dashboard", emoji: "📊", description: "Time spent, questions asked, chapters, quizzes, water and exercise." },
  tests: { title: "Tests", emoji: "📝", description: "AI question papers to print, exam times and marked answers." },
  videos: { title: "Videos", emoji: "🎬", description: "Choose the videos your child can watch." },
  apps: { title: "Apps & limits", emoji: "🎛️", description: "Which apps your child sees, break reminders and game time." },
  materials: { title: "Study materials", emoji: "📄", description: "School notes, notebooks, worksheets and reference books for the AI to use." },
};

/**
 * A menu section for one child (dashboard, tests, videos). With one child it
 * goes straight to their page; with several it asks which child.
 */
export async function ChildSectionPicker({ section }: { section: ChildSection }) {
  const ctx = await requireParent();
  const children = await listChildren(ctx.supabase, ctx.family.id);
  if (children.length === 1) redirect(`/children/${children[0].id}/${section}`);
  const meta = SECTIONS[section];
  return (
    <>
      <PageHeader title={`${meta.emoji} ${meta.title}`} description={meta.description} />
      {children.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {children.map((child) => (
            <Link key={child.id} href={`/children/${child.id}/${section}`} className="group rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600">
              <Card className="transition-shadow group-hover:shadow-md">
                <CardContent className="flex items-center gap-3 p-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-2xl" aria-hidden>
                    {child.avatar_emoji ?? "🙂"}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{child.display_name || child.first_name}</p>
                    <p className="text-xs text-muted-foreground">{child.grade_id ? `Class ${child.grade_id}` : "No class set"}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState icon={Users} title="No children yet" description="Add a child first." action={<Link href="/children/new" className={buttonVariants()}>Add child</Link>} />
      )}
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ResetGuides } from "@/features/guide/components/reset-guides";
import { GUIDES } from "@/features/guide/content";

export const metadata: Metadata = { title: "Help & guide" };

/** What every part of the app does, for parents and for children. */
export default function HelpPage() {
  return (
    <>
      <PageHeader title="Help & guide" description="What each part of the app does for you and for your child, and how to use it." />
      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center gap-4 p-5 text-sm">
          <p className="flex-1">
            <b>Tours:</b> on your <Link href="/dashboard" className="font-medium text-brand-600 hover:underline">family page</Link> click <b>🧭 Take the tour</b>. In Kids mode, your child can tap <b>Show me around</b> on the home screen, and the <b>ⓘ</b> on any tile.
          </p>
          <ResetGuides />
        </CardContent>
      </Card>
      <div className="flex flex-col gap-4">
        {GUIDES.map((g) => (
          <Card key={g.key} id={g.key}>
            <CardContent className="p-5">
              <h2 className="text-lg font-semibold">
                {g.emoji} {g.title}
              </h2>
              <p className="text-sm text-muted-foreground">{g.short}</p>
              <div className={`mt-4 grid gap-5 ${g.child.what ? "md:grid-cols-2" : ""}`}>
                <section>
                  <h3 className="mb-1 text-sm font-semibold">For you (parent)</h3>
                  <p className="text-sm">{g.parent.what}</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                    {g.parent.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </section>
                {g.child.what ? (
                  <section className="rounded-xl bg-indigo-50/70 p-4 dark:bg-indigo-950/30">
                    <h3 className="mb-1 text-sm font-semibold">What your child sees</h3>
                    <p className="text-sm">{g.child.what}</p>
                    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                      {g.child.steps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  </section>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

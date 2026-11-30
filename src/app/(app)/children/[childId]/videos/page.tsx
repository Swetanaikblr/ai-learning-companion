import { IntroCard } from "@/features/guide/components/intro-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Film } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { listStudyChapters } from "@/features/study/server";
import { VideoFinder } from "@/features/videos/components/video-finder";
import { VideoLibrary } from "@/features/videos/components/video-library";
import { VideoUpload } from "@/features/videos/components/video-upload";
import { isYouTubeSearchConfigured, listLibrary } from "@/features/videos/server";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Videos" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Videos({ params }: PageProps<"/children/[childId]/videos">) {
  const [{ childId }, ctx] = await Promise.all([params, requireParent()]);
  const { data: child } = UUID.test(childId) ? await ctx.supabase.from("child_profiles").select("*").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle() : { data: null };
  if (!child) return <EmptyState icon={Film} title="Child not found" description="This profile isn't part of your family." />;
  const name = child.display_name || child.first_name;
  const [{ videos }, subjects] = await Promise.all([listLibrary(ctx, child.id), listStudyChapters(child).catch(() => [])]);
  // A few topic ideas from the child's own chapters.
  const suggestions = subjects.flatMap((s) => s.chapters.slice(0, 3).map((c) => `${c.title} class ${child.grade_id ?? ""} ${s.name}`.replace(/\s+/g, " ").trim())).slice(0, 6);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{name}&apos;s videos</h1>
        <p className="text-sm text-muted-foreground">Choose exactly what {name} can watch. Only ticked videos appear on the Watch screen in Kids mode.</p>
      </div>
      <IntroCard guide="videos" audience="parent" />

      <Card>
        <CardHeader>
          <CardTitle>Add from YouTube</CardTitle>
          <CardDescription>Paste a YouTube link, or type a topic to see matching videos (safe search on). Tick the ones you like and add them.</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <VideoFinder childId={child.id} childName={name} suggestions={suggestions} searchReady={isYouTubeSearchConfigured()} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Upload your own video</CardTitle>
          <CardDescription>A video from your computer or phone, for example one you recorded. It stays private to your family.</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <VideoUpload childId={child.id} childName={name} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>On {name}&apos;s Watch screen</CardTitle>
          <CardDescription>Tick to show, untick to hide. Class videos come from the content library for Class {child.grade_id}.</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <VideoLibrary key={videos.map((v) => `${v.key}:${v.visible}`).join("|")} childId={child.id} childName={name} videos={videos} />
        </CardContent>
      </Card>
    </div>
  );
}

export default function VideosPage(props: PageProps<"/children/[childId]/videos">) {
  return (
    <>
      <Suspense>
        <Back {...props} />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <Videos {...props} />
      </Suspense>
    </>
  );
}

async function Back({ params }: PageProps<"/children/[childId]/videos">) {
  const { childId } = await params;
  return (
    <Link href={`/children/${childId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Back to profile
    </Link>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Lock } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { exitKidsMode } from "@/features/kids/actions";
import { ProfilePicker } from "@/features/kids/components/profile-picker";
import { getKidSession, getKidsDevice, listKidsForDevice } from "@/features/kids/session";

async function KidsEntry() {
  if (await getKidSession()) redirect("/kids/home");

  const device = await getKidsDevice();
  if (!device) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-5 text-center">
        <span className="text-6xl" aria-hidden>🔒</span>
        <h1 className="text-3xl font-bold">Kids mode isn&apos;t set up here yet</h1>
        <p className="text-slate-600 dark:text-slate-300">
          Ask a parent to log in on this device and tap <strong>Open Kids mode</strong> on their dashboard.
        </p>
        <Link href="/login" className={buttonVariants({ size: "lg" })}>
          Parent login
        </Link>
      </div>
    );
  }

  const { familyName, kids } = await listKidsForDevice(device.family_id);
  return (
    <div className="flex w-full flex-col items-center gap-10">
      <p className="rounded-full bg-white/70 px-4 py-1 text-sm font-medium shadow-sm dark:bg-slate-800/70">{familyName}</p>
      {kids.length ? (
        <ProfilePicker kids={kids} />
      ) : (
        <p className="text-lg">No profiles yet. Ask a parent to add you!</p>
      )}
    </div>
  );
}

export default function KidsPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-between px-4 py-10">
      <div className="flex flex-1 items-center">
        <Suspense fallback={<Spinner className="h-8 w-8" />}>
          <KidsEntry />
        </Suspense>
      </div>
      <form action={exitKidsMode}>
        <button type="submit" className="mt-10 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-white/60 dark:hover:bg-slate-800">
          <Lock className="h-3.5 w-3.5" /> Parent: exit Kids mode
        </button>
      </form>
    </main>
  );
}

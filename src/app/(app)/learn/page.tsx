import { redirect } from "next/navigation";

// "Learn" was a placeholder; the tutor lives in Kids mode. Old links go to the family page.
export default function LearnPage() {
  redirect("/dashboard");
}

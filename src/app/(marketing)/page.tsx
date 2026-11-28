import Link from "next/link";
import { BookOpenCheck, Brain, FileSearch, LineChart } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { siteConfig } from "@/config/site";

const features = [
  {
    icon: Brain,
    title: "Explains at your level",
    description: "Ask anything and get step-by-step explanations that adapt to what you already know.",
  },
  {
    icon: FileSearch,
    title: "Learns from your material",
    description: "Upload notes and readings; answers are grounded in your own documents.",
  },
  {
    icon: BookOpenCheck,
    title: "Practice that sticks",
    description: "Generate quizzes and flashcards from any topic to test your understanding.",
  },
  {
    icon: LineChart,
    title: "See your progress",
    description: "Track topics studied and spot the gaps worth revisiting.",
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="py-20 sm:py-28">
        <Container className="flex flex-col items-center text-center">
          <Badge tone="brand">Early preview</Badge>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
            Your personal AI tutor, <span className="text-brand-600">always ready</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-muted-foreground">{siteConfig.description}</p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link href="/signup" className={buttonVariants({ size: "lg" })}>
              Create a parent account
            </Link>
            <Link href="#features" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              See features
            </Link>
          </div>
        </Container>
      </section>

      <section id="features" className="scroll-mt-16 border-t border-border bg-surface py-20">
        <Container>
          <h2 className="text-center text-3xl font-semibold tracking-tight">Everything you need to study smarter</h2>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((feature) => (
              <Card key={feature.title} className="bg-background">
                <CardContent>
                  <feature.icon className="h-6 w-6 text-brand-600" aria-hidden />
                  <h3 className="mt-4 font-semibold">{feature.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{feature.description}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </Container>
      </section>
    </>
  );
}

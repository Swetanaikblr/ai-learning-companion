"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Catalog } from "../queries";

export interface SearchFormValues {
  grade: number;
  subject?: string;
  chapter?: string;
  topic?: string;
  q?: string;
  mode?: "hybrid" | "keyword";
}

/** Grade → subject → chapter → topic pickers that submit as a normal GET form. */
export function SearchForm({ catalog, initial, vectorsAvailable }: { catalog: Catalog; initial: SearchFormValues; vectorsAvailable: boolean }) {
  const [grade, setGrade] = useState(initial.grade);
  const [subject, setSubject] = useState(initial.subject ?? "");
  const [chapter, setChapter] = useState(initial.chapter ?? "");

  const subjects = useMemo(() => catalog.subjects.filter((s) => s.grade_id === grade), [catalog, grade]);
  const chapters = useMemo(() => catalog.chapters.filter((c) => c.subject_id === subject), [catalog, subject]);
  const topics = useMemo(() => catalog.topics.filter((t) => t.chapter_id === chapter), [catalog, chapter]);

  return (
    <form method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" role="search">
      <Field label="Grade (required)" htmlFor="grade">
        <Select
          id="grade"
          name="grade"
          value={grade}
          onChange={(e) => {
            setGrade(Number(e.target.value));
            setSubject("");
            setChapter("");
          }}
        >
          {catalog.grades.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Subject" htmlFor="subject">
        <Select
          id="subject"
          name="subject"
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
            setChapter("");
          }}
        >
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Chapter" htmlFor="chapter">
        <Select id="chapter" name="chapter" value={chapter} onChange={(e) => setChapter(e.target.value)} disabled={!subject}>
          <option value="">All chapters</option>
          {chapters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.chapter_number}. {c.title}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Topic" htmlFor="topic">
        <Select id="topic" name="topic" defaultValue={initial.topic ?? ""} key={chapter} disabled={!chapter}>
          <option value="">All topics</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.topic_number}. {t.title}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Question or keywords"
        htmlFor="q"
        hint={chapter ? "Leave empty to see the chapter's exact content in reading order." : undefined}
        className="sm:col-span-2 lg:col-span-3"
      >
        <Input id="q" name="q" defaultValue={initial.q ?? ""} placeholder="e.g. How do plants make their food?" maxLength={500} />
      </Field>
      <Field label="Search mode" htmlFor="mode">
        <Select id="mode" name="mode" defaultValue={vectorsAvailable ? (initial.mode ?? "hybrid") : "keyword"}>
          <option value="hybrid" disabled={!vectorsAvailable}>
            Semantic + keyword{vectorsAvailable ? "" : " (needs VOYAGE_API_KEY)"}
          </option>
          <option value="keyword">Keyword only</option>
        </Select>
      </Field>
      <div className="sm:col-span-2 lg:col-span-4">
        <Button type="submit">
          <Search className="h-4 w-4" /> Search
        </Button>
      </div>
    </form>
  );
}

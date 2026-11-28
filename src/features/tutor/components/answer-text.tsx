import { Fragment, type ReactNode } from "react";

/**
 * Renders the tutor's simple Markdown (paragraphs, lists, **bold**) and turns
 * [n] citations into small badges. Builds React elements only, never raw HTML.
 */
export function AnswerText({ text, onCite }: { text: string; onCite?: (n: number) => void }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <div className="flex flex-col gap-3 leading-relaxed">
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (!lines.length) return null;
        const bullet = lines.every((l) => /^\s*[-*•]\s+/.test(l));
        const numbered = lines.every((l) => /^\s*\d+[.)]\s+/.test(l));
        if (bullet || numbered) {
          const items = lines.map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""));
          const List = numbered ? "ol" : "ul";
          return (
            <List key={i} className={`flex flex-col gap-1 pl-5 ${numbered ? "list-decimal" : "list-disc"}`}>
              {items.map((item, j) => (
                <li key={j}>{inline(item, onCite)}</li>
              ))}
            </List>
          );
        }
        const heading = lines.length === 1 && /^#{1,4}\s+/.test(lines[0]);
        if (heading) return <p key={i} className="font-bold">{inline(lines[0].replace(/^#{1,4}\s+/, ""), onCite)}</p>;
        return (
          <p key={i}>
            {lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 ? <br /> : null}
                {inline(line.replace(/^#{1,4}\s+/, ""), onCite)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function inline(text: string, onCite?: (n: number) => void): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\[\d{1,2}\])/g);
  return parts.map((part, i) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (bold) return <strong key={i}>{bold[1]}</strong>;
    const cite = /^\[(\d{1,2})\]$/.exec(part);
    if (cite) {
      const n = Number(cite[1]);
      return (
        <button
          key={i}
          type="button"
          onClick={() => onCite?.(n)}
          className="mx-0.5 inline-flex h-5 min-w-5 -translate-y-0.5 items-center justify-center rounded-full bg-sky-100 px-1.5 align-middle text-[11px] font-bold text-sky-800 hover:bg-sky-200"
          aria-label={`Book source ${n}`}
        >
          {n}
        </button>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

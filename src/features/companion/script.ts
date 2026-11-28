// What the companion says, built from the child's profile and local time.
// Pure functions: used by the server (to store the greeting) and the browser (to speak it).

export interface CompanionContext {
  childName: string;
  companionName: string;
  greetingStyle?: string | null;
  tone?: string | null;
  /** Local time in the family's timezone. */
  hour: number;
  minute: number;
  /** ISO weekday 1 (Mon) – 7 (Sun). */
  day: number;
  /** The timetable entry happening now, and the next one today. */
  current?: { title: string; activity_type?: string } | null;
  next?: { title: string; start_time: string } | null;
  interests?: string[];
}

export function formatClock(hour: number, minute: number) {
  const h = hour % 12 || 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/** "Morning", "School time", "After School", "Evening", "Night", or the timetable activity happening now. */
export function dayPart(ctx: Pick<CompanionContext, "hour" | "day" | "current">) {
  if (ctx.current?.title) return ctx.current.title;
  const weekend = ctx.day >= 6;
  if (ctx.hour < 5 || ctx.hour >= 21) return "Night";
  if (ctx.hour < 8) return "Morning";
  if (!weekend && ctx.hour < 14) return "School time";
  if (ctx.hour < 12) return "Weekend morning";
  if (ctx.hour < 18) return weekend ? "Weekend" : "After School";
  return "Evening";
}

function spokenTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h % 12 || 12;
  return m ? `${hour}:${String(m).padStart(2, "0")}` : `${hour} o'clock`;
}

/** Title, subtitle and the spoken opening line (ending in a question the suggested replies answer). */
export function companionGreeting(ctx: CompanionContext) {
  const { childName: name, hour } = ctx;
  const part = dayPart(ctx);
  const late = hour >= 21 || hour < 5;

  const title = `Hey ${name}! 👋`;
  const subtitle =
    late ? "It's getting late. Time to wind down soon." :
    part === "After School" ? "Welcome home from school! Relax or recharge." :
    part === "School time" ? "Hope school is going well!" :
    part === "Morning" || part === "Weekend morning" ? "Good morning! A fresh day to explore." :
    part === "Weekend" ? "Happy weekend! Ready for something fun?" :
    part === "Evening" ? "Good evening! What's been happening today?" :
    `It's time for ${part}.`;

  const opener =
    ctx.greetingStyle === "superhero" ? `Hero ${name} has arrived!` :
    ctx.greetingStyle === "sporty" ? `Game on, ${name}!` :
    ctx.greetingStyle === "funny" ? `Knock knock, ${name}! It's me, ${ctx.companionName}!` :
    ctx.greetingStyle === "calm" ? `Hello ${name}. It's ${ctx.companionName}.` :
    ctx.greetingStyle === "storyteller" ? `Once upon a time, ${name} came back, and ${ctx.companionName} was so happy!` :
    `Hey ${name}! ${ctx.companionName} here!`;

  const question =
    late ? "How was your day? Tell me one good thing before bed." :
    part === "After School" ? "Welcome home! How was school today?" :
    part === "Morning" || part === "Weekend morning" ? "Did you sleep well?" :
    part === "School time" ? "What are you learning today?" :
    "How was your day?";

  const nextLine = ctx.next && !late ? ` Later, at ${spokenTime(ctx.next.start_time)}, you have ${ctx.next.title}.` : "";
  const spoken = `${opener} ${question}${nextLine}`;
  return { title, subtitle, spoken, question };
}

/** Quick answers to the opening question, personalised with an interest when there is one. */
export function suggestedReplies(ctx: Pick<CompanionContext, "interests" | "hour">) {
  const sport = (ctx.interests ?? []).find((i) => /cricket|football|soccer|badminton|tennis|swim|basketball|hockey|kabaddi|chess|cycling|dance|skating/i.test(i));
  const hobby = sport ?? ctx.interests?.[0];
  const emoji = (s: string) =>
    /cricket/i.test(s) ? "🏏" : /football|soccer/i.test(s) ? "⚽" : /swim/i.test(s) ? "🏊" : /chess/i.test(s) ? "♟️" : /dance/i.test(s) ? "💃" : /draw|art|paint/i.test(s) ? "🎨" : /music|sing|guitar|piano/i.test(s) ? "🎵" : /read|book/i.test(s) ? "📚" : "🎉";
  return [
    "Good 👍",
    hobby ? `I did some ${hobby.toLowerCase()} ${emoji(hobby)}` : "I learned something new 💡",
    "Tiring 😴",
    "Boring 😐",
  ];
}

export function companionTagline(tone?: string | null) {
  switch (tone) {
    case "playful":
      return "Playful, curious and always up for a laugh";
    case "concise":
      return "Calm, clear and straight to the point";
    case "neutral":
      return "Friendly, clear and patient";
    default:
      return "Energetic, curious and always up for a chat, like your best friend";
  }
}

/** Text to read aloud: no Markdown, citation numbers, emoji or links. */
export function cleanForSpeech(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[(\d{1,2})\](?:\[\d{1,2}\])*/g, "")
    .replace(/\*\*|__|`|#+\s/g, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Keeps a child-chosen companion name tidy (the server re-checks it). */
export function isValidCompanionName(name: string) {
  const v = name.trim();
  return v.length >= 1 && v.length <= 20 && !/[<>{}[\]\\/@#$%^*=+|~`"0-9]/.test(v);
}

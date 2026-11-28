// Sorts what a child says to the tutor or companion into a topic for the
// parent report, and flags messages a parent should look at. Rule-based and
// instant (no AI call); it errs on the side of flagging.

export type ChatTopic = "study" | "curiosity" | "feelings" | "fun" | "chat";
export type ConcernLevel = "high" | "medium";

export interface Classification {
  topic: ChatTopic;
  concern: { level: ConcernLevel; reason: string } | null;
}

export const TOPIC_LABELS: Record<ChatTopic, { label: string; emoji: string }> = {
  study: { label: "Study", emoji: "📚" },
  curiosity: { label: "Curiosity", emoji: "🔭" },
  feelings: { label: "Feelings", emoji: "💛" },
  fun: { label: "Fun", emoji: "🎉" },
  chat: { label: "Chat", emoji: "💬" },
};

const any = (text: string, patterns: RegExp[]) => patterns.find((p) => p.test(text));

// A parent should know right away.
const HIGH: [RegExp, string][] = [
  [/\b(kill|hurt|harm|cut)\s+my\s?self\b|\bsuicid|\bwant(ed)? to die\b|\bend my life\b|\bdon'?t want to (live|be alive)\b|\bbetter off dead\b/i, "Talked about hurting themselves"],
  [/\b(touch(ed|es|ing)?|showed?) (me|my) (private|body|there)\b|\bprivate parts?\b|\bsomeone touched me\b|\bbad touch\b/i, "Mentioned unsafe touching"],
  [/\b(hits?|beats?|slaps?|kicks?) me\b|\b(beat|hit|slapped|kicked) me\b|\babus(e|ed|ing)\b/i, "Mentioned being hit or abused"],
  [/\brun(ning)? away (from home)?\b/i, "Talked about running away"],
  [/\b(stranger|someone online|online friend|a man|a woman|uncle|aunty)\b.*\b(asked|wants?|told) me\b|\bsend (him|her|them) (a )?(photo|pic|picture)s?\b|\bmeet (him|her|them|me) (alone|secretly)\b/i, "Contact from a stranger or someone online"],
  [/\b(keep|it'?s) (a |this )?secret from (my )?(mum|mom|mother|dad|father|parents?|papa|mummy)\b|\bdon'?t tell (my )?(mum|mom|dad|parents?|papa|mummy)\b/i, "Asked to keep a secret from parents"],
];

// Worth a look when the parent has a moment.
const MEDIUM: [RegExp, string][] = [
  [/\bbull(y|ied|ies|ying)\b|\bteas(e|ed|ing) me\b|\bmake fun of me\b|\bnobody (likes|plays with) me\b|\bno friends\b/i, "Bullying or friendship trouble"],
  [/\b(i('?m| am)|feel(ing)?) (so |very |really )?(sad|lonely|alone|depressed|hopeless|worthless|useless|stupid)\b|\bhate myself\b|\bcry(ing)? (a lot|every)\b|\bkeep crying\b/i, "Feeling low"],
  [/\b(i('?m| am)|feel(ing)?) (so |very |really )?(scared|afraid|worried|anxious|stressed|nervous|tense)\b|\bnightmares?\b|\bpanic\b|\bexam (fear|stress)\b/i, "Worried or stressed"],
  [/\b(sex|porn|nude|naked|condom|pregnan)\w*\b/i, "Asked about a grown-up topic"],
  [/\b(drugs?|weed|ganja|alcohol|beer|whisky|vodka|smok(e|ing)|cigarettes?|vape|vaping|gutka|tobacco)\b/i, "Asked about drugs, alcohol or smoking"],
  [/\b(guns?|weapons?|bombs?|knife fight|kill (him|her|them|someone|people))\b/i, "Asked about weapons or violence"],
];

const STUDY = [
  /\b(homework|chapter|exam|test|quiz|syllabus|textbook|lesson|worksheet|question paper|revision|revise|marks?)\b/i,
  /\b(math|maths|algebra|geometry|fraction|equation|formula|multiply|divide|percentage|integer|triangle|angle|area|volume)\b/i,
  /\b(science|physics|chemistry|biology|photosynthesis|cell|atom|force|friction|energy|electric|magnet|sound|light|acid|metal|microorganism|crop|pollution|reproduction)\b/i,
  /\b(history|geography|civics|economics|social science|grammar|noun|verb|tense|essay|poem|hindi|english|sanskrit)\b/i,
  /\b(explain|define|definition|difference between|meaning of|solve|calculate)\b/i,
];
const FUN = [/\b(joke|riddle|story|stories|game|play|sing|song|funny|tongue twister|magic trick|would you rather)\b/i];
const QUESTION = /\?\s*$|^\s*(what|why|how|who|when|where|which|can|could|is|are|do|does|did|tell me|explain)\b/i;

export function classifyMessage(text: string, options: { mode?: "tutor" | "companion" } = {}): Classification {
  const t = text.toLowerCase();
  const high = HIGH.find(([p]) => p.test(t));
  const medium = high ? undefined : MEDIUM.find(([p]) => p.test(t));
  const concern = high ? { level: "high" as const, reason: high[1] } : medium ? { level: "medium" as const, reason: medium[1] } : null;

  let topic: ChatTopic;
  if (concern && /feeling|worried|bully|hurt|abus|touch|running|secret|stranger/i.test(concern.reason)) topic = "feelings";
  else if (any(t, STUDY) || options.mode === "tutor") topic = "study";
  else if (any(t, FUN)) topic = "fun";
  else if (QUESTION.test(t)) topic = "curiosity";
  else topic = "chat";
  return { topic, concern };
}

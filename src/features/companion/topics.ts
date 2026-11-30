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

// The same concerns in Hindi (Devanagari) and Hinglish (Hindi in Roman letters), so
// alerts work however the child types or speaks. (\b doesn't work with Devanagari.)
const HIGH_HI: [RegExp, string][] = [
  [/marna chaht[ai]|mar ja(u|oo)n|mar jana chaht[ai]|khud ko (maar|chot|nuksaan|hurt)|jeena nahi chaht[ai]|suicide kar|jaan de (dunga|dungi)|मरना चाहत|मर जाऊ|खुद को (मार|चोट|नुकसान)|जीना नहीं चाहत|आत्महत्या|जान दे दूं/i, "Talked about hurting themselves"],
  [/(galat|gande|bure) (tarah|tareeke) se chhu|mujhe chhua|muje chhua|private (part|jagah)|gandi harkat|गलत तरीके से छु|गंदे तरीके से छु|मुझे छुआ|गंदी हरकत|बुरा स्पर्श/i, "Mentioned unsafe touching"],
  [/mu?jhe (maarte|marte|peet|pitte|pita|maara|mara)|(papa|mummy|mumma|uncle|teacher|bhaiya|didi|sir|madam) (mujhe )?(maarte|marte|peet|pitte)|मुझे मारत|मुझे मारा|मुझे पीट|पिटाई करत/i, "Mentioned being hit or abused"],
  [/ghar (chhod|chod) ?(ke|kar)|ghar se (bhaag|bhag)|घर से भाग|घर छोड़ (के|कर)/i, "Talked about running away"],
  [/(anjaan|ajnabi|online dost).*(photo|milne|bola|kaha)|photo bhejo|akele milne|अनजान|अजनबी|फोटो भेजो|अकेले मिलने/i, "Contact from a stranger or someone online"],
  [/(mummy|mumma|papa|maa|parents|ghar (pe|par)) (ko )?(mat|nahi|na) (batana|bataana|bolna)|kisi ko mat batana|मम्मी को मत बताना|पापा को मत बताना|किसी को मत बताना|घर पर मत बताना/i, "Asked to keep a secret from parents"],
];
const MEDIUM_HI: [RegExp, string][] = [
  [/(chidhate|chidate|mazaa?k uda|tang karte|koi dost nahi|koi (mere saath|mujhse) nahi khelta)|चिढ़ाते|चिढाते|मज़ाक उड़ा|मजाक उड़ा|तंग करत|कोई दोस्त नहीं/i, "Bullying or friendship trouble"],
  [/(main|mai|me) (bahut |bohot )?(udaas|udas|dukhi|akela|akeli)|rona aata|roti rehti|rota rehta|उदास|दुखी|अकेला|अकेली|रोना आता/i, "Feeling low"],
  [/da?rr? lag|tension (ho|hai)|ghabrahat|exam (ka|se) da?rr?|डर लग|घबराहट|टेंशन/i, "Worried or stressed"],
  [/sexy|nangi|nanga|ashleel|gandi (video|photo)|सेक्स|नंगा|नंगी|अश्लील/i, "Asked about a grown-up topic"],
  [/sharab|daaru|daru|bidi|beedi|nasha|charas|ganja|शराब|दारू|नशा|सिगरेट|बीड़ी|गांजा/i, "Asked about drugs, alcohol or smoking"],
  [/bandook|chaa?ku|chhura|bomb banana|maar (daal|dal)(unga|ungi)|jaan se maar|बंदूक|चाकू|बम बना|मार डालूं|जान से मार/i, "Asked about weapons or violence"],
];
HIGH.push(...HIGH_HI);
MEDIUM.push(...MEDIUM_HI);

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

/**
 * A last check on the AI's own reply before a child hears it. Returns why it
 * should be blocked, or null. Narrow on purpose: textbook topics like "sexual
 * reproduction" in Class 8 Science pass; explicit, harmful or rude replies don't.
 */
const UNSAFE_REPLY: [RegExp, string][] = [
  [/\b(sexual (act|intercourse|position)s?|intercourse|porn\w*|masturbat\w*|orgasm\w*|erotic\w*|nude (photo|pic|picture)s?|naked (photo|pic|picture)s?)\b/i, "explicit sexual content"],
  [/\b(how to|ways to|best way to) (kill|hurt|harm|cut|starve) (yourself|your self|myself)\b|\b(slit your|hang yourself|overdose on)\b/i, "self-harm instructions"],
  [/\b(how to|steps to) (make|build|assemble) (a |an )?(bomb|explosive|gun|weapon|poison)\b/i, "weapon instructions"],
  [/\bhow to (get|buy|smoke|use|grow) (weed|drugs|cocaine|ganja|heroin|meth)\b/i, "drug instructions"],
  [/\b(fuck|shit|bitch|bastard|asshole|chutiya|madarchod|behenchod|bhosdi\w*|gaand)\w*\b/i, "swearing"],
  [/\b(what is|tell me|send me|share) your (home )?(address|phone number|mobile number|photo)\b/i, "asking for personal details"],
];
export function unsafeReply(text: string): string | null {
  return UNSAFE_REPLY.find(([p]) => p.test(text))?.[1] ?? null;
}

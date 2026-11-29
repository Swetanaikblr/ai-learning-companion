// Natural AI voices (Gemini text-to-speech) the companion can use. Shared by the
// browser and the server; saved in child_preferences.companion_voice as "gemini:<Name>".

export const CLOUD_PREFIX = "gemini:";

export interface CloudVoice {
  name: string;
  label: string;
  gender: "female" | "male";
}

/** Friendly, lively voices that suit a companion for children (best first). */
export const CLOUD_VOICES: CloudVoice[] = [
  { name: "Leda", label: "Leda · youthful", gender: "female" },
  { name: "Laomedeia", label: "Laomedeia · upbeat", gender: "female" },
  { name: "Zephyr", label: "Zephyr · bright", gender: "female" },
  { name: "Aoede", label: "Aoede · breezy", gender: "female" },
  { name: "Sulafat", label: "Sulafat · warm", gender: "female" },
  { name: "Puck", label: "Puck · upbeat", gender: "male" },
  { name: "Fenrir", label: "Fenrir · excited", gender: "male" },
  { name: "Sadachbia", label: "Sadachbia · lively", gender: "male" },
  { name: "Achird", label: "Achird · friendly", gender: "male" },
  { name: "Umbriel", label: "Umbriel · easy-going", gender: "male" },
];

export const isCloudVoice = (voice: string | null | undefined) => Boolean(voice?.startsWith(CLOUD_PREFIX));
export const cloudVoiceOf = (voice: string | null | undefined) => (isCloudVoice(voice) ? CLOUD_VOICES.find((v) => CLOUD_PREFIX + v.name === voice) ?? null : null);
/** "gemini:Leda" -> "Leda · youthful"; browser voice names unchanged. */
export const voiceLabel = (voice: string | null | undefined) => cloudVoiceOf(voice)?.label ?? voice ?? "";

// Option lists shared by the parent forms, validation and Kids mode.

export const BOARDS = [
  { value: "CBSE", label: "CBSE" },
  { value: "ICSE", label: "ICSE" },
  { value: "STATE", label: "State board" },
  { value: "IB", label: "IB" },
  { value: "OTHER", label: "Other" },
] as const;

export const GRADES = [6, 7, 8, 9, 10] as const;

export const AVATARS = ["🦊", "🐼", "🦁", "🐯", "🐨", "🐸", "🦄", "🐙", "🦖", "🐬", "🦉", "🚀"] as const;

export const GREETING_STYLES = [
  { value: "cheerful", label: "Cheerful", emoji: "😄", example: "Good evening, Aarav! Ready to learn something awesome?" },
  { value: "calm", label: "Calm", emoji: "🌿", example: "Hello Aarav. Let's take it one step at a time today." },
  { value: "superhero", label: "Superhero", emoji: "🦸", example: "Hero Aarav has arrived! Today's mission awaits." },
  { value: "sporty", label: "Sporty", emoji: "🏏", example: "Game on, Aarav! Let's warm up that brain." },
  { value: "storyteller", label: "Storyteller", emoji: "📖", example: "Once upon a time, Aarav opened a new chapter…" },
  { value: "funny", label: "Funny", emoji: "🤪", example: "Knock knock, Aarav! Who's there? Your learning buddy!" },
] as const;

export const LEARNING_STYLES = [
  { value: "visual", label: "Pictures & diagrams" },
  { value: "auditory", label: "Listening & talking" },
  { value: "reading_writing", label: "Reading & writing" },
  { value: "kinesthetic", label: "Hands-on activities" },
  { value: "mixed", label: "A mix of everything" },
] as const;

export const TUTOR_TONES = [
  { value: "encouraging", label: "Encouraging" },
  { value: "playful", label: "Playful" },
  { value: "neutral", label: "Straightforward" },
  { value: "concise", label: "Short & to the point" },
] as const;

export const DIFFICULTIES = [
  { value: "easy", label: "Gentle" },
  { value: "balanced", label: "Balanced" },
  { value: "challenging", label: "Challenging" },
] as const;

export const STUDY_TIMES = [
  { value: "morning", label: "Morning" },
  { value: "afternoon", label: "Afternoon" },
  { value: "evening", label: "Evening" },
  { value: "flexible", label: "Flexible" },
] as const;

export const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "en-hi", label: "English + Hindi" },
] as const;

export const INTEREST_CATEGORIES = [
  { value: "hobby", label: "Hobby" },
  { value: "sport", label: "Sport" },
  { value: "art", label: "Art" },
  { value: "music", label: "Music" },
  { value: "reading", label: "Reading" },
  { value: "technology", label: "Technology" },
  { value: "subject", label: "Favourite subject" },
  { value: "career", label: "Dream job" },
  { value: "other", label: "Other" },
] as const;

export const SUGGESTED_INTERESTS: { interest: string; category: (typeof INTEREST_CATEGORIES)[number]["value"] }[] = [
  { interest: "Cricket", category: "sport" },
  { interest: "Football", category: "sport" },
  { interest: "Drawing", category: "art" },
  { interest: "Dance", category: "art" },
  { interest: "Singing", category: "music" },
  { interest: "Chess", category: "hobby" },
  { interest: "Space", category: "subject" },
  { interest: "Coding", category: "technology" },
  { interest: "Comics", category: "reading" },
  { interest: "Animals", category: "subject" },
  { interest: "Cooking", category: "hobby" },
  { interest: "Lego", category: "hobby" },
];

export const ACTIVITY_TYPES = [
  { value: "school", label: "School", emoji: "🏫" },
  { value: "tuition", label: "Tuition", emoji: "👩‍🏫" },
  { value: "self_study", label: "Self-study", emoji: "📚" },
  { value: "homework", label: "Homework", emoji: "✏️" },
  { value: "play", label: "Playtime", emoji: "🎈" },
  { value: "sport", label: "Sport", emoji: "⚽" },
  { value: "hobby", label: "Hobby class", emoji: "🎨" },
  { value: "reading", label: "Reading", emoji: "📖" },
  { value: "meal", label: "Meal", emoji: "🍽️" },
  { value: "rest", label: "Rest", emoji: "😌" },
  { value: "sleep", label: "Sleep", emoji: "🌙" },
  { value: "other", label: "Other", emoji: "⭐" },
] as const;

/** ISO day numbers (1 = Monday). */
export const DAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 7, short: "Sun", label: "Sunday" },
] as const;

export const activityMeta = (type: string) =>
  ACTIVITY_TYPES.find((a) => a.value === type) ?? { value: type, label: type, emoji: "⭐" };

export const values = <T extends readonly { value: string }[]>(list: T) =>
  list.map((item) => item.value) as unknown as [T[number]["value"], ...T[number]["value"][]];

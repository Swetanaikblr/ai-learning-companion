// The apps on the Kids home screen. Parents can switch any of them off
// (child_preferences.disabled_apps); switched-off apps are hidden and blocked.

export const KID_APPS = [
  { key: "study", title: "Study", hint: "Read & learn a chapter", emoji: "📚", href: "/kids/study", tone: "from-sky-50 to-indigo-50 border-indigo-100" },
  { key: "practice", title: "Practice", hint: "Answer questions from your notes", emoji: "🎤", href: "/kids/practice", tone: "from-emerald-50 to-lime-50 border-emerald-100" },
  { key: "quiz", title: "Quiz", hint: "Test what you learned", emoji: "❓", href: "/kids/quiz", tone: "from-violet-50 to-purple-50 border-violet-100" },
  { key: "tests", title: "Tests", hint: "Exams from Mum & Dad", emoji: "📝", href: "/kids/tests", tone: "from-amber-50 to-yellow-50 border-amber-100" },
  { key: "homework", title: "Homework help", hint: "Hints from your own books", emoji: "💡", href: "/kids/tutor?mode=study", tone: "from-amber-50 to-orange-50 border-amber-100" },
  { key: "draw", title: "Draw", hint: "Freehand sketchpad", emoji: "🎨", href: "/kids/draw", tone: "from-violet-50 to-fuchsia-50 border-violet-100" },
  { key: "watch", title: "Watch", hint: "Approved videos", emoji: "▶️", href: "/kids/watch", tone: "from-rose-50 to-pink-50 border-rose-100" },
  { key: "move", title: "Move", hint: "5-min stretch break", emoji: "🤸", href: "/kids/move", tone: "from-emerald-50 to-teal-50 border-emerald-100" },
  { key: "game", title: "Games", hint: "Memory match", emoji: "🎮", href: "/kids/game", tone: "from-cyan-50 to-sky-50 border-cyan-100" },
] as const;

export type KidAppKey = (typeof KID_APPS)[number]["key"];
export const KID_APP_KEYS = KID_APPS.map((a) => a.key) as KidAppKey[];

export const visibleApps = (disabled: readonly string[] | null | undefined) => KID_APPS.filter((a) => !(disabled ?? []).includes(a.key));

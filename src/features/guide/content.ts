// What each part of the app does, in plain words: for the child (simple,
// friendly) and for the parent (what it does and what they can control).
// Used by the "What happens here" cards, the ⓘ tooltips, the tours and the
// Help page, so the explanations stay the same everywhere.

export interface Guide {
  key: string;
  title: string;
  emoji: string;
  /** One line for tooltips. */
  short: string;
  child: { what: string; steps: string[] };
  parent: { what: string; steps: string[] };
}

export const GUIDES: Guide[] = [
  {
    key: "echo",
    title: "Echo, your AI friend",
    emoji: "🤖",
    short: "Talk or type to your AI friend about anything.",
    child: {
      what: "Echo is your friend in the app. Ask anything, chat about your day, or ask for help with a chapter. Echo answers in a friendly voice.",
      steps: ["Tap Start Live Audio Session and just talk, or type in the box.", "Echo listens, then answers out loud, one small bit at a time.", "Some topics aren't for kids. Echo will say so and suggest asking a grown-up."],
    },
    parent: {
      what: "A voice companion that chats about anything suitable for a child and nudges towards learning. Unsuitable topics are politely refused, worries get a caring answer, and serious worries alert you.",
      steps: ["Set Echo's voice (female or male) in the child's profile.", "Read what your child asked in the Learning dashboard's chat report.", "Alerts for worrying messages appear in your notifications."],
    },
  },
  {
    key: "study",
    title: "Study",
    emoji: "📚",
    short: "Read a chapter from your textbook with Echo.",
    child: {
      what: "Open a chapter from your own textbook. Echo can read it aloud, explain it page by page, or listen while you read and then check if you understood.",
      steps: ["Pick a chapter.", "Choose: Read it aloud, Explain step by step, or I'll read it myself.", "After a page, explain it back in your own words. Echo checks and cheers you on.", "Water breaks pop up after a while. Drink and come back!"],
    },
    parent: {
      what: "Guided study sessions on the child's own NCERT textbook, using your school notes for that chapter too. Water breaks follow the interval you set.",
      steps: ["Textbooks are added by the admin for each class.", "Add your school's notes in Study materials so Echo explains the teacher's way.", "See pages studied and understanding scores on the Learning dashboard."],
    },
  },
  {
    key: "practice",
    title: "Practice",
    emoji: "🎤",
    short: "Answer questions from your notes out loud, like an oral test.",
    child: {
      what: "Echo asks questions from your teacher's notes, like an oral test. You answer out loud (or type), and Echo checks if it matches your notes.",
      steps: ["Pick some notes, or tap Practise all of a subject or test.", "Listen to the question, then tap Tap to answer and speak.", "Green means right, yellow means almost, red means let's learn it. You get one more try.", "See your score at the end."],
    },
    parent: {
      what: "Oral practice from the notes you upload. The AI finds the questions and answers in the notes and checks your child's spoken answers against the teacher's wording.",
      steps: ["Upload school notes or a notebook photo in Study materials.", "Questions are found automatically (\"🎤 12 practice questions\").", "See every answer and score in the Learning dashboard's Oral practice card."],
    },
  },
  {
    key: "quiz",
    title: "Quiz",
    emoji: "❓",
    short: "A quick quiz on a chapter you studied.",
    child: {
      what: "A fresh quiz on a chapter, made from your book. Some questions are multiple choice, some are true or false, and some you answer in a few words.",
      steps: ["Pick a chapter (the ones you studied are at the top).", "Choose 5 or 10 questions.", "Answer each one and see straight away if you got it right."],
    },
    parent: {
      what: "Auto-made quizzes from the textbook, focused on pages your child studied. Scores appear per chapter on the Learning dashboard.",
      steps: ["Nothing to set up.", "Check the Quizzes tile and the Chapters table on the Learning dashboard."],
    },
  },
  {
    key: "tests",
    title: "Tests",
    emoji: "📝",
    short: "Exams your grown-up sets, on paper, marked by the AI.",
    child: {
      what: "Real exams on paper. At the test time an alarm rings, your grown-up gives you the paper, and a timer starts. Afterwards you photograph your answers and the AI marks them.",
      steps: ["When the alarm rings, get the printed paper.", "Tap Start the timer and write your answers.", "When time is up, take photos of every page within 5 minutes.", "If a word is hard to read, the AI asks you what it says. Then you get your marks."],
    },
    parent: {
      what: "The AI writes a school-style question paper from the chapters you choose, with an answer key. You print it, schedule the exam, and the AI reads and marks your child's handwriting.",
      steps: ["Tests, then New test: choose subject, chapters, marks and time (and your study materials, if you like).", "Download and print the question paper (keep the answer key).", "Tick I have printed, set the date and time, and click Schedule exam.", "After the exam, see the photos, answers and marks. Click a mark to change it."],
    },
  },
  {
    key: "homework",
    title: "Homework help",
    emoji: "💡",
    short: "Stuck on homework? Get hints from your own books.",
    child: {
      what: "Type the homework question you're stuck on. Echo gives hints one step at a time so you solve it yourself, and shows which page of your book it's on.",
      steps: ["Type your question.", "Read the hint and try the next step.", "Tap a numbered source to see where it came from in your book or notes.", "Your past chats are on the left."],
    },
    parent: {
      what: "A study chat that answers from the child's own textbooks and your study materials, with sources, and gives hints rather than ready answers.",
      steps: ["Upload notes in Study materials so answers match the teacher's way.", "Read the chats in the Learning dashboard's chat report."],
    },
  },
  {
    key: "draw",
    title: "Draw",
    emoji: "🎨",
    short: "A sketchpad with brushes, shapes, colours and stickers.",
    child: {
      what: "A drawing pad with pencils, brushes, a paint bucket, shapes, text and stickers. Save your drawings to your gallery.",
      steps: ["Pick a tool on the left and a colour at the top.", "Use Undo if you make a mistake.", "Name your drawing and tap Save. Open My gallery to keep drawing later."],
    },
    parent: {
      what: "A creative sketchpad. Saved drawings are private to your family and appear on the Learning dashboard.",
      steps: ["See the latest drawings in the Learning dashboard's Drawings card.", "Switch Draw off in Apps & limits if you prefer."],
    },
  },
  {
    key: "watch",
    title: "Watch",
    emoji: "▶️",
    short: "Videos your grown-up picked for you.",
    child: {
      what: "Only videos your grown-up picked, plus your class videos. They play right inside the app.",
      steps: ["Tap a video to play it.", "Close it with the X when you're done."],
    },
    parent: {
      what: "A safe video shelf. Only videos you tick are shown, played in YouTube's privacy mode without unrelated suggestions.",
      steps: ["Videos: paste a YouTube link or search a topic, then tick the videos to add.", "Upload your own videos too.", "Untick any video to hide it."],
    },
  },
  {
    key: "move",
    title: "Move",
    emoji: "🤸",
    short: "A 5-minute stretch break to do along with your buddy.",
    child: {
      what: "A short exercise break. Copy the moving buddy while Echo counts the reps.",
      steps: ["Tap Start.", "Copy each move: stretches, jumps and wrist rolls.", "Finish the routine for a big well done!"],
    },
    parent: {
      what: "Guided stretch breaks, including wrist exercises for screen time. Exercise time shows on the Learning dashboard.",
      steps: ["Set how often the exercise reminder pops up in Apps & limits."],
    },
  },
  {
    key: "game",
    title: "Games",
    emoji: "🎮",
    short: "Memory Match, for a set time each day.",
    child: {
      what: "Memory Match: flip two cards and find all the pairs. You can play for a while, then games rest and open again later.",
      steps: ["Pick Easy, Medium or Hard, and a theme.", "Tap Play, then flip cards to find pairs in as few moves as you can.", "Watch the game time left at the top."],
    },
    parent: {
      what: "A simple brain game with limits you set: play time, then a lock-out. The limit is enforced on the server, so refreshing doesn't give extra time.",
      steps: ["Set Play for and Then lock games for in Apps & limits.", "Use Unlock now if you want to give extra time."],
    },
  },
  {
    key: "dashboard",
    title: "Learning dashboard",
    emoji: "📊",
    short: "Time, subjects, questions, progress, water and play.",
    child: { what: "", steps: [] },
    parent: {
      what: "Everything your child did: time per app and subject, questions asked, chapters and understanding, quizzes, oral practice, water, exercise, hobbies, drawings and the chat report.",
      steps: ["Switch between Today, 7 days and 30 days.", "Read the Insights card first; it highlights what needs attention.", "Use Show as table under any chart for the exact numbers."],
    },
  },
  {
    key: "materials",
    title: "Study materials",
    emoji: "📄",
    short: "Your child's school notes, notebook and worksheets, for the AI to use.",
    child: { what: "", steps: [] },
    parent: {
      what: "Add your child's own material: school PDFs, notebook photos, worksheets and links. The AI reads them and uses them in Study, Homework help, Practice and tests.",
      steps: ["Choose the subject (and chapter if you know it).", "Drag in files or photos (all notebook pages together), or paste a Google Drive or Docs link.", "Use a group like \"Unit test 1\" to keep exam material together.", "Wait for \"AI can use it\". Sites that need a sign-in, like Scribd, can't be read."],
    },
  },
  {
    key: "videos",
    title: "Videos",
    emoji: "🎬",
    short: "Choose exactly what your child can watch.",
    child: { what: "", steps: [] },
    parent: {
      what: "Choose the videos your child can watch: search YouTube by topic, paste a link, or upload your own. Only ticked videos appear on the child's Watch screen.",
      steps: ["Type a topic (searches are aimed at your child's class) or paste a link.", "Tick the videos you like and add them.", "Untick any video to hide it."],
    },
  },
  {
    key: "apps",
    title: "Apps & limits",
    emoji: "🎛️",
    short: "Which apps show, break reminders, screen time and game time.",
    child: { what: "", steps: [] },
    parent: {
      what: "Your controls for Kids mode: switch apps on or off, set water and exercise reminders, a daily screen-time limit, quiet hours, and game time.",
      steps: ["Switch off any app you don't want your child to use.", "Set how often water and exercise breaks pop up.", "Set a daily screen time and quiet hours (Tests always stay open).", "Click Save settings."],
    },
  },
];

export const guideFor = (key: string) => GUIDES.find((g) => g.key === key);

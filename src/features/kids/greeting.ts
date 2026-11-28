/** Builds the child's daily greeting from their greeting style and local time. */
export function buildGreeting(style: string, name: string, hour: number): { title: string; subtitle: string } {
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  switch (style) {
    case "calm":
      return { title: `Hello ${name}.`, subtitle: "Let's take it one step at a time today." };
    case "superhero":
      return { title: `Hero ${name} has arrived! 🦸`, subtitle: "Today's mission awaits. Ready to power up your brain?" };
    case "sporty":
      return { title: `Game on, ${name}! 🏏`, subtitle: "Warm up, focus, and let's score some learning goals." };
    case "storyteller":
      return { title: `Once upon a ${part}, ${name}…`, subtitle: "…opened a new chapter of adventures. What will we discover?" };
    case "funny":
      return { title: `Knock knock, ${name}! 🤪`, subtitle: "Who's there? Your learning buddy, ready for some fun!" };
    default:
      return { title: `Good ${part}, ${name}! 😄`, subtitle: "Ready to learn something awesome today?" };
  }
}

/** Day of week (ISO 1-7), hour and HH:MM in the family's timezone. */
export function nowInTimezone(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1;
  const hour = Number(get("hour")) % 24;
  return { day: day || 1, hour, time: `${String(hour).padStart(2, "0")}:${get("minute")}` };
}

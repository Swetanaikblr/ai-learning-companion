// An animated buddy that demonstrates each stretch, so a child can copy it.
// Pure SVG + CSS animation (no images or video); one loop = one repetition.

export type Move = "reach" | "side" | "shoulders" | "march" | "wrists" | "wristsBack" | "fingers" | "shake" | "eyes" | "breathe";

const SKIN = "#f6c79b";
const SHIRT = "#6366f1";
const PANTS = "#334155";
const HAIR = "#3b2414";

const CSS = `
.ex * { transform-box: view-box; }
.ex.paused * { animation-play-state: paused !important; }
.ex { --p: 3s; }

/* Reach for the sky: arms sweep up and back down */
.ex-reach .arm-l { animation: ex-reach-l var(--p) ease-in-out infinite; transform-origin: 82px 82px; }
.ex-reach .arm-r { animation: ex-reach-r var(--p) ease-in-out infinite; transform-origin: 118px 82px; }
.ex-reach .body { animation: ex-tall var(--p) ease-in-out infinite; transform-origin: 100px 215px; }
@keyframes ex-reach-l { 0%,100% { transform: rotate(0deg); } 45%,55% { transform: rotate(155deg); } }
@keyframes ex-reach-r { 0%,100% { transform: rotate(0deg); } 45%,55% { transform: rotate(-155deg); } }
@keyframes ex-tall { 0%,100% { transform: scaleY(1); } 45%,55% { transform: scaleY(1.04); } }

/* Side bends: arms up, lean left then right from the hips */
.ex-side .arm-l { transform: rotate(155deg); transform-origin: 82px 82px; }
.ex-side .arm-r { transform: rotate(-155deg); transform-origin: 118px 82px; }
.ex-side .upper { animation: ex-side var(--p) ease-in-out infinite; transform-origin: 100px 140px; }
@keyframes ex-side { 0%,100% { transform: rotate(0deg); } 25% { transform: rotate(-16deg); } 50% { transform: rotate(0deg); } 75% { transform: rotate(16deg); } }

/* Shoulder rolls: shoulders lift, go back, drop */
.ex-shoulders .shoulders { animation: ex-roll var(--p) ease-in-out infinite; }
@keyframes ex-roll { 0%,100% { transform: translate(0,0); } 25% { transform: translate(0,-9px); } 50% { transform: translate(0,-4px) scaleX(0.96); } 75% { transform: translate(0,3px); } }
.ex-shoulders .shoulders { transform-origin: 100px 90px; }

/* March: knees up one at a time, arms swing */
.ex-march .leg-l { animation: ex-knee var(--p) ease-in-out infinite; transform-origin: 92px 140px; }
.ex-march .leg-r { animation: ex-knee var(--p) ease-in-out infinite; animation-delay: calc(var(--p) / -2); transform-origin: 108px 140px; }
.ex-march .arm-l { animation: ex-swing var(--p) ease-in-out infinite; animation-delay: calc(var(--p) / -2); transform-origin: 82px 82px; }
.ex-march .arm-r { animation: ex-swing var(--p) ease-in-out infinite; transform-origin: 118px 82px; }
@keyframes ex-knee { 0%,50%,100% { transform: translateY(0) scaleY(1); } 25% { transform: translateY(-16px) scaleY(0.72); } }
@keyframes ex-swing { 0%,100% { transform: rotate(-22deg); } 50% { transform: rotate(22deg); } }

/* Hands close-up: wrist circles (each hand orbits its wrist) */
.ex-wrists .hand-l, .ex-wristsBack .hand-l { animation: ex-circle var(--p) linear infinite; transform-origin: 62px 120px; }
.ex-wrists .hand-r, .ex-wristsBack .hand-r { animation: ex-circle var(--p) linear infinite reverse; transform-origin: 138px 120px; }
.ex-wristsBack .hand-l { animation-direction: reverse; }
.ex-wristsBack .hand-r { animation-direction: normal; }
/* a "stirring" circle: tilt left, bend back, tilt right, bend forward */
@keyframes ex-circle {
  0%, 100% { transform: rotate(-28deg) scaleY(1); }
  25% { transform: rotate(0deg) scaleY(0.78); }
  50% { transform: rotate(28deg) scaleY(1); }
  75% { transform: rotate(0deg) scaleY(1.12); }
}

/* Finger stretch: fist, then fingers wide like stars */
.ex-fingers .finger { animation: ex-finger var(--p) ease-in-out infinite; }
@keyframes ex-finger { 0%,100% { transform: scaleY(0.3); } 45%,60% { transform: scaleY(1); } }

/* Shake it out */
.ex-shake .hand-l { animation: ex-shake var(--p) ease-in-out infinite; transform-origin: 62px 150px; }
.ex-shake .hand-r { animation: ex-shake var(--p) ease-in-out infinite; animation-delay: calc(var(--p) / -3); transform-origin: 138px 150px; }
@keyframes ex-shake { 0%,100% { transform: rotate(-14deg); } 25% { transform: rotate(14deg) translateY(-3px); } 50% { transform: rotate(-10deg); } 75% { transform: rotate(10deg) translateY(2px); } }

/* Eye break: look far left, far right, then blink */
.ex-eyes .pupil { animation: ex-look var(--p) ease-in-out infinite; }
.ex-eyes .lid { animation: ex-blink var(--p) ease-in-out infinite; transform-origin: center 0; transform-box: fill-box; }
@keyframes ex-look { 0%,100% { transform: translateX(0); } 20%,35% { transform: translateX(-9px); } 50%,65% { transform: translateX(9px); } 80% { transform: translateX(0); } }
@keyframes ex-blink { 0%,82%,94%,100% { transform: scaleY(0); } 88% { transform: scaleY(1); } }

/* Deep breaths: chest grows (in), then relaxes (out) */
.ex-breathe .chest { animation: ex-breathe var(--p) ease-in-out infinite; transform-origin: 100px 140px; }
.ex-breathe .arm-l { animation: ex-breathe-arm-l var(--p) ease-in-out infinite; transform-origin: 82px 82px; }
.ex-breathe .arm-r { animation: ex-breathe-arm-r var(--p) ease-in-out infinite; transform-origin: 118px 82px; }
@keyframes ex-breathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.09); } }
@keyframes ex-breathe-arm-l { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(28deg); } }
@keyframes ex-breathe-arm-r { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(-28deg); } }
`;

function Face({ big = false }: { big?: boolean }) {
  const s = big ? 2.6 : 1;
  const cx = 100;
  const cy = big ? 120 : 46;
  return (
    <g>
      <circle cx={cx} cy={cy} r={22 * s} fill={SKIN} />
      <path d={`M ${cx - 22 * s} ${cy - 4 * s} Q ${cx} ${cy - 34 * s} ${cx + 22 * s} ${cy - 4 * s} Q ${cx + 10 * s} ${cy - 16 * s} ${cx - 22 * s} ${cy - 4 * s}`} fill={HAIR} />
      {[-8, 8].map((dx) => (
        <g key={dx}>
          <ellipse cx={cx + dx * s} cy={cy + 1 * s} rx={4.2 * s} ry={4.8 * s} fill="#fff" />
          <circle className="pupil" cx={cx + dx * s} cy={cy + 1.5 * s} r={2.3 * s} fill="#1e293b" />
          {big ? <rect className="lid" x={cx + dx * s - 4.6 * s} y={cy - 4 * s} width={9.2 * s} height={10 * s} rx={4 * s} fill={SKIN} /> : null}
        </g>
      ))}
      <path d={`M ${cx - 7 * s} ${cy + 10 * s} Q ${cx} ${cy + 16 * s} ${cx + 7 * s} ${cy + 10 * s}`} stroke="#9a3412" strokeWidth={2 * s} fill="none" strokeLinecap="round" />
      <circle cx={cx - 13 * s} cy={cy + 8 * s} r={3 * s} fill="#fb7185" opacity="0.35" />
      <circle cx={cx + 13 * s} cy={cy + 8 * s} r={3 * s} fill="#fb7185" opacity="0.35" />
    </g>
  );
}

/** Full-body buddy (front view). */
function Body() {
  const arm = (cls: string, x: number, dir: -1 | 1) => (
    <g className={cls}>
      <line x1={x} y1={82} x2={x + dir * 10} y2={136} stroke={SHIRT} strokeWidth={13} strokeLinecap="round" />
      <circle cx={x + dir * 11} cy={142} r={7.5} fill={SKIN} />
    </g>
  );
  return (
    <g className="body">
      <g className="leg-l">
        <rect x={84} y={136} width={14} height={76} rx={7} fill={PANTS} />
        <ellipse cx={89} cy={214} rx={11} ry={6} fill="#0f172a" />
      </g>
      <g className="leg-r">
        <rect x={102} y={136} width={14} height={76} rx={7} fill={PANTS} />
        <ellipse cx={111} cy={214} rx={11} ry={6} fill="#0f172a" />
      </g>
      <g className="upper">
        <g className="shoulders">
          {arm("arm-l", 82, -1)}
          {arm("arm-r", 118, 1)}
          <rect className="chest" x={76} y={70} width={48} height={74} rx={20} fill={SHIRT} />
          <path d="M 92 74 Q 100 84 108 74" stroke="#a5b4fc" strokeWidth={3} fill="none" strokeLinecap="round" />
        </g>
        <Face />
      </g>
    </g>
  );
}

/** Hands close-up (for wrist and finger moves). */
function Hands() {
  const hand = (cls: string, cx: number, mirror: boolean) => (
    <g className={cls}>
      {/* palm sits above the wrist so rotating around the wrist draws a circle */}
      <rect x={cx - 17} y={74} width={34} height={40} rx={14} fill={SKIN} />
      {[-12, -4, 4, 12].map((dx, i) => (
        <rect
          key={dx}
          className="finger"
          x={cx + dx - 3.5}
          y={44 + Math.abs(dx) / 2}
          width={7}
          height={34 - Math.abs(dx) / 2}
          rx={3.5}
          fill={SKIN}
          style={{ transformOrigin: `${cx + dx}px 80px`, transform: `rotate(${(mirror ? -1 : 1) * (i - 1.5) * 6}deg)` }}
        />
      ))}
      <rect
        className="finger"
        x={mirror ? cx + 14 : cx - 26}
        y={86}
        width={12}
        height={7}
        rx={3.5}
        fill={SKIN}
        style={{ transformOrigin: `${mirror ? cx + 14 : cx - 14}px 90px` }}
      />
    </g>
  );
  return (
    <g>
      {/* forearms */}
      <rect x={52} y={118} width={20} height={92} rx={10} fill={SHIRT} />
      <rect x={128} y={118} width={20} height={92} rx={10} fill={SHIRT} />
      <rect x={52} y={112} width={20} height={14} rx={7} fill={SKIN} />
      <rect x={128} y={112} width={20} height={14} rx={7} fill={SKIN} />
      {hand("hand-l", 62, false)}
      {hand("hand-r", 138, true)}
    </g>
  );
}

const CLOSE_UP: Move[] = ["wrists", "wristsBack", "fingers", "shake"];

export function ExerciseFigure({ move, period, paused = false }: { move: Move; period: number; paused?: boolean }) {
  return (
    <div className="mx-auto aspect-[5/6] w-full max-w-[16rem]">
      <style>{CSS}</style>
      <svg
        viewBox="0 0 200 240"
        className={`ex ex-${move} h-full w-full ${paused ? "paused" : ""}`}
        style={{ ["--p" as string]: `${period}s` }}
        role="img"
        aria-label={`Animated demonstration: ${move}`}
      >
        <ellipse cx={100} cy={226} rx={70} ry={8} fill="#e2e8f0" />
        {move === "eyes" ? <Face big /> : CLOSE_UP.includes(move) ? <Hands /> : <Body />}
      </svg>
    </div>
  );
}

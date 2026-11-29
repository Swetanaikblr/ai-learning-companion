"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Brush, Circle, Download, Eraser, FilePlus2, Highlighter, Images, Minus, PaintBucket, Pencil, Redo2, Save, Smile, Sparkles, Square, Trash2, Type, Undo2, X } from "lucide-react";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { CANVAS, PALETTE, PAPERS, STICKERS, floodFill, hexToRgba, paperLines, type Paper } from "../canvas";

type Tool = "pencil" | "brush" | "marker" | "highlighter" | "spray" | "eraser" | "fill" | "line" | "rect" | "ellipse" | "text" | "sticker";
interface Drawing {
  id: string;
  title: string;
  url: string;
  updatedAt: string;
}
interface Point {
  x: number;
  y: number;
  p: number;
}

const TOOLS: { key: Tool; label: string; icon: typeof Pencil }[] = [
  { key: "pencil", label: "Pencil", icon: Pencil },
  { key: "brush", label: "Brush", icon: Brush },
  { key: "marker", label: "Marker", icon: Minus },
  { key: "highlighter", label: "Highlighter", icon: Highlighter },
  { key: "spray", label: "Spray", icon: Sparkles },
  { key: "eraser", label: "Eraser", icon: Eraser },
  { key: "fill", label: "Fill", icon: PaintBucket },
  { key: "line", label: "Line", icon: Minus },
  { key: "rect", label: "Rectangle", icon: Square },
  { key: "ellipse", label: "Circle", icon: Circle },
  { key: "text", label: "Text", icon: Type },
  { key: "sticker", label: "Stickers", icon: Smile },
];
const FREEHAND = new Set<Tool>(["pencil", "brush", "marker", "highlighter", "spray"]);
const SHAPES = new Set<Tool>(["line", "rect", "ellipse"]);
/** How see-through each tool's finished stroke is. */
const ALPHA: Partial<Record<Tool, number>> = {
  marker: 0.85,
  highlighter: 0.35,
  pencil: 0.9,
};
const MAX_UNDO = 15;
const { width: W, height: H } = CANVAS;

const widthFor = (tool: Tool, size: number, pressure: number) => {
  const base = tool === "pencil" ? Math.max(1.5, size * 0.4) : tool === "marker" ? size * 1.4 : tool === "highlighter" ? size * 2.2 : tool === "eraser" ? size * 1.8 : size;
  // A stylus presses harder for thicker lines (mouse and finger report 0.5).
  return tool === "brush" ? base * (0.35 + pressure * 1.3) : base;
};

/** A drawing canvas with pens, brushes, shapes, fill, text and stickers; saves to the child's gallery. */
export function Sketchpad({ childName, initial }: { childName: string; initial: Drawing[] }) {
  const paperRef = useRef<HTMLCanvasElement>(null);
  const artRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const undoStack = useRef<ImageData[]>([]);
  const redoStack = useRef<ImageData[]>([]);
  const stroke = useRef<{
    id: number;
    tool: Tool;
    points: Point[];
    start: Point;
    spray?: ReturnType<typeof setInterval>;
  } | null>(null);
  const dirty = useRef(false);

  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState<string>("#3b82f6");
  const [size, setSize] = useState(12);
  const [filled, setFilled] = useState(false);
  const [paper, setPaper] = useState<Paper>("plain");
  const [text, setText] = useState("");
  const [sticker, setSticker] = useState<string>(STICKERS[0]);
  const [title, setTitle] = useState("");
  const [drawingId, setDrawingId] = useState<string | null>(null);
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const [drawings, setDrawings] = useState(initial);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [previewAlpha, setPreviewAlpha] = useState(1);

  const art = () => artRef.current!.getContext("2d", { willReadFrequently: true })!;
  const overlay = () => overlayRef.current!.getContext("2d")!;

  // Paper background (a separate layer, so the eraser never rubs out the lines).
  useEffect(() => {
    const ctx = paperRef.current!.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = paper === "lined" ? "#bfd3ee" : "#dfe5ef";
    ctx.fillStyle = "#c3cad6";
    ctx.lineWidth = 2;
    for (const [x1, y1, x2, y2] of paperLines(paper, W, H)) {
      if (x1 === x2 && y1 === y2) {
        ctx.beginPath();
        ctx.arc(x1, y1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
    if (paper === "lined") {
      ctx.strokeStyle = "#f3a6a6";
      ctx.beginPath();
      ctx.moveTo(120, 0);
      ctx.lineTo(120, H);
      ctx.stroke();
    }
  }, [paper]);

  const remember = useCallback(() => {
    undoStack.current.push(art().getImageData(0, 0, W, H));
    if (undoStack.current.length > MAX_UNDO) undoStack.current.shift();
    redoStack.current = [];
    dirty.current = true;
    setHistory({ undo: undoStack.current.length, redo: 0 });
  }, []);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(art().getImageData(0, 0, W, H));
    art().putImageData(prev, 0, 0);
    setHistory({
      undo: undoStack.current.length,
      redo: redoStack.current.length,
    });
  }, []);
  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(art().getImageData(0, 0, W, H));
    art().putImageData(next, 0, 0);
    setHistory({
      undo: undoStack.current.length,
      redo: redoStack.current.length,
    });
  }, []);

  // Keyboard: Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z or Ctrl+Y redo. Warn before leaving with unsaved work.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [undo, redo]);

  const point = (e: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * W) / rect.width,
      y: ((e.clientY - rect.top) * H) / rect.height,
      p: e.pointerType === "pen" ? e.pressure || 0.5 : 0.5,
    };
  };

  const spray = (ctx: CanvasRenderingContext2D, at: Point) => {
    const radius = size * 2.2;
    ctx.fillStyle = color;
    for (let i = 0; i < Math.max(12, size * 2); i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      ctx.fillRect(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, 1.8, 1.8);
    }
  };

  const drawShape = (ctx: CanvasRenderingContext2D, kind: Tool, a: Point, b: Point, square: boolean) => {
    let w = b.x - a.x;
    let h = b.y - a.y;
    if (square && kind !== "line") {
      const s = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * s;
      h = Math.sign(h || 1) * s;
    }
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (kind === "line") {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + w, a.y + h);
      ctx.stroke();
      return;
    }
    if (kind === "rect") ctx.rect(Math.min(a.x, a.x + w), Math.min(a.y, a.y + h), Math.abs(w), Math.abs(h));
    else ctx.ellipse(a.x + w / 2, a.y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    if (filled) ctx.fill();
    else ctx.stroke();
  };

  const segment = (ctx: CanvasRenderingContext2D, t: Tool, pts: Point[]) => {
    const n = pts.length;
    const cur = pts[n - 1];
    ctx.strokeStyle = t === "eraser" ? "#000" : color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineCap = t === "highlighter" ? "square" : "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = widthFor(t, size, cur.p);
    if (n === 1) {
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    // Smooth curve through the midpoints of the last three points.
    const prev = pts[n - 2];
    const before = n > 2 ? pts[n - 3] : prev;
    ctx.beginPath();
    ctx.moveTo((before.x + prev.x) / 2, (before.y + prev.y) / 2);
    ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) / 2, (prev.y + cur.y) / 2);
    ctx.stroke();
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (stroke.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const at = point(e);
    setMessage(null);
    if (tool === "fill") {
      remember();
      const ctx = art();
      const img = ctx.getImageData(0, 0, W, H);
      if (floodFill(img.data, W, H, at.x, at.y, hexToRgba(color))) ctx.putImageData(img, 0, 0);
      return;
    }
    if (tool === "text" || tool === "sticker") {
      const value = tool === "text" ? text.trim() : sticker;
      if (!value) {
        setMessage({
          tone: "error",
          text: "Type some words first, then tap where they go.",
        });
        return;
      }
      remember();
      const ctx = art();
      const px = tool === "text" ? size * 2 + 16 : size * 4 + 28;
      ctx.font = `${tool === "text" ? "bold " : ""}${px}px "Comic Sans MS", "Chalkboard SE", "Segoe Print", system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(value, at.x, at.y);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    remember();
    stroke.current = { id: e.pointerId, tool, points: [at], start: at };
    if (tool === "eraser") {
      const ctx = art();
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      segment(ctx, "eraser", [at]);
      ctx.restore();
    } else if (FREEHAND.has(tool)) {
      setPreviewAlpha(ALPHA[tool] ?? 1);
      if (tool === "spray") {
        spray(overlay(), at);
        stroke.current.spray = setInterval(() => stroke.current && spray(overlay(), stroke.current.points.at(-1)!), 40);
      } else segment(overlay(), tool, [at]);
    }
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = stroke.current;
    if (!s || s.id !== e.pointerId) return;
    // Use the extra points a fast stylus reports between frames, for smoother lines.
    const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
    const rect = e.currentTarget.getBoundingClientRect();
    const samples: Point[] = events.length
      ? events.map((c) => ({
          x: ((c.clientX - rect.left) * W) / rect.width,
          y: ((c.clientY - rect.top) * H) / rect.height,
          p: c.pointerType === "pen" ? c.pressure || 0.5 : 0.5,
        }))
      : [point(e)];
    for (const at of samples) {
      s.points.push(at);
      if (s.tool === "eraser") {
        const ctx = art();
        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        segment(ctx, "eraser", s.points);
        ctx.restore();
      } else if (s.tool === "spray") spray(overlay(), at);
      else if (FREEHAND.has(s.tool)) segment(overlay(), s.tool, s.points);
    }
    if (SHAPES.has(s.tool)) {
      const ctx = overlay();
      ctx.clearRect(0, 0, W, H);
      drawShape(ctx, s.tool, s.start, s.points.at(-1)!, e.shiftKey);
    }
  };

  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = stroke.current;
    if (!s || s.id !== e.pointerId) return;
    if (s.spray) clearInterval(s.spray);
    stroke.current = null;
    // The smoothing stops halfway into the last segment: finish the line at the lift-off point.
    const pts = s.points;
    if (pts.length > 1 && s.tool !== "spray" && (FREEHAND.has(s.tool) || s.tool === "eraser")) {
      const ctx = s.tool === "eraser" ? art() : overlay();
      const [prev, last] = pts.slice(-2);
      ctx.save();
      if (s.tool === "eraser") ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = s.tool === "eraser" ? "#000" : color;
      ctx.lineCap = s.tool === "highlighter" ? "square" : "round";
      ctx.lineWidth = widthFor(s.tool, size, last.p);
      ctx.beginPath();
      ctx.moveTo((prev.x + last.x) / 2, (prev.y + last.y) / 2);
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
      ctx.restore();
    }
    if (s.tool === "eraser") return;
    // Put the finished stroke onto the drawing in one go (even see-through tools stay even).
    const ctx = art();
    ctx.save();
    ctx.globalAlpha = ALPHA[s.tool] ?? 1;
    if (s.tool === "highlighter") ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(overlayRef.current!, 0, 0);
    ctx.restore();
    overlay().clearRect(0, 0, W, H);
    setPreviewAlpha(1);
  };

  /** The picture as a PNG: paper plus drawing. */
  const exportPng = () =>
    new Promise<Blob | null>((resolve) => {
      const out = document.createElement("canvas");
      out.width = W;
      out.height = H;
      const ctx = out.getContext("2d")!;
      ctx.drawImage(paperRef.current!, 0, 0);
      ctx.drawImage(artRef.current!, 0, 0);
      out.toBlob(resolve, "image/png");
    });

  const save = async () => {
    setBusy("Saving…");
    setMessage(null);
    try {
      const blob = await exportPng();
      if (!blob) throw new Error("export");
      const qs = new URLSearchParams({
        title: title.trim() || "My drawing",
        ...(drawingId ? { id: drawingId } : {}),
      });
      const res = await fetch(`/api/kids/drawings?${qs}`, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "save");
      setDrawingId(data.id);
      setDrawings(data.drawings);
      dirty.current = false;
      setMessage({
        tone: "ok",
        text: `Saved to your gallery! Beautiful work, ${childName}! 🎨`,
      });
    } catch (error) {
      const text = error instanceof Error && !["export", "save"].includes(error.message) ? error.message : "I couldn't save it. Check the Wi-Fi and try again.";
      setMessage({ tone: "error", text });
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    const blob = await exportPng();
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(title.trim() || "my-drawing").replace(/[^\w-]+/g, "-")}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const clearAll = () => {
    if (!window.confirm("Clear the whole page?")) return;
    remember();
    art().clearRect(0, 0, W, H);
  };

  const startNew = () => {
    if (dirty.current && !window.confirm("Start a new drawing? Unsaved changes will be lost.")) return;
    art().clearRect(0, 0, W, H);
    undoStack.current = [];
    redoStack.current = [];
    setHistory({ undo: 0, redo: 0 });
    setDrawingId(null);
    setTitle("");
    dirty.current = false;
  };

  const open = async (d: Drawing) => {
    if (dirty.current && !window.confirm("Open this drawing? Unsaved changes will be lost.")) return;
    setBusy("Opening…");
    try {
      const res = await fetch(d.url);
      const bitmap = await createImageBitmap(await res.blob());
      const ctx = art();
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(bitmap, 0, 0, W, H);
      bitmap.close();
      setPaper("plain");
      undoStack.current = [];
      redoStack.current = [];
      setHistory({ undo: 0, redo: 0 });
      setDrawingId(d.id);
      setTitle(d.title);
      setGalleryOpen(false);
      dirty.current = false;
    } catch {
      setMessage({
        tone: "error",
        text: "I couldn't open that drawing. Try again.",
      });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (d: Drawing) => {
    if (!window.confirm(`Delete "${d.title}"? It can't be brought back.`)) return;
    const res = await fetch(`/api/kids/drawings?id=${d.id}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setDrawings(data.drawings);
      if (d.id === drawingId) setDrawingId(null);
    } else setMessage({ tone: "error", text: data.error ?? "Couldn't delete it." });
  };

  const toolButton = "flex h-11 w-11 items-center justify-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-indigo-500";

  return (
    <div className="mx-auto w-full max-w-7xl">
      <UsageTracker module="draw" />
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="mr-auto">
          <h1 className="text-2xl font-extrabold">Sketchpad 🎨</h1>
          <p className="text-sm text-slate-500">Draw anything you like. Save it to your gallery when you&apos;re done.</p>
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          placeholder="Name your drawing"
          aria-label="Drawing name"
          className="w-48 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={Boolean(busy)}
          className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          <Save className="h-4 w-4" /> {busy === "Saving…" ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => setGalleryOpen((o) => !o)}
          className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-bold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50"
          aria-expanded={galleryOpen}
        >
          <Images className="h-4 w-4" /> My gallery ({drawings.length})
        </button>
      </header>

      {message ? (
        <p
          className={`mb-3 rounded-2xl px-4 py-2 text-sm font-medium ${message.tone === "ok" ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-800"}`}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row">
        {/* Tools */}
        <div className="flex flex-row flex-wrap gap-1.5 rounded-2xl bg-white p-2 shadow-sm lg:w-[6.5rem] lg:flex-col lg:flex-nowrap lg:content-start" role="toolbar" aria-label="Drawing tools">
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12 lg:grid-cols-2">
            {TOOLS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTool(t.key)}
                className={`${toolButton} ${tool === t.key ? "bg-indigo-600 text-white shadow" : "bg-slate-50 text-slate-700 hover:bg-slate-100"}`}
                aria-pressed={tool === t.key}
                aria-label={t.label}
                title={t.label}
              >
                <t.icon className={`h-5 w-5 ${t.key === "marker" ? "stroke-[5]" : ""}`} />
              </button>
            ))}
          </div>
          <div className="flex gap-1.5 lg:mt-2 lg:grid lg:grid-cols-2">
            <button
              type="button"
              onClick={undo}
              disabled={!history.undo}
              className={`${toolButton} bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40`}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!history.redo}
              className={`${toolButton} bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40`}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
            >
              <Redo2 className="h-5 w-5" />
            </button>
            <button type="button" onClick={clearAll} className={`${toolButton} bg-slate-50 text-rose-600 hover:bg-rose-50`} aria-label="Clear page" title="Clear page">
              <Trash2 className="h-5 w-5" />
            </button>
            <button type="button" onClick={startNew} className={`${toolButton} bg-slate-50 text-slate-700 hover:bg-slate-100`} aria-label="New drawing" title="New drawing">
              <FilePlus2 className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => void download()} className={`${toolButton} bg-slate-50 text-slate-700 hover:bg-slate-100`} aria-label="Download picture" title="Download picture">
              <Download className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          {/* Two fixed rows (colours, then the tool's options) so the page never jumps when the tool changes. */}
          <div className="mb-3 flex flex-col gap-2.5 rounded-2xl bg-white px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <div
                className={`flex flex-wrap items-center gap-1.5 ${tool === "eraser" || tool === "sticker" ? "pointer-events-none opacity-30" : ""}`}
                role="radiogroup"
                aria-label="Colour"
                aria-disabled={tool === "eraser" || tool === "sticker"}
              >
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={color === c}
                    aria-label={c}
                    onClick={() => setColor(c)}
                    className={`h-7 w-7 rounded-full ring-1 ring-slate-300 transition ${color === c ? "scale-110 ring-[3px] ring-indigo-500 ring-offset-2" : "hover:scale-105"}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <label className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] ring-1 ring-slate-300" title="Any colour">
                  <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Choose any colour" />
                </label>
              </div>
              <label className="ml-auto flex items-center gap-2 text-sm font-medium text-slate-600">
                Paper
                <select value={paper} onChange={(e) => setPaper(e.target.value as Paper)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5">
                  {PAPERS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-2">
              {tool !== "fill" && tool !== "sticker" ? (
                <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
                  Size
                  <input type="range" min={1} max={60} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-32 accent-indigo-600" />
                  <span className="flex h-8 w-8 items-center justify-center" aria-hidden>
                    <span
                      className="rounded-full"
                      style={{
                        width: Math.min(30, Math.max(3, widthFor(tool, size, 0.5) / 2)),
                        height: Math.min(30, Math.max(3, widthFor(tool, size, 0.5) / 2)),
                        backgroundColor: tool === "eraser" ? "#cbd5e1" : color,
                      }}
                    />
                  </span>
                </label>
              ) : null}
              {tool === "sticker" ? (
                <>
                  <div className="flex max-w-full gap-1 overflow-x-auto" role="radiogroup" aria-label="Sticker">
                    {STICKERS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={sticker === s}
                        onClick={() => setSticker(s)}
                        className={`h-9 w-9 shrink-0 rounded-lg text-xl ${sticker === s ? "bg-indigo-100 ring-2 ring-indigo-400" : "hover:bg-slate-100"}`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
                    Size
                    <input type="range" min={1} max={60} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-28 accent-indigo-600" />
                  </label>
                </>
              ) : null}
              {tool === "text" ? (
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={60}
                  placeholder="Type words, then tap the page"
                  aria-label="Text to add"
                  className="w-56 rounded-full border border-slate-200 px-4 py-1.5 text-sm"
                />
              ) : null}
              {tool === "rect" || tool === "ellipse" ? (
                <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
                  <input type="checkbox" checked={filled} onChange={(e) => setFilled(e.target.checked)} className="h-4 w-4 accent-indigo-600" /> Filled
                </label>
              ) : null}
              {tool === "fill" ? <span className="text-sm text-slate-500">Tap an area to colour it in.</span> : null}
              {SHAPES.has(tool) ? <span className="text-sm text-slate-400">Hold Shift for a perfect square or circle.</span> : null}
            </div>
          </div>

          {/* Canvas: paper, drawing and live-stroke layers */}
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-slate-200">
            <canvas ref={paperRef} width={W} height={H} className="absolute inset-0 h-full w-full" aria-hidden />
            <canvas ref={artRef} width={W} height={H} className="absolute inset-0 h-full w-full" aria-hidden />
            <canvas
              ref={overlayRef}
              width={W}
              height={H}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onContextMenu={(e) => e.preventDefault()}
              className={`absolute inset-0 h-full w-full touch-none select-none ${tool === "fill" ? "cursor-cell" : tool === "text" ? "cursor-text" : "cursor-crosshair"}`}
              style={{ opacity: previewAlpha }}
              role="img"
              aria-label={`Drawing page. Tool: ${TOOLS.find((t) => t.key === tool)?.label}`}
            />
          </div>
        </div>
      </div>

      {galleryOpen ? (
        <section className="mt-5 rounded-3xl bg-white p-5 shadow-sm" aria-label="My gallery">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">My gallery</h2>
            <button type="button" onClick={() => setGalleryOpen(false)} className="rounded-full p-1.5 hover:bg-slate-100" aria-label="Close gallery">
              <X className="h-5 w-5" />
            </button>
          </div>
          {drawings.length ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {drawings.map((d) => (
                <li key={d.id} className={`overflow-hidden rounded-2xl ring-1 ${d.id === drawingId ? "ring-2 ring-indigo-400" : "ring-slate-200"}`}>
                  <button type="button" onClick={() => void open(d)} className="block w-full" title="Open and keep drawing">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage */}
                    <img src={d.url} alt={d.title} className="aspect-[16/10] w-full bg-white object-cover" />
                  </button>
                  <div className="flex items-center gap-1 px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{d.title}</span>
                    <button type="button" onClick={() => void remove(d)} className="rounded-full p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${d.title}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No drawings saved yet. Draw something and tap Save!</p>
          )}
        </section>
      ) : null}
    </div>
  );
}

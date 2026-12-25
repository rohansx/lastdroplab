"use client";
import { useEffect, useRef } from "react";
import type { Pour } from "./worker";

type Scene = { left?: number; wide: number; high: number; wall?: (y: number) => number; radius?: number; drop: number; tanks?: number };   // tanks: the same water drawn this many times, side by side

/** The frame that says most on its own: the top of the splash, or the stream once it is flowing. */
function telling({ frames, ball }: Pour): number {
  if (!ball) return frames.length - 1;
  const tops = frames.map((f) => f.reduce((top, v, i) => (i % 2 && v > top ? v : top), 0));
  return tops.indexOf(Math.max(...tops));
}

/** Plays simulated water: every dot is one particle, where the engine put it. Lengths in metres. */
export default function Slice({ pour, scene, playing, turn, label, mine }: {
  pour: Pour; scene: Scene; playing: boolean; turn: number; label: string; mine?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), at = useRef(0), moving = useRef(playing);
  moving.current = playing;
  useEffect(() => { at.current = moving.current ? 0 : telling(pour); }, [pour, turn]);   // paused, so show the moment that matters
  useEffect(() => {
    const el = canvas.current, pen = el?.getContext("2d");
    if (!el || !pen) return;
    const css = getComputedStyle(el), ink = css.getPropertyValue("--ink"), blue = css.getPropertyValue("--blue"), grey = "#dedcd0";
    let request = 0, last = 0;
    const draw = () => {
      const sharp = Math.min(window.devicePixelRatio || 1, 2);
      el.width = el.clientWidth * sharp; el.height = el.clientHeight * sharp;
      const from = scene.left ?? 0, k = Math.min(el.width / scene.wide, el.height / scene.high), left = (el.width - scene.wide * k) / 2;
      const X = (x: number) => left + (x - from) * k, Y = (y: number) => el.height - y * k;
      const n = Math.min(Math.floor(at.current), pour.frames.length - 1), dots = pour.frames[n], size = scene.drop * k;
      pen.beginPath(); pen.rect(left, 0, scene.wide * k, el.height); pen.clip();
      pen.fillStyle = blue;
      pen.globalAlpha = 0.75;
      const tanks = scene.tanks ?? 1, each = scene.wide / tanks;
      for (let t = 0; t < tanks; t++) for (let i = 0; i < dots.length; i += 2) pen.fillRect(X(dots[i] + t * each) - size / 2, Y(dots[i + 1]) - size / 2, size, size);
      pen.globalAlpha = 1;
      pen.strokeStyle = mine ? blue : ink; pen.lineWidth = 2.5 * sharp;
      if (scene.wall) for (const side of [-1, 1]) {
        const edge = Array.from({ length: 60 }, (_, i) => (i * scene.high) / 59).map((y) => [X(scene.wide / 2 + side * scene.wall!(y)), Y(y)]);
        pen.beginPath(); pen.moveTo(X(side < 0 ? 0 : scene.wide), Y(0));
        edge.forEach(([x, y]) => pen.lineTo(x, y));
        pen.lineTo(X(side < 0 ? 0 : scene.wide), Y(scene.high)); pen.closePath();
        pen.fillStyle = grey; pen.fill();
        pen.beginPath(); edge.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y))); pen.stroke();
      }
      if (scene.tanks) for (let t = 0; t <= tanks; t++) { pen.beginPath(); pen.moveTo(X(t * each), el.height); pen.lineTo(X(t * each), Y(scene.high)); pen.stroke(); }
      pen.beginPath(); pen.moveTo(left, el.height - pen.lineWidth / 2); pen.lineTo(left + scene.wide * k, el.height - pen.lineWidth / 2); pen.stroke();
      if (pour.ball && scene.radius) {
        pen.beginPath(); pen.arc(X(pour.ball[2 * n]), Y(pour.ball[2 * n + 1]), scene.radius * k, 0, 2 * Math.PI);
        pen.fillStyle = "#fffdf9"; pen.fill(); pen.strokeStyle = ink; pen.stroke();
      }
    };
    const tick = (now: number) => {
      const passed = last ? Math.min(now - last, 100) : 0;
      last = now;
      if (playing) at.current = at.current > pour.frames.length + 25 ? 0 : at.current + (passed * 30) / 1000;   // about a quarter of real speed
      draw();
      if (playing) request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    const resized = new ResizeObserver(draw);      // a paused picture must follow the screen too
    resized.observe(el);
    return () => { cancelAnimationFrame(request); resized.disconnect(); };
  }, [pour, scene, playing, turn, mine]);
  return <canvas ref={canvas} role="img" aria-label={label} style={{ width: "100%", height: "100%", display: "block" }} />;
}

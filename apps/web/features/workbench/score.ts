import { fmt, type Model } from "../../lib/api";
import { bowl } from "./bowl";
import { wobble } from "./chair";
import { cooling } from "./cooling";
import { bottle, door, fallen } from "./home";
import { pizza } from "./pizza";
import { walk } from "./walk";

export type Inputs = Record<string, number>;
type Predict = (p: Inputs) => number[];

// ponytail: a copy of each server formula, for the live preview only. The saved score is always the server's.
export const PREVIEW: Partial<Record<string, Predict>> = {
  "cup-tilt/1": (p) => [0.35, 0.5, 0.65].map((mu) => (Math.atan(Math.min(mu, p.radius_mm / 75)) * 180) / Math.PI),
  "wobbly-chair/1": wobble,
  "chai-cooling/1": cooling,
  "splash-bowl/1": bowl,
  "bottle-roll/1": bottle,
  "door-slam/1": door,
  "bottle-row/1": fallen,
  "pizza-flop/1": pizza,
  "chai-walk/1": walk,
};
export const unitOf = (unit: string): string => (unit === "°" ? unit : ` ${unit}`);
export const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The number people compare: the average over every case, rounded once, the same on every page and in every shared link. */
export const score = (template: string, p: Inputs, unit: string): string => {
  const predict = PREVIEW[template];
  return predict ? `${fmt(mean(predict(p)))}${unitOf(unit)}` : "";
};

/**
 * Try every combination of settings when there are few enough, and keep the best (the smallest of several equally good ones).
 * Otherwise try every setting of each input in turn, and go round again until nothing changes.
 * ponytail: going in turns can stop at a local best. Only the chair needs it, and there each input affects its own floor alone.
 */
export function optimise(model: Model, predict: Predict, higher: boolean, from: Inputs): { best: Inputs; tried: number } {
  const costs = new Map<string, number>();
  const cost = (p: Inputs) => {
    const key = JSON.stringify(p);
    if (!costs.has(key)) costs.set(key, mean(predict(p)) * (higher ? -1 : 1));
    return costs.get(key)!;
  };
  const better = (a: Inputs, b: Inputs) => (cost(b) < cost(a) - 1e-9 ? b : a);
  const vary = (p: Inputs, key: string) => {
    const s = model.inputs[key];
    return Array.from({ length: Math.round((s.max - s.min) / s.step) + 1 }, (_, i) => ({ ...p, [key]: s.min + i * s.step }));
  };
  const keys = Object.keys(model.inputs);
  let best = from;
  if (keys.reduce((n, key) => n * vary(from, key).length, 1) <= 5000) {
    best = keys.reduce((all, key) => all.flatMap((p) => vary(p, key)), [from]).reduce(better);
  } else {
    for (let round = 0; round < 10; round++) {
      const before = JSON.stringify(best);
      for (const key of keys) best = vary(best, key).reduce(better);
      if (JSON.stringify(best) === before) break;
    }
  }
  return { best, tried: costs.size };
}

/** Settings carried by a dare link, "35,70" in slider order. Anything a slider could not show is ignored. */
export function dared(model: Model, given: string | null): Inputs | null {
  const specs = Object.entries(model.inputs), values = (given ?? "").split(",").map((v) => (v.trim() ? Number(v) : NaN));
  const fits = values.length === specs.length && specs.every(([, s], i) =>
    values[i] >= s.min && values[i] <= s.max && Number.isInteger((values[i] - s.min) / s.step));
  return fits ? Object.fromEntries(specs.map(([key], i) => [key, values[i]])) : null;
}

/** The same settings as a link value, in slider order. */
export const packed = (model: Model, p: Inputs): string => Object.keys(model.inputs).map((k) => p[k]).join(",");

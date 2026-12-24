import type { Plan } from "../../lib/api";

type Starter = { label: string; metric: string; method: string; plan: Partial<Plan>; scene?: string };

/** Fair tests to start from. They fill the measurement and plan, never the title or the problem. */
export const starters: Starter[] = [
  {
    label: "How far does it go?", metric: "Distance (m)", scene: "paper-dart",
    method: "Mark a launch line. Alternate the baseline and the new design, five launches each. Measure from the line to the first point of contact.",
    plan: {
      constraints: "Same person, launch height and room for every launch. Doors and fans off.",
      baseline: "The plain version, photographed before the test.",
      adjustable: "One change to the design at a time.",
      scoring: "Median distance over five pairs. Farther is better.",
      verification: "Someone else builds both versions and repeats the five pairs.",
      engine: "Real launches.",
    },
  },
  {
    label: "How much leaks or spills?", metric: "Spilled (g)",
    method: "Weigh a dry towel. Run the test over it, then weigh it again. Use a fresh towel each time and alternate the baseline and the new design, three times each.",
    plan: {
      constraints: "Same amount of water, same height and same time for every trial.",
      baseline: "The ordinary item, unchanged.",
      adjustable: "One shape or position at a time.",
      scoring: "Mean weight gained by the towel over three pairs. Less is better.",
      verification: "Someone else repeats the three pairs with their own scale.",
      engine: "Real water and a kitchen scale.",
    },
  },
  {
    label: "How long does it last?", metric: "Time (s)",
    method: "Write down what counts as finished before you start. Time the baseline and the new design in turn, three times each.",
    plan: {
      constraints: "Same room, same starting condition and same finish rule.",
      baseline: "The usual way of doing it.",
      adjustable: "One change at a time.",
      scoring: "Mean time over three pairs. Say whether longer or shorter is better.",
      verification: "Someone else times three pairs using the same finish rule.",
      engine: "A stopwatch, or a video with a clock in view.",
    },
  },
];

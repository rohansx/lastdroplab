/** What each model is about, in everyday words. The numbers always come from the engine or the formula, never from here. */
type Inputs = Record<string, number>;
type Idea = { label: string; params: Inputs };
export type Plain = {
  ask: string;                       // the question the page opens with
  hint: string;                      // an example wish
  ideas: Idea[];                     // one tap each
  cases?: string[];                  // what the engine can show
  start?: number;                    // the case shown first
  less?: string; more?: string;      // "Gentler" when the reading drops, "Rougher" when it rises
  reading?: string;                  // what the number is
  note?: string;                     // how the picture differs from life
  by?: string;                       // what works it out, when that is not Rapier
};

const turns = (a: number, b: number, c: number): Inputs => ({ turn_a_deg: a, turn_b_deg: b, turn_c_deg: c });

export const PLAIN: Record<string, Plain> = {
  "speed-bump/1": {
    ask: "Which speed bump throws you up the least?", hint: "Make it gentle for grandma in the back seat",
    ideas: [{ label: "Long and gentle", params: { width_mm: 300 } }, { label: "A bit longer", params: { width_mm: 180 } }],
    cases: ["Slow", "Faster", "Fast"], start: 2, less: "Gentler", more: "Rougher", reading: "bounce",
    note: "Slow motion, with a toy-sized wheel.",
  },
  "square-wheel/1": {
    ask: "How round does a square wheel need to be?", hint: "I want a smoother ride, but still a square",
    ideas: [{ label: "Soft corners", params: { corner_mm: 5 } }, { label: "Almost round", params: { corner_mm: 14 } }],
    cases: ["Small wheel", "Medium", "Large"], start: 1, less: "Smoother", more: "Bumpier", reading: "up-and-down",
  },
  "cup-tilt/1": {
    ask: "How far can a table tilt before the cup goes?", hint: "Make a cup my toddler cannot knock over",
    ideas: [{ label: "Wide base", params: { radius_mm: 42 } }, { label: "Thin and tall", params: { radius_mm: 20 } }],
    cases: ["Slippery table", "Normal", "Grippy"], start: 1, less: "Goes sooner", more: "Steadier", reading: "tilt",
    note: "The table tilts slowly. It is sped up here until the cup moves.",
  },
  "wobbly-chair/1": {
    ask: "Can you stop the wobble without folding a napkin?", hint: "Stop it rocking on every floor",
    ideas: [{ label: "Turn it a lot", params: turns(60, 60, 60) }, { label: "Turn it a little", params: turns(20, 20, 20) }],
    cases: ["Floor A", "Floor B", "Floor C"], start: 0, less: "Steadier", more: "Wobblier", reading: "rocking",
    note: "Heights are drawn 8 times larger so you can see them. The engine used the real ones.",
  },
  "bottle-roll/1": {
    ask: "How do you stop a bottle rolling away?", hint: "Keep it on my sloping desk",
    ideas: [{ label: "A tall stack of coins", params: { weight_g: 90 } }, { label: "A few coins", params: { weight_g: 20 } }],
    cases: ["Slight slope", "Steeper", "Steepest"], start: 1, less: "Stays closer", more: "Rolls further", reading: "rolling",
    note: "Two seconds, at real speed. The orange coins are taped to the flat base, off centre.",
  },
  "chai-walk/1": {
    ask: "Why does your chai spill when you walk?", hint: "I rush to my desk with a full cup",
    ideas: [{ label: "A narrow glass", params: { mouth_mm: 60, tea_ml: 200 } }, { label: "A wide mug", params: { mouth_mm: 90, tea_ml: 200 } }],
    cases: ["Stroll", "Normal walk", "In a hurry"], start: 2, less: "Calmer", more: "Sloshier", reading: "slosh up the side",
    by: "Worked out live in your browser with small-wave theory.",
    note: "Real speed, seen from beside you as you walk. Each cup is drawn with 15 mm of room above the tea. Over the rim means it would spill. In a wide cup with little tea, take the number as rough: real tea swirls and breaks.",
  },
  "pizza-flop/1": {
    ask: "Why does your pizza slice flop, and how do you stop it?", hint: "I hate cheese on my shirt",
    ideas: [{ label: "A gentle curl", params: { curl_deg: 40 } }, { label: "A proper fold", params: { curl_deg: 120 } }],
    cases: ["Firm slice", "Normal", "Floppy"], start: 1, less: "Stiffer", more: "Floppier", reading: "droop",
    by: "Worked out live in your browser with the equation for a bending beam.",
    note: "The picture lets the weight on slowly, and the toppings are only drawn on.",
  },
  "bottle-row/1": {
    ask: "How do you stop one shampoo bottle knocking over the rest?", hint: "My shower shelf is tiny",
    ideas: [{ label: "Push them together", params: { gap_mm: 10, depth_mm: 40 } }, { label: "Spread them right out", params: { gap_mm: 210, depth_mm: 40 } },
      { label: "Buy fatter bottles", params: { gap_mm: 70, depth_mm: 60 } }],
    cases: ["Soft tap", "Normal tap", "Hard tap"], start: 1, less: "Safer", more: "Worse", reading: "knocked over",
    note: "Real speed. Each bottle is 20 cm tall.",
  },
  "door-slam/1": {
    ask: "How do you stop a door slamming by itself?", hint: "The baby is asleep next door",
    ideas: [{ label: "Leave it half open", params: { open_deg: 45 } }, { label: "Just ajar", params: { open_deg: 30 } }],
    cases: ["Slightly crooked", "Crooked", "Very crooked"], start: 1, less: "Slower", more: "Faster", reading: "speed at the edge",
    note: "Real speed. The hinges lean by 1, 2 or 3 degrees, so the door falls shut. A bag on the handle is no cure: 10 kg on a 20 kg door slows it by only 7% and makes the hit nearly twice as hard.",
  },
  "chai-cooling/1": {
    ask: "Can a cold mug steal your chai’s heat?", hint: "I drink very slowly",
    ideas: [{ label: "Warm the cup first", params: { mouth_mm: 80, wall_mm: 4, warm_c: 50 } },
      { label: "Narrow cup", params: { mouth_mm: 60, wall_mm: 4, warm_c: 0 } }],
  },
  "splash-bowl/1": {
    ask: "Can you make three streams land at a gentler angle?", hint: "Every stream should land softly",
    ideas: [{ label: "Gentle slope", params: { near_deg: 20, far_deg: 40 } }, { label: "Steep all the way", params: { near_deg: 60, far_deg: 70 } }],
  },
  "tanker/1": {
    ask: "How do you stop the water surging when a tanker brakes?", hint: "Calm the water down",
    ideas: [{ label: "One wall inside", params: { dividers: 1 } }, { label: "Four walls", params: { dividers: 4 } }],
  },
};

export const TOILET = "What shape of toilet doesn’t splash back?";
/** The question a playable challenge opens with. The toilet has no scored model, so it has no entry above. */
export const askOf = (template?: string): string => (template ? PLAIN[template]?.ask : undefined) ?? TOILET;

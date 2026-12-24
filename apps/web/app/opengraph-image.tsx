import { shareCard, size } from "../lib/shareCard";

export const alt = "Last Drop Lab. Small problems. Big experiments.";
export const contentType = "image/png";
export { size };

/** The picture for the homepage and every page without one of its own. */
export default function Image() {
  return shareCard({
    title: "Small problems. Big experiments.",
    text: "Does warming the mug keep chai hot? Can a wobbly chair be cured by turning it? Test it at home, and see if someone else can repeat it.",
    badge: "Everyday experiments", call: "Pick a problem",
  });
}

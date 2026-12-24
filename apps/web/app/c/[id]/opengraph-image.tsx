import { fetchChallenge } from "../../../lib/server";
import { shareCard, size } from "../../../lib/shareCard";

export const alt = "A Last Drop Lab challenge";
export const contentType = "image/png";
export { size };

const status: Record<string, string> = { open: "No result yet", testing: "Needs an independent repeat", replicated: "Independently repeated" };
const short = (text: string) => (text.length <= 170 ? text : `${text.slice(0, text.lastIndexOf(" ", 170))}…`);

/** The card people see when a challenge link is shared. Public data only. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const item = await fetchChallenge((await params).id);
  if (!item) return shareCard({ title: "Small problems. Big experiments.", badge: "Everyday experiments", call: "Pick a problem" });
  const won = item.best_percent && item.best_percent > 0 ? `${Math.round(item.best_percent * 10) / 10}% better than baseline` : null;
  return shareCard({
    kicker: `${item.category} / ${item.legacy ? String(item.legacy).padStart(3, "0") : "new"}`,
    title: item.title, text: short(item.brief),
    badge: won ?? status[item.status] ?? "Everyday experiments", won: Boolean(won),
    call: item.status === "open" ? "Can you solve it?" : "Can you repeat it?",
  });
}

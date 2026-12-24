import { fetchMaker } from "../../../lib/server";
import { shareCard, size } from "../../../lib/shareCard";

export const alt = "A Last Drop Lab maker";
export const contentType = "image/png";
export { size };

/** The card shown when a maker shares their record. Public numbers only. */
export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  const maker = await fetchMaker((await params).handle);
  const tile = (value: number, label: string, dark = false) => (
    <div style={{ display: "flex", flexDirection: "column", background: dark ? "#222723" : "#ffffff", color: dark ? "#f8f6ef" : "#222723",
      border: "2px solid #222723", borderRadius: 20, padding: "22px 30px", marginRight: 22, minWidth: 300 }}>
      <div style={{ display: "flex", fontSize: 84, fontWeight: 700, letterSpacing: -3 }}>{value}</div>
      <div style={{ display: "flex", fontSize: 24, letterSpacing: 2, textTransform: "uppercase" }}>{label}</div>
    </div>
  );
  return shareCard({
    title: maker ? `@${maker.handle}` : "Small problems. Big experiments.",
    badge: maker && <div style={{ display: "flex" }}>{tile(maker.repeats, "Independent repeats", true)}{tile(maker.results, "Accepted results")}</div>,
    call: "Join the lab",
  });
}

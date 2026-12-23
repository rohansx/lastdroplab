import { ImageResponse } from "next/og";
import { fetchMaker } from "../../../lib/server";

export const alt = "A Last Drop Lab maker";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The card shown when a maker shares their record. Public numbers only. */
export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const maker = await fetchMaker(handle);
  const tile = (value: number, label: string, dark = false) => (
    <div style={{ display: "flex", flexDirection: "column", background: dark ? "#192321" : "#ffffff", color: dark ? "#faf9f3" : "#192321",
      border: "2px solid #192321", borderRadius: 20, padding: "22px 30px", marginRight: 22, minWidth: 300 }}>
      <div style={{ display: "flex", fontSize: 84, fontWeight: 700, letterSpacing: -3 }}>{value}</div>
      <div style={{ display: "flex", fontSize: 24, letterSpacing: 2, textTransform: "uppercase" }}>{label}</div>
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
        background: "#faf9f3", color: "#192321", padding: 64, fontFamily: "sans-serif",
        backgroundImage: "linear-gradient(#7297ac22 2px, transparent 2px), linear-gradient(90deg, #7297ac22 2px, transparent 2px)",
        backgroundSize: "48px 48px" }}>
        <div style={{ display: "flex", alignItems: "center", fontSize: 40, fontWeight: 700, letterSpacing: -2 }}>
          <div style={{ width: 44, height: 44, borderRadius: 44, background: "#ff602c", marginRight: 16 }} />
          Last Drop Lab
        </div>
        <div style={{ display: "flex", fontSize: 108, fontWeight: 700, letterSpacing: -5 }}>
          {maker ? `@${maker.handle}` : "Small problems. Big experiments."}
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex" }}>
            {maker && tile(maker.repeats, "Independent repeats", true)}
            {maker && tile(maker.results, "Accepted results")}
          </div>
          <div style={{ display: "flex", background: "#ff602c", borderRadius: 16, padding: "16px 26px", fontSize: 34, fontWeight: 700 }}>
            Join the lab ↗
          </div>
        </div>
      </div>
    ),
    size,
  );
}

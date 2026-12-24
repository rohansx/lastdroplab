import { ImageResponse } from "next/og";
import { fetchChallenge } from "../../../lib/server";

export const alt = "A Last Drop Lab challenge";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const status: Record<string, string> = { open: "Open challenge", testing: "Needs an independent repeat", replicated: "Independently repeated" };

/** The card people see when a challenge link is shared. Public data only. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await fetchChallenge(id);
  const title = item?.title ?? "Small problems. Big experiments.";
  const won = item?.best_percent && item.best_percent > 0 ? `${Math.round(item.best_percent * 10) / 10}% better than baseline` : null;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
        background: "#f8f6ef", color: "#222723", padding: 64, fontFamily: "sans-serif",
        backgroundImage: "linear-gradient(#7297ac22 2px, transparent 2px), linear-gradient(90deg, #7297ac22 2px, transparent 2px)",
        backgroundSize: "48px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", fontSize: 40, fontWeight: 700, letterSpacing: -2 }}>
            <div style={{ width: 44, height: 44, borderRadius: 44, background: "#214ac3", marginRight: 16 }} />
            Last Drop Lab
          </div>
          {item && (
            <div style={{ display: "flex", fontSize: 24, letterSpacing: 3, textTransform: "uppercase" }}>
              {item.category} / {item.legacy ? String(item.legacy).padStart(3, "0") : "new"}
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: title.length > 28 ? 84 : 108, fontWeight: 700, letterSpacing: -5, lineHeight: 1 }}>{title}</div>
          {item && <div style={{ display: "flex", fontSize: 34, color: "#515954", marginTop: 22 }}>Measured by {item.metric}</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", background: won ? "#b9e4cc" : "#e1edf6", borderRadius: 16, padding: "16px 26px", fontSize: 36, fontWeight: 700 }}>
            {won ?? (item ? status[item.status] ?? "Everyday experiments" : "Everyday experiments")}
          </div>
          <div style={{ display: "flex", background: "#214ac3", borderRadius: 16, padding: "16px 26px", fontSize: 36, fontWeight: 700 }}>
            Can you repeat it? ↗
          </div>
        </div>
      </div>
    ),
    size,
  );
}

import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

export const size = { width: 1200, height: 630 };
// public/logo-small.svg, inlined because the image renderer cannot read the public folder
const LOGO = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20420%20420%22%20width%3D%22420%22%20height%3D%22420%22%20role%3D%22img%22%3E%3Ctitle%3ELast%20Drop%20Lab%3C%2Ftitle%3E%3Cg%20transform%3D%22translate%2822%2044%29%22%3E%3Cg%20fill%3D%22%23F8F6EF%22%20stroke%3D%22%23191916%22%20stroke-width%3D%2214%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M7%20273L160%209H217L369%20273L341%20322H35Z%20M139%20230H235L187%20145Z%22%20fill-rule%3D%22evenodd%22%2F%3E%3Cpath%20d%3D%22M7%20273H262L290%20322H35Z%20M217%209L89%20230H139L215%2099L341%20322L369%20273Z%22%20fill%3D%22%23ada99d%22%2F%3E%3Cpath%20fill%3D%22%23191916%22%20d%3D%22M187%20145L215%2099L341%20322H290Z%22%2F%3E%3C%2Fg%3E%3C%2Fg%3E%3C%2Fsvg%3E";

/** The frame of every picture shown when a link to the lab is shared. */
export function shareCard({ kicker, title, text, badge, won, call }: { kicker?: string; title: string; text?: string; badge?: ReactNode; won?: boolean; call: string }) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
        background: "#f8f6ef", color: "#222723", padding: 64, fontFamily: "sans-serif",
        backgroundImage: "linear-gradient(#7297ac22 2px, transparent 2px), linear-gradient(90deg, #7297ac22 2px, transparent 2px)",
        backgroundSize: "48px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", fontSize: 40, fontWeight: 700, letterSpacing: -2 }}>
            <img src={LOGO} width={56} height={56} alt="" style={{ marginRight: 16 }} />
            Last Drop Lab
          </div>
          {kicker && <div style={{ display: "flex", fontSize: 24, letterSpacing: 3, textTransform: "uppercase" }}>{kicker}</div>}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: title.length > 21 ? 80 : 108, fontWeight: 700, letterSpacing: -5, lineHeight: 1 }}>{title}</div>
          {text && <div style={{ display: "flex", fontSize: 34, lineHeight: 1.35, color: "#515954", marginTop: 22 }}>{text}</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          {typeof badge === "string" ? (
            <div style={{ display: "flex", background: won ? "#b9e4cc" : "#e1edf6", borderRadius: 16, padding: "16px 26px", fontSize: 36, fontWeight: 700 }}>{badge}</div>
          ) : <div style={{ display: "flex" }}>{badge}</div>}
          <div style={{ display: "flex", background: "#214ac3", color: "#ffffff", borderRadius: 16, padding: "16px 26px", fontSize: 36, fontWeight: 700 }}>{call} ↗</div>
        </div>
      </div>
    ),
    size,
  );
}

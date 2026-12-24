import type { Metadata } from "next";
import { stations, type Station } from "../../../../features/workbench/stations";
import Workbench from "../../../../features/workbench/Workbench";
import { gain } from "../../../../lib/api";
import { fetchChallenge, fetchFinding } from "../../../../lib/server";

type Props = { params: Promise<{ id: string; station?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const item = await fetchChallenge(id);   // public data only: no cookie is forwarded
  // Private or missing: the page still loads for a signed-in author, so it is kept out of search instead of 404ing.
  if (!item) return { title: "Challenge", robots: { index: false, follow: false } };
  // A confirmed challenge is shared as its finding; anything else as the best claim so far.
  const found = item.status === "replicated" ? await fetchFinding(id) : null;
  const won = found
    ? `Confirmed: ${found.design ?? "a quick comparison"}, ${gain(found).text}${gain(found).percent ? ` (${gain(found).percent})` : ""}. Measured by @${found.performer}, repeated by ${found.repeated_by.map((h) => `@${h}`).join(", ")}. `
    : item.best_percent && item.best_percent > 0 ? `Best result so far: ${Math.round(item.best_percent)}% better. ` : "";
  const description = `${won}${item.brief} Measured by: ${item.metric}. ${item.status === "open" ? "Can you solve it?" : "Can you repeat it?"}`;
  const images = [{ url: `/c/${id}/opengraph-image`, width: 1200, height: 630, alt: item.title }];
  return {
    title: item.title, description, alternates: { canonical: `/c/${id}` },
    openGraph: { title: item.title, description, images },
    twitter: { card: "summary_large_image", title: item.title, description, images },
  };
}

export default async function Page({ params }: Props) {
  const { id, station } = await params;
  const wanted = station?.[0] as Station | undefined;
  // Unknown stations fall back to the brief.
  return <Workbench id={id} station={wanted && stations.includes(wanted) ? wanted : "brief"} />;
}

import type { Metadata } from "next";
import { stations, type Station } from "../../../../features/workbench/stations";
import { dared, packed, score } from "../../../../features/workbench/score";
import Workbench from "../../../../features/workbench/Workbench";
import { PLAIN, askOf } from "../../../../features/lab3d/plain";
import { gain } from "../../../../lib/api";
import { fetchChallenge, fetchFinding } from "../../../../lib/server";

type Props = { params: Promise<{ id: string; station?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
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
  const query = await searchParams, asked = query.try;
  const target = item.model && typeof asked === "string" ? dared(item.model, asked) : null;
  const got = target && score(item.model!.template, target, item.protocol?.unit ?? "");
  if (got) {   // a dare is shared as the score to beat, with its own picture
    const title = `A friend got ${got}. Can you beat it?`, text = `${PLAIN[item.model!.template]?.ask ?? item.title} A computed model, not a measurement.`;
    const card = [{ url: `/c/${id}/card?try=${packed(item.model!, target)}`, width: 1200, height: 630, alt: title }];
    return { title, description: text, alternates: { canonical: `/c/${id}` }, openGraph: { title, description: text, images: card },
      twitter: { card: "summary_large_image", title, description: text, images: card } };
  }
  const images = [{ url: `/c/${id}/opengraph-image`, width: 1200, height: 630, alt: item.title }];
  if (item.playable && query.set) {   // sent to a friend to play with: lead with the question
    const title = askOf(item.model?.template), text = "Change it and watch what happens. A simulation, not a measurement. No sign-up.";
    const images = [{ url: `/c/${id}/card?play=1`, width: 1200, height: 630, alt: title }];
    return { title, description: text, alternates: { canonical: `/c/${id}` }, openGraph: { title, description: text, images },
      twitter: { card: "summary_large_image", title, description: text, images } };
  }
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

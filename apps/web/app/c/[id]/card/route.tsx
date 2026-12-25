import { dared, score, unitOf } from "../../../../features/workbench/score";
import { PLAIN } from "../../../../features/lab3d/plain";
import { fetchChallenge } from "../../../../lib/server";
import { shareCard } from "../../../../lib/shareCard";

/** The picture for a dare link: the score, worked out here from the settings, so a link cannot show one its design does not get. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const item = await fetchChallenge(id), model = item?.model;
  const target = model && dared(model, new URL(request.url).searchParams.get("try"));
  const result = target && score(model.template, target, item?.protocol?.unit ?? "");
  if (!item || !model || !result) {
    // Relative, because behind the proxy this server does not know its public address.
    return new Response(null, { status: 307, headers: { Location: `/c/${encodeURIComponent(id)}/opengraph-image` } });
  }
  return shareCard({
    kicker: "Model estimate / not measured", title: PLAIN[model.template]?.ask ?? item.title,
    text: Object.entries(model.inputs).map(([k, s]) => `${s.label}: ${target[k]}${unitOf(s.unit)}`).join(". "),
    badge: `A friend got ${result}`, won: true, call: "Can you beat it?",
  });
}

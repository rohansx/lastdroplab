import type { Metadata } from "next";
import type { ReactNode } from "react";
import { fetchMaker } from "../../../lib/server";

/** Link previews for a maker's public record. The page itself is rendered in the browser. */
export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const maker = await fetchMaker(handle);
  if (!maker) return { title: "Maker not found" };
  const description = `${maker.results} accepted results and ${maker.repeats} independent repeats on Last Drop Lab.`;
  return { title: `@${maker.handle}`, description, openGraph: { title: `@${maker.handle}`, description } };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}

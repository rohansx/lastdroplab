import Home from "../features/home/Home";
import { fetchChallenge } from "../lib/server";

export const dynamic = "force-dynamic";   // the hero's model comes from the API, which is not there when the site is built

/** The question on the first screen. It has to have a formula, so the score moves as soon as someone touches the slider. */
const HERO = "80";

export default async function Page() {
  return <Home hero={await fetchChallenge(HERO)} heroId={HERO} />;
}

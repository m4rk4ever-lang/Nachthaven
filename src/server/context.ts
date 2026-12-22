import { secureRng, type Rng } from "@/game/random";

/** Klok en toeval zijn vervangbaar, voor tests en de simulatie. */
export interface Ctx {
  now: () => Date;
  rng: Rng;
}

export const liveCtx: Ctx = { now: () => new Date(), rng: secureRng };

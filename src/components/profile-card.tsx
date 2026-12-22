import { PLAYER_TYPES } from "@/config/balance";
import type { Player } from "@/generated/prisma/client";
import { formatDate, formatNumber } from "@/game/format";
import { rankProgress } from "@/game/ranks";
import { membershipOf } from "@/server/family";
import { Panel } from "./ui";

export async function ProfileCard({ player }: { player: Player }) {
  const membership = await membershipOf(player.id);
  const facts = [
    ["Rang", rankProgress(player.rankPoints).name],
    ["Type", PLAYER_TYPES[player.type].name + (player.isBot ? " (computerspeler)" : "")],
    ["Power", formatNumber(player.power)],
    ["Familie", membership?.family.name ?? "Geen"],
    ["Moordpunten", formatNumber(player.murderPoints)],
    ["Keer gestorven", formatNumber(player.deaths)],
    ["Speelt sinds", formatDate(player.createdAt)],
  ];
  return (
    <Panel>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-mist">{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {player.bio && <p className="mt-4 border-t border-lijn pt-4 break-words whitespace-pre-wrap">{player.bio}</p>}
    </Panel>
  );
}

import { formatDateTime } from "@/game/format";
import { recentGames, type GameLogKind } from "@/server/game-log";
import { Panel } from "./ui";

export async function LogPanel({ kinds, title = "Laatste uitslagen" }: { kinds: GameLogKind[]; title?: string }) {
  const rows = await recentGames(kinds);
  if (rows.length === 0) return null;
  return (
    <Panel title={title} flush>
      <table className="tabel">
        <tbody>
          {rows.map((r) => (
            <tr key={String(r.id)}>
              <td className="align-top whitespace-nowrap text-mist">{formatDateTime(r.createdAt).slice(-5)}</td>
              <td className="w-full">{r.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

import { resendVerificationAction } from "@/app/actions";
import { ActionForm, Submit } from "@/components/forms";
import { Menu, SectionTabs } from "@/components/menu";
import { StatusBar } from "@/components/status-bar";
import { ownerAllowed } from "@/server/owner";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export default async function GameLayout({ children }: { children: React.ReactNode }) {
  const { user, player } = await requireSession();
  const overview = await getOverview(player.id);
  return (
    <div className="min-h-dvh md:flex">
      <Menu owner={ownerAllowed(user)} />
      <div className="min-w-0 flex-1">
        <div className="border-b border-lijn bg-kade md:sticky md:top-0 md:z-10">
          <StatusBar overview={overview} />
        </div>
        <SectionTabs />
        <main className="mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">{children}</main>
        {!user.emailVerifiedAt && (
          <aside className="mx-auto max-w-4xl px-4 pb-8 md:px-8">
            <ActionForm action={resendVerificationAction} className="grid gap-3 border-t border-lijn pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-mist">
                <p>Bevestig je e-mailadres om geld over te maken. Je hebt een link gekregen.</p>
                <Submit quiet>Nieuwe link sturen</Submit>
              </div>
            </ActionForm>
          </aside>
        )}
      </div>
    </div>
  );
}

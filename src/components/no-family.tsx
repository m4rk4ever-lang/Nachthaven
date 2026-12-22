import Link from "next/link";
import { PageTitle, Panel } from "./ui";

export function NoFamily() {
  return (
    <>
      <PageTitle scene="familie" title="Familie">Je zit nog niet in een familie.</PageTitle>
      <Panel>
        <p>
          Meld je aan bij een familie of richt er zelf een op.{" "}
          <Link href="/families" className="link">
            Bekijk alle families
          </Link>
        </p>
      </Panel>
    </>
  );
}

import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { SITE } from "@/config/site";

interface Mail {
  to: string;
  subject: string;
  text: string;
}

/**
 * MAIL_OUTBOX_DIR schrijft mail naar een bestand (tests en lokaal zonder Mailpit).
 * Anders gaat mail via SMTP_URL.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const outbox = process.env.MAIL_OUTBOX_DIR;
  if (outbox) {
    await mkdir(outbox, { recursive: true });
    await appendFile(path.join(outbox, "outbox.jsonl"), `${JSON.stringify(mail)}\n`);
    return;
  }
  const url = process.env.SMTP_URL;
  if (!url) throw new Error("Stel SMTP_URL of MAIL_OUTBOX_DIR in.");
  await nodemailer
    .createTransport(url)
    .sendMail({ ...mail, from: process.env.MAIL_FROM ?? `${SITE.name} <noreply@localhost>` });
}

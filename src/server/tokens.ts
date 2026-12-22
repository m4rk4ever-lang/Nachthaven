import { createHash, createHmac, randomBytes } from "node:crypto";
import { env } from "./env";

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** IP-adressen slaan we nooit leesbaar op. */
export const hashAddress = (address: string) =>
  createHmac("sha256", env.appSecret).update(address).digest("hex").slice(0, 32);

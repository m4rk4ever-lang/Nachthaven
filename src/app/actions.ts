"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  checkLogin,
  register,
  resetPassword,
  sendReset,
  sendVerification,
  verifyEmail,
} from "@/server/account";
import type { ActionResult } from "@/server/action";
import { moveBetweenOwnAccounts, transferToPlayer } from "@/server/bank";
import { buyOffBounty, placeBounty, revealBounty } from "@/server/bounty";
import { buyCar, buyItem, handleCar, stealCar } from "@/server/cars";
import { attack, buyBullets, hireDetective, murder, practice, shootPolice } from "@/server/combat";
import { buyObject, buyTickets, play, playHand, setMaxBet } from "@/server/casino";
import { attackSpot, buildOnSpot, buyJet, buyLand, buyMaterial, buyProperty, buySpot, collectLand, collectSpots, robLand, upgradeProperty } from "@/server/estate";
import { buyListing, cancelListing, createListing, tradeStock } from "@/server/market";
import { getReady, invite, joinLobby, leaveLobby, openLobby, startLobby } from "@/server/lobby";
import { accept, challenge, streetRace, tuneCar, withdraw } from "@/server/race";
import { liveCtx } from "@/server/context";
import { commitCrime } from "@/server/crime";
import {
  applyToFamily, attackFamily, build, crushCar, depositToFamily, disbandFamily, foundFamily, handleApplication, leaveFamily, manageMember, payMember, postOnForum, setFamilyBio, setWage,
} from "@/server/family";
import type { FamilyRoleId } from "@/config/balance";
import { GameError } from "@/server/errors";
import { helpPrisoner } from "@/server/jail";
import { useOwnerTool } from "@/server/owner";
import { limit } from "@/server/rate-limit";
import { buyHome, buyProtection, comeOut, heal, hide, hireGuard, setHeir } from "@/server/safety";
import { acceptFriend, removeFriend, requestFriend, updateBio } from "@/server/social";
import { collectPimpIncome, pimp, placeWindows, smuggle, travel } from "@/server/trade";
import { hashAddress } from "@/server/tokens";
import { asPlayer, endSession, respond, startSession, visitorKey } from "@/server/web";

export type FormState = ActionResult | null;

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};
const OK: ActionResult = { tone: "goed", message: "" };
const refreshAll = () => revalidatePath("/", "layout");

// --- Account ---------------------------------------------------------------

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await respond(async () => {
    await limit(liveCtx, "register", await visitorKey());
    const { userId } = await register(liveCtx, {
      name: text(form, "name"),
      email: text(form, "email"),
      password: text(form, "password"),
      type: text(form, "type"),
      adult: form.get("adult") === "on",
      referrer: text(form, "referrer"),
    });
    await startSession(userId);
    // Lukt mailen niet, dan is het account er toch. De speler kan een nieuwe link vragen.
    await sendVerification(liveCtx, userId).catch(console.error);
    return OK;
  });
  if (result.tone !== "goed") return result;
  redirect("/misdaad");
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await respond(async () => {
    const email = text(form, "email");
    await limit(liveCtx, "loginPerAddress", await visitorKey());
    await limit(liveCtx, "loginPerEmail", hashAddress(email.trim().toLowerCase()));
    await startSession(await checkLogin(email, text(form, "password")));
    return OK;
  });
  if (result.tone !== "goed") return result;
  redirect("/hoofdkwartier");
}

export async function logoutAction() {
  await endSession();
  redirect("/");
}

export async function forgotAction(_: FormState, form: FormData): Promise<FormState> {
  return respond(async () => {
    const email = text(form, "email");
    await limit(liveCtx, "resetPerAddress", await visitorKey());
    await limit(liveCtx, "resetPerEmail", hashAddress(email.trim().toLowerCase()));
    // Niet wachten en niets verraden: het antwoord is altijd gelijk.
    void sendReset(liveCtx, email).catch(console.error);
    return { tone: "goed", message: "Als dit adres bij ons bekend is, krijg je een e-mail met een link." };
  });
}

export async function resetAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await respond(async () => {
    await limit(liveCtx, "resetPerAddress", await visitorKey());
    await resetPassword(liveCtx, text(form, "token"), text(form, "password"));
    return OK;
  });
  if (result.tone !== "goed") return result;
  redirect("/inloggen?hersteld=1");
}

export async function verifyAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await respond(async () => {
    await verifyEmail(liveCtx, text(form, "token"));
    return { tone: "goed", message: "Je e-mailadres is bevestigd. Je kunt nu geld overmaken." };
  });
  refreshAll();
  return result;
}

export async function resendVerificationAction(): Promise<FormState> {
  return asPlayer(async ({ user }) => {
    await limit(liveCtx, "verifyMail", user.id);
    await sendVerification(liveCtx, user.id);
    return { tone: "goed", message: "Nieuwe link verstuurd. Kijk ook bij ongewenste e-mail." };
  });
}

// --- Spel ------------------------------------------------------------------

export async function crimeAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await asPlayer(({ player }) =>
    commitCrime(liveCtx, { playerId: player.id, crimeId: text(form, "crimeId"), key: text(form, "key"), kind: form.get("kind") === "kidnap" ? "kidnap" : "crime" }),
  );
  refreshAll();
  return result;
}

export async function moveAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await asPlayer(({ player }) =>
    moveBetweenOwnAccounts(liveCtx, form.get("direction") === "withdraw" ? "withdraw" : "deposit", {
      playerId: player.id,
      amount: text(form, "amount"),
      key: text(form, "key"),
    }),
  );
  refreshAll();
  return result;
}

export async function transferAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await asPlayer(({ player }) =>
    transferToPlayer(liveCtx, {
      playerId: player.id,
      recipient: text(form, "recipient"),
      amount: text(form, "amount"),
      key: text(form, "key"),
    }),
  );
  refreshAll();
  return result;
}

/** Alle overige spelacties. `do` bepaalt de actie, `id` waarop. Elke functie controleert zelf de invoer. */
export async function playAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await asPlayer(({ player, user }) => {
    const base = { playerId: player.id, key: text(form, "key") };
    const [action = "", id = ""] = text(form, "do").split(":");
    switch (action) {
      case "steal": return stealCar(liveCtx, base);
      case "buyItem": return buyItem(liveCtx, { ...base, itemId: id, amount: text(form, `amount-${id}`) || "1" });
      case "buyCar": return buyCar(liveCtx, { ...base, modelId: id });
      case "sellCar": return handleCar(liveCtx, { ...base, carId: id, what: "sell" });
      case "repairCar": return handleCar(liveCtx, { ...base, carId: id, what: "repair" });
      case "breakout": return helpPrisoner(liveCtx, { ...base, targetId: id, how: "breakout" });
      case "buyout": return helpPrisoner(liveCtx, { ...base, targetId: id, how: "buyout" });
      case "travel": return travel(liveCtx, { ...base, country: id });
      case "buy": return smuggle(liveCtx, { ...base, goodId: id, amount: text(form, "amount"), what: "buy" });
      case "sell": return smuggle(liveCtx, { ...base, goodId: id, amount: text(form, "amount"), what: "sell" });
      case "pimp": return pimp(liveCtx, base);
      case "collect": return collectPimpIncome(liveCtx, base);
      case "windows": return placeWindows(liveCtx, { ...base, windows: text(form, "windows") });
      case "attack": return attack(liveCtx, { ...base, targetName: id });
      case "murder": return murder(liveCtx, { ...base, targetName: text(form, "target"), bullets: text(form, "bullets") });
      case "detective": return hireDetective(liveCtx, { ...base, targetName: text(form, "target"), hours: text(form, "hours") });
      case "range": return practice(liveCtx, base);
      case "bullets": return buyBullets(liveCtx, { ...base, amount: text(form, "amount") });
      case "police": return shootPolice(liveCtx, base);
      case "heal": return heal(liveCtx, base);
      case "protect": return buyProtection(liveCtx, base);
      case "hide": return hide(liveCtx, { ...base, hours: id });
      case "comeOut": return comeOut(liveCtx, base);
      case "home": return buyHome(liveCtx, { ...base, homeId: id });
      case "guard": return hireGuard(liveCtx, base);
      case "heir": return setHeir(liveCtx, { ...base, name: text(form, "name") });
      case "bounty": return placeBounty(liveCtx, { ...base, targetName: text(form, "target"), amount: text(form, "amount"), anonymous: form.get("anonymous") === "on" });
      case "buyOff": return buyOffBounty(liveCtx, { ...base, id });
      case "reveal": return revealBounty(liveCtx, { ...base, id });
      case "familyFound": return foundFamily(liveCtx, { ...base, name: text(form, "name") });
      case "familyApply": return applyToFamily(liveCtx, { ...base, name: id });
      case "familyAccept": return handleApplication(liveCtx, { ...base, id, accept: true });
      case "familyReject": return handleApplication(liveCtx, { ...base, id, accept: false });
      case "familyKick": return manageMember(liveCtx, { ...base, id, what: "kick" });
      case "familyRole": return manageMember(liveCtx, { ...base, id, what: text(form, `role-${id}`) as FamilyRoleId });
      case "familyLeave": return leaveFamily(liveCtx, base);
      case "familyDisband": return disbandFamily(liveCtx, base);
      case "familyDeposit": return depositToFamily(liveCtx, { ...base, name: text(form, "name"), amount: text(form, "amount") });
      case "familyPay": return payMember(liveCtx, { ...base, name: text(form, "name"), amount: text(form, "amount") });
      case "familyBuild": return build(liveCtx, { ...base, what: id, amount: text(form, `amount-${id}`) });
      case "familyWage": return setWage(liveCtx, { ...base, amount: text(form, "amount") });
      case "familyBio": return setFamilyBio(liveCtx, { ...base, bio: text(form, "bio") });
      case "familyAttack": return attackFamily(liveCtx, { ...base, name: text(form, "name"), bullets: text(form, "bullets") });
      case "familyPost": return postOnForum(liveCtx, { ...base, topicId: id, title: text(form, "title"), body: text(form, "body") });
      case "crush": return crushCar(liveCtx, { ...base, carId: id });
      case "lobbyOpen": return openLobby(liveCtx, { ...base, kind: id, stake: text(form, "stake"), inviteOnly: form.get("inviteOnly") === "on" });
      case "lobbyJoin": {
        const [lobbyId = "", role = ""] = id.split("/");
        return joinLobby(liveCtx, { ...base, id: lobbyId, role });
      }
      case "lobbyInvite": return invite(liveCtx, { ...base, name: text(form, "name") });
      case "lobbyReady": return getReady(liveCtx, { ...base, choice: Object.fromEntries(["rifles", "bullets", "tool", "carId"].map((k) => [k, text(form, k)])) });
      case "lobbyLeave": return leaveLobby(liveCtx, base);
      case "lobbyStart": return startLobby(liveCtx, { ...base, shares: form.getAll("share").map(String) });
      case "casinoPlay": return play(liveCtx, { ...base, game: id, bet: text(form, "bet"), pick: text(form, "pick") });
      case "casinoMove": return playHand(liveCtx, { ...base, move: id, hold: form.getAll("hold").map(String) });
      case "casinoBuy": return buyObject(liveCtx, { ...base, game: id });
      case "casinoMax": return setMaxBet(liveCtx, { ...base, game: id, amount: text(form, "amount") });
      case "tickets": return buyTickets(liveCtx, { ...base, amount: text(form, "amount") });
      case "street": return streetRace(liveCtx, { ...base, carId: text(form, "carId"), amount: text(form, "amount") });
      case "tune": {
        const [carId = "", part = ""] = id.split("/");
        return tuneCar(liveCtx, { ...base, carId, part });
      }
      case "raceOpen": return challenge(liveCtx, { ...base, kind: "RACE", amount: text(form, "amount"), carId: text(form, "carId"), forCar: form.get("forCar") === "on" });
      case "armOpen": return challenge(liveCtx, { ...base, kind: "ARM", amount: id, carId: "", forCar: false });
      case "accept": return accept(liveCtx, { ...base, id, carId: text(form, "carId") });
      case "withdraw": return withdraw(liveCtx, { ...base, id });
      case "material": return buyMaterial(liveCtx, { ...base, id, amount: text(form, `amount-${id}`) });
      case "propertyBuy": return buyProperty(liveCtx, { ...base, kind: id });
      case "propertyUp": return upgradeProperty(liveCtx, { ...base, kind: id });
      case "spotBuy": return buySpot(liveCtx, { ...base, number: id });
      case "spotBuild": return buildOnSpot(liveCtx, { ...base, number: id });
      case "spotAttack": return attackSpot(liveCtx, { ...base, number: id });
      case "spotCollect": return collectSpots(liveCtx, base);
      case "landBuy": return buyLand(liveCtx, base);
      case "landCollect": return collectLand(liveCtx, base);
      case "landJet": return buyJet(liveCtx, base);
      case "landRob": return robLand(liveCtx, base);
      case "stockBuy": return tradeStock(liveCtx, { ...base, stockId: id, amount: text(form, `amount-${id}`), what: "buy" });
      case "stockSell": return tradeStock(liveCtx, { ...base, stockId: id, amount: text(form, `amount-${id}`), what: "sell" });
      case "offer": return createListing(liveCtx, { ...base, what: text(form, "what"), amount: text(form, "amount"), price: text(form, "price") });
      case "marketBuy": return buyListing(liveCtx, { ...base, id });
      case "marketCancel": return cancelListing(liveCtx, { ...base, id });
      case "owner": return useOwnerTool(liveCtx, { ...base, user, tool: id, value: text(form, "value") });
      default: throw new GameError("Onbekende actie.");
    }
  });
  refreshAll();
  return result;
}

// --- Sociaal ---------------------------------------------------------------

export async function friendAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await asPlayer(({ player }) => {
    const id = text(form, "id");
    if (form.get("do") === "accept") return acceptFriend(player.id, id);
    if (form.get("do") === "remove") return removeFriend(player.id, id);
    return requestFriend(liveCtx, player.id, text(form, "name"));
  });
  refreshAll();
  return result;
}

export async function bioAction(_: FormState, form: FormData): Promise<FormState> {
  const result = await asPlayer(({ player }) => updateBio(player.id, text(form, "bio")));
  refreshAll();
  return result;
}

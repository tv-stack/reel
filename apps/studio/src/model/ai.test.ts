import { expect, test } from "vitest";
import { aiSites, DEFAULT_AI_SITES, MAX_URL, REEL_PROMPT, siteLink } from "./ai.ts";

test("a site with a prompt address opens with the prompt in it; others, or a prompt too long, copy it", () => {
  const chat = { name: "Chat", url: "https://chat.example/", query: "https://chat.example/?q={prompt}" };
  expect(siteLink(chat, "Make a title & more")).toEqual({ href: "https://chat.example/?q=Make%20a%20title%20%26%20more", copy: false });
  expect(siteLink({ name: "Plain", url: "https://plain.example/app" }, "x")).toEqual({ href: "https://plain.example/app", copy: true });
  expect(siteLink(chat, "x".repeat(MAX_URL))).toEqual({ href: "https://chat.example/", copy: true });
  // The standard prompt and a short request fit in an address.
  expect(siteLink(chat, `${REEL_PROMPT}\n\nMake it blue`).copy).toBe(false);
});

test("the studio's site list takes https entries only, else the defaults", () => {
  expect(aiSites(undefined)).toBe(DEFAULT_AI_SITES);
  expect(aiSites([{ name: "Bad", url: "http://x" }])).toBe(DEFAULT_AI_SITES);
  expect(aiSites([{ name: "Ok", url: "https://ok.example/", query: "https://ok.example/?p={prompt}" }, { name: "No" }])).toEqual([{ name: "Ok", url: "https://ok.example/", query: "https://ok.example/?p={prompt}" }]);
  expect(DEFAULT_AI_SITES.every((s) => s.url.startsWith("https://") && (!s.query || s.query.includes("{prompt}")))).toBe(true);
});

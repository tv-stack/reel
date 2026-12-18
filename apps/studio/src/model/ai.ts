// Ask AI: the chat sites the panel offers (a studio option, with these defaults) and how each opens
// with the prompt. A site that reads its prompt from the address gets it there; any other (or a
// prompt too long for an address) gets it on the clipboard, and the site opens to paste it.
export { buildPrompt, REEL_PROMPT, type PromptInput } from "../../../../packages/reel/src/shared/prompt.ts";

export interface AiSite {
  /** The name on its button. */
  name: string;
  /** The page a new chat starts on. */
  url: string;
  /** The address with the prompt in it, `{prompt}` where it goes; none when the site has no such address. */
  query?: string;
}

export const DEFAULT_AI_SITES: readonly AiSite[] = [
  { name: "ChatGPT", url: "https://chatgpt.com/", query: "https://chatgpt.com/?q={prompt}" },
  { name: "Claude", url: "https://claude.ai/new", query: "https://claude.ai/new?q={prompt}" },
  { name: "Gemini", url: "https://gemini.google.com/app" },
  { name: "Grok", url: "https://grok.com/", query: "https://grok.com/?q={prompt}" },
  { name: "Perplexity", url: "https://www.perplexity.ai/", query: "https://www.perplexity.ai/search?q={prompt}" },
  { name: "Le Chat", url: "https://chat.mistral.ai/chat", query: "https://chat.mistral.ai/chat?q={prompt}" },
];

/** The longest address a prompt goes in: many servers refuse a request line over 8 KB. */
export const MAX_URL = 8000;

/** How to open `site` with `prompt`: the address, and whether the prompt goes on the clipboard first. */
export function siteLink(site: AiSite, prompt: string): { href: string; copy: boolean } {
  if (site.query) {
    const href = site.query.replace("{prompt}", encodeURIComponent(prompt));
    if (href.length <= MAX_URL) return { href, copy: false };
  }
  return { href: site.url, copy: true };
}

/** Sites from a studio option: the entries with a name and an https address (else the defaults). */
export function aiSites(given: unknown): readonly AiSite[] {
  if (!Array.isArray(given)) return DEFAULT_AI_SITES;
  const ok = given.filter(
    (s): s is AiSite =>
      !!s && typeof s === "object" && typeof (s as AiSite).name === "string" && String((s as AiSite).url).startsWith("https://") && ((s as AiSite).query === undefined || /^https:\/\/.*\{prompt\}/.test(String((s as AiSite).query))),
  );
  return ok.length ? ok : DEFAULT_AI_SITES;
}

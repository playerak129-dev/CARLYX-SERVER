import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { AdapterStatus, ApprovedAction, EnvironmentAdapter } from "../types.js";

export interface BrowserAdapterOptions {
  enabled?: boolean;
  allowedOrigins: string[];
  allowLocalhostForTests?: boolean;
  timeoutMs?: number;
}

const MAX_TIMEOUT_MS = 15_000;
const SELECTOR_LIMIT = 500;

function parseOrigin(value: string, allowLocalhost: boolean): string {
  const url = new URL(value);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Allowed browser origins must be bare origins.");
  }
  if (url.protocol !== "https:" && !(allowLocalhost && local && url.protocol === "http:")) {
    throw new Error("Browser origins must use HTTPS; HTTP is allowed only for local fixtures.");
  }
  return url.origin;
}

function validateTarget(raw: unknown, allowedOrigins: Set<string>): URL {
  if (typeof raw !== "string" || raw.length < 1 || raw.length > 2048) {
    throw new Error("A bounded URL string is required.");
  }
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Unsupported URL protocol.");
  if (url.username || url.password) throw new Error("URL credentials are not permitted.");
  if (!allowedOrigins.has(url.origin)) throw new Error("Target origin is not allowlisted.");
  return url;
}

function validateSelector(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim().length === 0 || raw.length > SELECTOR_LIMIT) {
    throw new Error("A non-empty, bounded selector is required.");
  }
  return raw;
}

/**
 * Disposable Playwright adapter. It is disabled unless explicitly enabled and
 * permits only exact configured origins. The first CARLYX milestone enables
 * localhost fixtures only; public-domain execution remains out of scope.
 */
export class BrowserAdapter implements EnvironmentAdapter {
  readonly providerId = "browser-playwright";
  readonly kind = "browser" as const;
  private readonly enabled: boolean;
  private readonly allowedOrigins: Set<string>;
  private readonly timeoutMs: number;
  private readonly allowLocalhostForTests: boolean;

  constructor(options: BrowserAdapterOptions) {
    this.allowLocalhostForTests = options.allowLocalhostForTests ?? false;
    this.allowedOrigins = new Set(options.allowedOrigins.map(origin => parseOrigin(origin, this.allowLocalhostForTests)));
    this.enabled = options.enabled ?? false;
    this.timeoutMs = Math.max(1, Math.min(options.timeoutMs ?? 8_000, MAX_TIMEOUT_MS));
  }

  async status(): Promise<AdapterStatus> {
    return {
      availability: this.enabled ? "ready" : "unavailable",
      message: this.enabled
        ? "Playwright adapter enabled for explicitly allowlisted origins only."
        : "Browser adapter is disabled by default; no browser actions can execute.",
      checkedAt: new Date().toISOString()
    };
  }

  async execute(action: ApprovedAction): Promise<{ accepted: boolean; reason: string }> {
    if (!this.enabled) return { accepted: false, reason: "Browser adapter is disabled." };
    if (!this.allowedOrigins.size) return { accepted: false, reason: "No browser origin is allowlisted." };

    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    try {
      browser = await chromium.launch({ headless: true });
      context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
      const page = await context.newPage();
      page.setDefaultTimeout(this.timeoutMs);
      await context.route("**/*", async route => {
        try {
          const requestUrl = new URL(route.request().url());
          if (!this.allowedOrigins.has(requestUrl.origin)) {
            await route.abort("blockedbyclient");
            return;
          }
          await route.continue();
        } catch {
          await route.abort("blockedbyclient");
        }
      });
      await this.perform(page, action);
      return { accepted: true, reason: "Browser action completed; independent verification is still required." };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : "Browser worker failed." };
    } finally {
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    }
  }

  private async perform(page: Page, action: ApprovedAction): Promise<void> {
    if (action.command === "browser_navigate") {
      const target = validateTarget(action.parameters.url, this.allowedOrigins);
      await page.goto(target.toString(), { waitUntil: "domcontentloaded", timeout: this.timeoutMs });
      return;
    }
    if (action.command === "browser_read_text") {
      const targetUrl = validateTarget(action.parameters.url, this.allowedOrigins);
      await page.goto(targetUrl.toString(), { waitUntil: "domcontentloaded", timeout: this.timeoutMs });
      const selector = validateSelector(action.parameters.selector);
      const target = page.locator(selector);
      await target.first().waitFor({ state: "visible", timeout: this.timeoutMs });
      await target.first().innerText({ timeout: this.timeoutMs });
      return;
    }
    if (action.command === "browser_click") {
      const targetUrl = validateTarget(action.parameters.url, this.allowedOrigins);
      await page.goto(targetUrl.toString(), { waitUntil: "domcontentloaded", timeout: this.timeoutMs });
      const selector = validateSelector(action.parameters.selector);
      const target = page.locator(selector);
      await target.first().waitFor({ state: "visible", timeout: this.timeoutMs });
      await target.first().click({ timeout: this.timeoutMs });
      return;
    }
    throw new Error("Unsupported browser command.");
  }
}

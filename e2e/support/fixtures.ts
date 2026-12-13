import {
  test as base,
  expect,
  type BrowserContext,
  type Dialog,
  type Locator,
  type Page,
} from "@playwright/test";
import { Api, sessionCookie, sessionState } from "./api.ts";
import { TARGETS, webUrl, type Account, type Target, type TargetName } from "./env.ts";

// TEST FIXTURE
// `open(account)` gives a page already logged in as that person, in a browser context of its own, so one test can
// play the customer and the manager side by side like two windows. `open()` gives a visitor. Contexts and API
// clients close after each test. The `target` option says which test API the project runs against.

export interface TestOptions {
  target: TargetName;
}

interface Fixtures {
  site: Target;
  open: (account?: Account) => Promise<Page>;
}

export const test = base.extend<TestOptions & Fixtures>({
  target: ["main", { option: true }],
  site: async ({ target }, use) => {
    await use(TARGETS[target]);
  },
  open: async ({ browser, site }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (account) => {
      const storageState = account ? sessionState(await sessionCookie(account, site)) : undefined;
      const context = await browser.newContext({ baseURL: webUrl(site), storageState });
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
    await Api.disposeAll();
  },
});

export { expect };

// Answers the next browser dialogs in order: a text accepts a prompt with it, `true` accepts a confirm, and `null`
// cancels. The handler removes itself after the last answer.
export function answerDialogs(page: Page, ...answers: (string | true | null)[]): void {
  const queue = [...answers];
  const handler = async (dialog: Dialog) => {
    const answer = queue.shift();
    if (queue.length === 0) page.off("dialog", handler);
    if (answer === null) await dialog.dismiss();
    else await dialog.accept(answer === true || answer === undefined ? undefined : answer);
  };
  page.on("dialog", handler);
}

// The table row that contains the text, for clicking a button in that row. The scope may be the page or a card.
export function row(scope: Page | Locator, text: string | RegExp) {
  return scope.getByRole("row").filter({ hasText: text });
}

// Matches "#12" but not "#123", for finding a row by the id it shows.
export function idText(id: number): RegExp {
  return new RegExp(`#${id}(?!\\d)`);
}

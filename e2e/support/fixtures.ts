import { test as base, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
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

// Answers the next in-app dialogs in order, as they open: a text fills the prompt's field and confirms, `true`
// confirms, and `null` cancels. Answers wait in one queue per page, so a later call never takes a dialog an
// earlier call is still waiting for. A step that waits for the result of the dialog fails on its own if the
// dialog never opens.
const dialogQueues = new WeakMap<Page, Promise<void>>();

export function answerDialogs(page: Page, ...answers: (string | true | null)[]): void {
  const previous = dialogQueues.get(page) ?? Promise.resolve();
  const next = previous.then(async () => {
    for (const answer of answers) await answerDialog(page, answer);
  });
  dialogQueues.set(
    page,
    next.catch(() => undefined),
  );
}

async function answerDialog(page: Page, answer: string | true | null): Promise<void> {
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const opened = await dialog.elementHandle();
  if (answer === null) {
    await dialog.getByRole("button", { name: "Cancel" }).click();
  } else {
    if (typeof answer === "string") await dialog.getByRole("textbox").fill(answer);
    await dialog.locator('button[type="submit"]').click();
  }
  // The next dialog may open at once in a new element, so this waits for this one to go, not for no dialog.
  await opened?.waitForElementState("hidden");
}

// The table row that contains the text, for clicking a button in that row. The scope may be the page or a card.
export function row(scope: Page | Locator, text: string | RegExp) {
  return scope.getByRole("row").filter({ hasText: text });
}

// Matches "#12" but not "#123", for finding a row by the id it shows.
export function idText(id: number): RegExp {
  return new RegExp(`#${id}(?!\\d)`);
}

import type { Page } from "@playwright/test";

// PAGE PARTS
// Locators for pieces that several specs read, found from the visible text around them.

// The status badge of a booking page: it sits beside the "Booking #id" line of the summary card, before the
// timeline, which repeats older statuses.
export function bookingStatus(page: Page, bookingId: number) {
  return page
    .getByText(`Booking #${bookingId}`, { exact: true })
    .and(page.locator("p"))
    .locator("xpath=../..");
}

export function timelineEntries(page: Page) {
  return page.getByRole("heading", { name: "Timeline" }).locator("xpath=..").getByRole("listitem");
}

// A card found by its heading, for buttons and text inside it.
export function card(page: Page, heading: string | RegExp) {
  return page.getByRole("heading", { name: heading }).locator("xpath=..");
}

// How the pages show a date in Manila time: `2026-12-20` shows as `Dec 20, 2026`.
export function shownDate(date: string): string {
  return new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(
    new Date(`${date}T00:00:00+08:00`),
  );
}

// The invoice card: its heading sits inside the header row, two levels below the card.
export function invoiceCard(page: Page) {
  return page.getByRole("heading", { level: 2, name: /^Invoice INV-/ }).locator("xpath=../../..");
}

// The figure beside a label in the invoice totals, such as "Balance due".
export function invoiceFigure(page: Page, label: string) {
  return invoiceCard(page).getByText(label, { exact: true }).locator("xpath=following-sibling::dd[1]");
}

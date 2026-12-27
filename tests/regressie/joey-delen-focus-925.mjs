import { test, expect } from "@playwright/test";

export function testDelenFocus(serveer, artikelid, item) {
  test("handmatig delen selecteert de link en laat toetsenbordnavigatie toe", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: async () => { throw new Error("geweigerd"); } });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("geweigerd"); } } });
    });
    await serveer(page);
    await page.goto(`/#/bericht/${artikelid().artikelId(item)}`);
    const knop = page.getByRole("button", { name: "Deel dit bericht" });
    await knop.focus();
    await page.keyboard.press("Enter");
    const invoer = page.getByRole("textbox", { name: "Link om handmatig te kopiëren" });
    await expect(invoer).toBeFocused();
    await expect(invoer).toHaveAccessibleDescription("Kopieer handmatig met Ctrl+C of Command+C. De link werkt tot 06.00 uur Nederlandse tijd op de dag na de nieuwsdag. Daarna opent de homepage.");
    const waarde = await invoer.inputValue();
    expect(waarde).toBe(`https://nieuwsinkort.nl${artikelid().artikelPad(item, new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" }))}`);
    expect(await invoer.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(waarde);
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Tab");
    await expect(invoer).not.toBeFocused();
    const focusNaTab = await page.evaluateHandle(() => document.activeElement);
    // Focus-lezen staat in de leesinstellingen (#2612): klap het menu open zonder de focus te verplaatsen.
    await page.evaluate(() => { document.querySelector(".leesinstellingen").open = true; });
    const schakelaar = page.getByRole("switch", { name: "Focus-lezen" });
    await schakelaar.evaluate((el) => el.click());
    await expect(schakelaar).toHaveAttribute("aria-checked", "true");
    expect(await focusNaTab.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.press("Shift+Tab");
    await expect(invoer).toBeFocused();
  });

  test("annuleren van delen blijft stil", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: async () => { throw new DOMException("", "AbortError"); } });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("mag niet worden aangeroepen"); } } });
    });
    await serveer(page);
    await page.goto(`/#/bericht/${artikelid().artikelId(item)}`);
    await page.getByRole("button", { name: "Deel dit bericht" }).click();
    await expect(page.locator(".deel-melding")).toBeEmpty();
    await expect(page.getByRole("textbox", { name: "Link om handmatig te kopiëren" })).toHaveCount(0);
  });
}

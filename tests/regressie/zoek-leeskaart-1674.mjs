import { expect } from "@playwright/test";

// #1674: zoeken onderbrak de leesstand en wissen opende het gewone overzicht.
export async function testTerugNaarLeeskaart(page, zoekFixture) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await zoekFixture(page);
  await page.getByRole("button", { name: "Eén voor één lezen" }).click();
  await page.getByRole("button", { name: "Volgend bericht" }).click();
  const teller = page.locator(".nf-pos .tnum");
  await expect(teller).toHaveText(/^2\//);
  const kaart = page.locator(".nf .nc").nth(1);
  const id = await kaart.getAttribute("data-id");
  expect(id).toBeTruthy();

  await page.keyboard.press("Control+k");
  const veld = page.getByRole("searchbox");
  await expect(veld).toBeFocused();
  await expect(teller).toHaveText(/^2\//);
  for (const afsluiting of ["wissen", "Escape"]) {
    await veld.fill("vuurwerk");
    await expect(page.locator("#zoek-resultaten mark").first()).toBeVisible();
    await expect(teller).toHaveCount(0);
    if (afsluiting === "wissen") await veld.fill("");
    else await veld.press("Escape");
    await expect(teller).toHaveText(/^2\//);
    await expect(kaart).toHaveAttribute("data-id", id);
    await expect(kaart.locator(".nc-title")).toBeInViewport();
  }
}

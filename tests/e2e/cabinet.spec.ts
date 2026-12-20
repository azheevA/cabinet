import { expect, test } from "@playwright/test";

test.describe("buyer cabinet", () => {
  test("shows the supplied order, matching state, total and pending row", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "№ 853933" })).toBeVisible();
    await expect(
      page
        .getByRole("table")
        .getByText("Труба НПВХ для наружной канализации SN4 Ду110, 3 м", {
          exact: true,
        }),
    ).toBeVisible();
    await expect(
      page.getByText("Позиция 10 пока без предложения"),
    ).toBeVisible();
    await expect(page.getByText(/131\s*786/).first()).toBeVisible();
    await expect(
      page.getByText("Сейчас от вас ничего не требуется."),
    ).toBeVisible();
  });

  test("shows the received state before product matching", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Обработка заявки").selectOption("RECEIVED");
    await expect(page.getByText("Заявка зарегистрирована.")).toBeVisible();
    await expect(
      page.getByText("Получена", { exact: true }).first(),
    ).toBeVisible();
  });

  test("allows switching to the offer-ready and approved states", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("Обработка заявки").selectOption("OFFER_READY");
    await expect(
      page.getByRole("button", { name: /Согласовать 9 подобранных позиций/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /Согласовать 9 подобранных позиций/ })
      .click();
    await expect(
      page.getByText("Предложение согласовано").first(),
    ).toBeVisible();
  });

  test("keeps the payment state separate from processing", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Статус оплаты").selectOption("paid");
    await expect(page.getByText("Оплата отмечена")).toBeVisible();
    await expect(page.getByText("Подбор товаров").first()).toBeVisible();
  });

  test("downloads the attached PDF invoice", async ({ page }) => {
    await page.goto("/");
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: /Скачать счёт PDF/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("invoice-demo-853933.pdf");
  });
});

test.describe("mobile layout", () => {
  test("shows position cards instead of the wide desktop table", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await expect(page.locator(".items-mobile-list")).toBeVisible();
    await expect(page.locator(".items-mobile-list .mobile-item")).toHaveCount(
      10,
    );
    await expect(
      page.getByRole("link", { name: /Скачать счёт PDF/ }),
    ).toBeVisible();
  });
});

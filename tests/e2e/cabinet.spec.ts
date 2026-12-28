import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.describe("buyer cabinet", () => {
  test("shows the supplied order, matching state, total and pending row", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "№ 853933" })).toBeVisible();
    const procurement = page.locator("#procurement");
    await expect(
      procurement.locator(".procurement-item").filter({
        hasText: "Труба НПВХ для наружной канализации SN4 Ду110, 3 м"
      })
    ).toBeVisible();
    await expect(
      procurement.locator(".procurement-item--pending")
    ).toContainText("Ожидает подбора");
    await expect(page.getByText(/131\s*786/).first()).toBeVisible();
    await expect(
      page.getByText("Сейчас от вас ничего не требуется."),
    ).toBeVisible();
  });

  test("shows the received state before product matching", async ({ page }) => {
    await page.goto("/");
    await page.locator(".demo-tools-disclosure > summary").click();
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
    await page.locator(".demo-tools-disclosure > summary").click();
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
    await page.locator(".demo-tools-disclosure > summary").click();
    await page.getByLabel("Статус оплаты").selectOption("paid");
    await expect(page.getByText("Оплата отмечена")).toBeVisible();
    await expect(page.getByText("Подбор товаров").first()).toBeVisible();
  });

  test("downloads the attached PDF invoice", async ({ page }) => {
    await page.goto("/");
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: /Скачать учебный счёт PDF/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("invoice-demo.pdf");
  });
});

test.describe("mobile layout", () => {
  test("shows position cards instead of the wide desktop table", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await expect(page.locator("#procurement .procurement-item")).toHaveCount(10);
    await expect(
      page.getByRole("link", { name: /Скачать учебный счёт PDF/ }),
    ).toBeVisible();
    await expect(page.locator(".items-section")).toHaveCount(0);
  });
});


test.describe("navigation and accessibility", () => {
  test("exposes the matched-item progress to assistive technology", async ({ page }) => {
    await page.goto("/");
    const progress = page.getByRole("progressbar", { name: "Подобрано товарных позиций" });
    await expect(progress).toHaveAttribute("aria-valuenow", "9");
    await expect(progress).toHaveAttribute("aria-valuemax", "10");
  });

  test("provides section navigation on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const navigation = page.getByRole("navigation", { name: "Навигация по кабинету" });
    await expect(navigation).toBeVisible();
    await navigation.getByRole("link", { name: "Документы" }).click();
    await expect(page).toHaveURL(/#documents$/);
  });

  test("keeps the document and payer sections reachable from the page navigation", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#documents")).toBeAttached();
    await expect(page.locator("#payer")).toBeAttached();
  });
});

test.describe("procurement workspace", () => {
  test("compares offers, splits a line between suppliers and groups draft purchase orders", async ({ page }) => {
    await page.goto("/");
    const workspace = page.locator("#procurement");
    const item = workspace.locator(".procurement-item").filter({ hasText: "Труба НПВХ для наружной канализации SN4 Ду110, 3 м" });

    await expect(workspace.getByRole("heading", { name: "Управление закупкой" })).toBeVisible();
    await expect(item.locator(".procurement-offer")).toHaveCount(3);
    await expect(item.locator(".procurement-comparison-context")).toContainText("СРАВНЕНИЕ ПРЕДЛОЖЕНИЙ · ПОЗИЦИЯ №1");
    await expect(item.locator(".procurement-comparison-context")).toContainText("Труба НПВХ для наружной канализации SN4 Ду110, 3 м");

    const sourceOffer = item.locator(".procurement-offer--source");
    await sourceOffer.getByLabel("Количество у исходного предложения позиции 1").fill("5");
    await sourceOffer.getByRole("button", { name: "Добавить" }).click();

    const alternativeOffer = item.locator(".procurement-offer--alternative").first();
    await alternativeOffer.getByLabel("Количество у ООО «СнабКомплект» для позиции 1").fill("3");
    await alternativeOffer.getByRole("button", { name: "Добавить" }).click();

    await expect(workspace.getByText(/16\s*130/).first()).toBeVisible();
    await expect(item.getByText("Распределено", { exact: true })).toBeVisible();

    await workspace.getByRole("button", { name: /Сформировать черновики заказов/ }).click();
    await expect(workspace.getByRole("heading", { name: "Результат формирования" })).toBeVisible();
    await expect(workspace.locator(".procurement-draft")).toHaveCount(2);
    await expect(workspace.getByText("Черновики сформированы")).toBeVisible();
    await expect(workspace.getByText("DEMO-PO-001")).toBeVisible();
    await expect(workspace.getByText("DEMO-PO-002")).toBeVisible();

    const supplierDraft = workspace.locator(".procurement-draft").filter({ hasText: "ООО «СнабКомплект»" });
    const draftDownloadPromise = page.waitForEvent("download");
    await supplierDraft.getByRole("button", { name: /Скачать спецификацию CSV/ }).click();
    const draftDownload = await draftDownloadPromise;
    expect(draftDownload.suggestedFilename()).toContain("DEMO-PO-");
    expect(draftDownload.suggestedFilename()).toMatch(/\.csv$/);
    const downloadPath = await draftDownload.path();
    expect(downloadPath).not.toBeNull();
    const exportedCsv = await readFile(downloadPath!, "utf8");
    expect(exportedCsv).toContain("ООО «СнабКомплект»");
    expect(exportedCsv).toContain("Труба ПВХ SN4 DN110, 3000 мм — альтернативное исполнение");
    expect(exportedCsv).toContain("TRAIN-ALT-001-A");
    expect(exportedCsv).not.toContain("Sinikon");

    const result = workspace.locator("#procurement-draft-result");
    await expect(result).toBeInViewport();
    await workspace.getByRole("button", { name: "Вернуться к распределению" }).click();
    await expect(workspace.locator(".procurement-basket")).toBeInViewport();
    await workspace.getByRole("button", { name: "Перейти к сформированным черновикам" }).click();
    await expect(result).toBeInViewport();
  });

  test("shows three comparable supplier options for every matched request item", async ({ page }) => {
    await page.goto("/");
    const workspace = page.locator("#procurement");
    const matchedItems = workspace.locator(".procurement-item:not(.procurement-item--pending)");

    await expect(matchedItems).toHaveCount(9);

    for (let index = 0; index < 9; index += 1) {
      const item = matchedItems.nth(index);
      const toggle = item.locator(".procurement-item__toggle");
      if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await toggle.click();
      }
      await expect(item.locator(".procurement-comparison-context")).toBeVisible();
      await expect(item.locator(".procurement-offer")).toHaveCount(3);
      await expect(item.locator(".procurement-offer--alternative .procurement-offer__supplier strong")).toHaveCount(2);
    }
  });

  test("lets a procurement manager add offers to a previously pending position", async ({ page }) => {
    await page.goto("/");
    const workspace = page.locator("#procurement");
    const pendingItem = workspace.locator(".procurement-item").filter({ hasText: "Тройник DN160/110 45°" });

    await workspace.getByRole("button", { name: "Режим менеджера · демо" }).click();
    await pendingItem.getByRole("button", { name: "Открыть подбор позиции 10" }).click();
    await pendingItem.getByRole("button", { name: "Добавить предложения поставщиков" }).click();

    await expect(pendingItem.locator(".procurement-offer")).toHaveCount(2);
    await expect(pendingItem.getByText("Технические характеристики требуют проверки").first()).toBeVisible();

    await workspace.getByRole("button", { name: "Менеджер · демо: включён" }).click();
    const firstOffer = pendingItem.locator(".procurement-offer").first();
    await firstOffer.getByRole("button", { name: "Добавить" }).click();
    await expect(pendingItem.getByText("Распределено", { exact: true })).toBeVisible();
    await expect(workspace.getByText(/Стоимость выбранного состава/)).toBeVisible();

    await workspace.getByRole("button", { name: "Сбросить выбор" }).click();
    await expect(pendingItem.getByRole("button", { name: "Открыть подбор позиции 10" })).toBeVisible();
    await expect(pendingItem.locator(".procurement-offer")).toHaveCount(0);
  });

  test("records an alternative request for a position without an offer", async ({ page }) => {
    await page.goto("/");
    const workspace = page.locator("#procurement");
    const pendingItem = workspace.locator(".procurement-item").filter({ hasText: "Тройник DN160/110 45°" });

    await pendingItem.getByRole("button", { name: "Открыть подбор позиции 10" }).click();
    await pendingItem.getByRole("button", { name: "Запросить подбор" }).click();
    await expect(pendingItem.getByText("Запрос на дополнительный подбор отмечен в демонстрации.")).toBeVisible();
  });

  test("keeps the procurement workspace usable at a 320px viewport", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Управление закупкой" })).toBeVisible();
    await expect(page.locator("#procurement .procurement-basket")).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
  });
});


test.describe("procurement reset controls", () => {
  test("allows resetting manager demo mode even before making a selection", async ({ page }) => {
    await page.goto("/");
    const workspace = page.locator("#procurement");
    await workspace.getByRole("button", { name: "Режим менеджера · демо" }).click();
    const resetButton = workspace.getByRole("button", { name: "Сбросить выбор" });
    await expect(resetButton).toBeEnabled();
    await resetButton.click();
    await expect(workspace.getByRole("button", { name: "Режим менеджера · демо" })).toBeVisible();
  });
});


test("persistent procurement workspace requires an authenticated organization session", async ({ page }) => {
  await page.goto("/procurement");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Войти в кабинет" })).toBeVisible();
});

import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-owner@shifuh.test";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test("membro autenticado consegue editar produto sem falhar no guard de recompensas", async ({ page }) => {
  test.setTimeout(60_000);
  expect(ADMIN_PASSWORD).toBeTruthy();

  await page.goto("/admin/login");
  await expect(page.getByRole("heading", { name: "Entrar no painel" })).toBeVisible();
  await page.getByPlaceholder("seu@email.com").fill(ADMIN_EMAIL);
  await page.getByPlaceholder("••••••••").fill(ADMIN_PASSWORD!);

  const loginResponsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/login") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar agora" }).click();
  expect((await loginResponsePromise).status()).toBe(200);
  await page.waitForURL((url) => url.pathname === "/admin", { timeout: 20_000 });

  await page.goto("/admin/menu");
  const editButton = page.getByRole("button", { name: "Editar produto Prato E2E CI" });
  await expect(editButton).toBeVisible({ timeout: 20_000 });
  await editButton.click();

  await expect(page.getByRole("heading", { name: "Editar produto" })).toBeVisible();
  const description = `Produto atualizado no E2E ${Date.now()}`;
  await page.getByPlaceholder("Descrição curta do item").fill(description);

  let unexpectedDialog = "";
  page.once("dialog", async (dialog) => {
    unexpectedDialog = dialog.message();
    await dialog.dismiss();
  });

  await page.getByRole("button", { name: "Salvar produto" }).click();

  await expect(page.getByRole("heading", { name: "Editar produto" })).toBeHidden({ timeout: 20_000 });
  expect(unexpectedDialog).toBe("");

  const productRow = page
    .getByRole("button", { name: "Editar produto Prato E2E CI" })
    .locator("xpath=ancestor::div[contains(@class,'menu-product-row')]");
  await expect(productRow.getByText(description, { exact: true })).toBeVisible({ timeout: 20_000 });
});

test("menu lateral permite rolagem independente em telas de baixa altura", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 640 });
  expect(ADMIN_PASSWORD).toBeTruthy();

  await page.goto("/admin/login");
  await expect(page.getByRole("heading", { name: "Entrar no painel" })).toBeVisible();
  await page.getByPlaceholder("seu@email.com").fill(ADMIN_EMAIL);
  await page.getByPlaceholder("••••••••").fill(ADMIN_PASSWORD!);

  const loginResponsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/login") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar agora" }).click();
  expect((await loginResponsePromise).status()).toBe(200);
  await page.waitForURL((url) => url.pathname === "/admin", { timeout: 20_000 });

  const sidebar = page.getByRole("complementary", { name: "Navegação administrativa" });
  await expect(sidebar).toBeVisible();
  const expand = sidebar.getByRole("button", { name: "Expandir menu lateral" });
  if (await expand.isVisible()) await expand.click();
  const collapse = sidebar.getByRole("button", { name: "Recolher menu lateral" });
  await expect(collapse).toBeVisible();

  const scrollArea = sidebar.getByTestId("admin-sidebar-scroll");
  await expect(scrollArea.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect.poll(() => scrollArea.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  const initialPageScroll = await page.evaluate(() => window.scrollY);
  await scrollArea.getByRole("link", { name: "Dashboard" }).hover();
  await page.mouse.wheel(0, 1200);
  await expect.poll(() => scrollArea.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(scrollArea.getByRole("button", { name: "Sair" })).toBeInViewport({ ratio: 1 });
  await expect(scrollArea.getByRole("link", { name: "Ver vitrine" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(initialPageScroll);

  // The toggle must stay outside the scrolling/clipping region.
  await collapse.click();
  await expect(expand).toBeVisible();
  await scrollArea.getByTitle("Sair", { exact: true }).scrollIntoViewIfNeeded();
  await expect(scrollArea.getByTitle("Sair", { exact: true })).toBeInViewport({ ratio: 1 });
  await expand.click();
  await expect(collapse).toBeVisible();
});

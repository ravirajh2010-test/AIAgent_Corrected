import { test } from "../utility/customFixtures.js";
import { expect } from "@playwright/test";
import { locators } from "../pages/locators.js";

const BASE_URL = "https://roomipilot.com";

test.describe("RoomiPilot Login Functionality", () => {

  test.beforeEach(async ({ lop }) => {
    await lop.loadurl(BASE_URL);
  });

  test("Valid login credentials", async ({ lop }) => {
    await lop.enterCredentials("admin@pgstay.com", "admin123");
    await lop.clickLogin();
    await expect(lop.lppage).toHaveURL(/.+/);
  });

  test("Invalid username", async ({ lop }) => {
    await lop.enterCredentials("invalid@pgstay.com", "admin123");
    await lop.clickLogin();
    await expect(lop.lppage.locator(locators.usernameInput)).toBeVisible();
  });

  test("Invalid password", async ({ lop }) => {
    await lop.enterCredentials("admin@pgstay.com", "wrongpassword");
    await lop.clickLogin();
    await expect(lop.lppage.locator(locators.passwordInput)).toBeVisible();
  });

  test("Empty username", async ({ lop }) => {
    await lop.enterCredentials("", "admin123");
    await lop.clickLogin();
    await expect(lop.lppage.locator(locators.loginButton)).toBeVisible();
  });

  test("Empty password", async ({ lop }) => {
    await lop.enterCredentials("admin@pgstay.com", "");
    await lop.clickLogin();
    await expect(lop.lppage.locator(locators.loginButton)).toBeVisible();
  });

});

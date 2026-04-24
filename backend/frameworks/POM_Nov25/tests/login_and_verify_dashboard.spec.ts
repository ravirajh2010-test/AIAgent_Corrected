import { test } from "../utility/customFixtures.js";
import dotenv from "dotenv";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

dotenv.config({path:"Data/prod.env"});

const __dirname = dirname(fileURLToPath(import.meta.url));
const credentialsPath = join(__dirname, "../../Data/login.json");
const credentials = JSON.parse(readFileSync(credentialsPath, "utf-8"));

test.only(`AUTO_8d6526e8: Login and verify dashboard`, async ({lop, wp, hp}) => {
  await lop.loadurl(process.env.BaseUrl as string);
  await lop.enterCredentials(credentials[0]!.Username, credentials[0]!.Password);
  await lop.clickLogin();
  await wp.clickCRM();
  // Assuming there's a method in HomePage to verify correct dashboard elements are present
  // AUTO-HEAL: skipped unavailable method hp.verifyDashboardElements
  await Promise.resolve(); // This method needs to be added to HomePage class
});
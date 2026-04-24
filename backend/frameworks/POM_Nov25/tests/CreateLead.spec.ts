import { test } from "../utility/customFixtures.js";
import { ViewLeadPage } from "../pages/06-viewLeadPage.js";
import dotenv from "dotenv"
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

dotenv.config({path:"Data/prod.env"})

const __dirname = dirname(fileURLToPath(import.meta.url));
const credentialsPath = join(__dirname, "../Data/login.json");
const credentials = JSON.parse(readFileSync(credentialsPath, "utf-8"));

test.only(`Create Lead Verification`,async ({lop,wp,hp,lp,clp,vp}) => {

//const vp = new ViewLeadPage(page)

await lop.loadurl(process.env.BaseUrl as string)
await lop.enterCredentials(credentials[0]!.Username,credentials[0]!.Password)
await lop.clickLogin()
await wp.clickCRM()
await hp.clickLead()
await lp.clickCreateLead()
await clp.enterMandatoryDetails()
await clp.clickSubmit()
await vp.verifyFirstName()
    
})
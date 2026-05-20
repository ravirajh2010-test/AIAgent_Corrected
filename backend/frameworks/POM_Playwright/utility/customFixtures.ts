import { test as baseTest } from "@playwright/test";
import { LoginPage } from "../pages/01-loginPage.js";
import { WelcomePage } from "../pages/02-welcomePage.js";
import { HomePage } from "../pages/03-homePage.js";
import { LeadPage } from "../pages/04-leadPage.js";
import { CreateLeadPage } from "../pages/05-createLeadPage.js";
import { ViewLeadPage } from "../pages/06-viewLeadPage.js";
import { lander } from "../pages/11-landerPage";

type myFixtures ={
    lander:lander,
    lop:LoginPage,
    wp:WelcomePage,
    hp:HomePage,
    lp:LeadPage,
    clp:CreateLeadPage,
    vp : ViewLeadPage
}

export const test = baseTest.extend<myFixtures>({

    lop : async({page},use)=>{
        const lop = new LoginPage(page)
        await use(lop)
    },

    wp : async({page},use)=>{
        const wp = new WelcomePage(page)
        await use(wp)
    },

    hp : async({page},use)=>{
        const hp = new HomePage(page)
        await use(hp)
    },

    lp : async({page},use)=>{
        const lp = new LeadPage(page)
        await use(lp)
    },
    clp : async({page},use)=>{
        const clp = new CreateLeadPage(page)
        await use(clp)
    },
    vp : async({page},use)=>{
        const vp = new ViewLeadPage(page)
        await use(vp)
    }

})
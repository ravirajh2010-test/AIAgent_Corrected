import { HomePage } from "./03-homePage.js";


export class LeadPage extends HomePage{

    async clickCreateLead(){
        await this.lppage.locator(`//a[text()="Create Lead"]`).click()
    }

}
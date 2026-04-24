import { LoginPage } from "./01-loginPage.js";
import { locators } from "./locators.js";


export class WelcomePage extends LoginPage {

async clickCRM(){
    console.log('Starting CRM click process...');
    
    // Wait for page to fully load
    await this.lppage.waitForLoadState('networkidle');
    await this.lppage.waitForTimeout(3000);
    
    // Try to find the CRM link using getByRole which is more reliable
    console.log('Attempting to click CRM link using getByRole...');
    try {
        await this.lppage.getByRole('link', { name: /CRM/i }).click({ timeout: 15000 });
        console.log('CRM link clicked via getByRole');
        return;
    } catch (e) {
        console.log('getByRole failed, trying XPath');
    }
    
    // Fallback to original XPath with longer timeout
    try {
        await this.lppage.locator(locators.crmLink).first().click({ timeout: 15000 });
        console.log('CRM link clicked via XPath');
        return;
    } catch (e) {
        console.log('XPath also failed');
        throw e;
    }
}    

async clickLogout(){
    await this.lppage.locator(locators.logoutButton).click()

}
}
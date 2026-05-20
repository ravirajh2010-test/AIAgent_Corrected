import { PWWrapper } from '../utility/playwrightWrapper.js';
import { locators } from './locators.js';

export class lander extends PWWrapper {

    async clickRoomiPilotLogo() {
        await this.lppage.locator(locators.roomipilotElement).click();
    }

    async clickContactUs() {
        await this.lppage.locator(locators.contactUsElement).click();
    }

    async clickListYourPG() {
        await this.lppage.locator(locators.listYourPgElement).click();
    }

    async toggleDarkMode() {
        await this.lppage.locator(locators.toggleDarkModeElement).click();
    }

    async selectCountry(value: string) {
        await this.lppage.locator(locators.ingbpInput).selectOption(value);
    }

    async selectLanguage(value: string) {
        await this.lppage.locator(locators.enInput).selectOption(value);
    }

    async clickRegisterYourBusiness() {
        await this.lppage.locator(locators.registerYourBusinessElement).click();
    }

    async clickLogin() {
        // This page has a login link as <a>, but LoginPage already has clickLogin method for button
        // Here login is <a> tag, so we keep a method for this page to click login link
        await this.lppage.locator(locators.loginElement).click();
    }

}
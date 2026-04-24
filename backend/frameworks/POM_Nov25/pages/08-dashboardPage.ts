import { locators } from './locators.js';
import { PWWrapper } from '../utility/playwrightWrapper.js';

export class DashboardPage extends PWWrapper {

    async verifyWelcomeMessage(expectedMessage: string) {
        const message = await this.lppage.locator(locators.welcomeMessage).innerText();
        if (message !== expectedMessage) {
            throw new Error(`Expected welcome message to be ${expectedMessage}, but got ${message}`);
        }
    }

    async navigateToUserProfile() {
        await this.lppage.locator(locators.userProfileLink).click();
        await this.lppage.waitForLoadState('networkidle');
    }

    async logoutIfNeeded() {
        await this.lppage.locator(locators.logoutButton).click();
        await this.lppage.waitForLoadState('networkidle');
    }
}
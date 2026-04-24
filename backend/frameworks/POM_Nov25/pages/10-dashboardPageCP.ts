import { locators } from './locators';
import { locators } from './locators.js';
import { PWWrapper } from '../utility/playwrightWrapper.js';

export class DashboardPageCP extends PWWrapper {

    async viewWelcomeMessage() {
        const message = await this.lppage.locator(locators.welcomeMessage).innerText();
        console.log(`Welcome message: ${message}`);
        return message;
    }

}
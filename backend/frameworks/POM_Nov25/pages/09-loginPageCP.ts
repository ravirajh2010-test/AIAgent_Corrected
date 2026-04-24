import { locators } from './locators';
import { locators } from './locators.js';
import { PWWrapper } from '../utility/playwrightWrapper.js';

export class LoginPageCP extends PWWrapper {

    async enterUsername(username: string) {
        await this.clearAndFill(locators.usernameInputCP, username, 'Username input');
        await this.lppage.waitForTimeout(1000); // simulate delay for UI catch-up
    }

    async enterPassword(password: string) {
        await this.clearAndFill(locators.passwordInputCP, password, 'Password input');
        await this.lppage.waitForTimeout(1000); // simulate delay for UI catch-up
    }

    async clickLoginButton() {
        await this.lppage.locator(locators.loginButtonCP).click();
        await this.lppage.waitForLoadState('networkidle');
        await this.lppage.waitForTimeout(2000); // waiting for potential redirects or modals
    }
}
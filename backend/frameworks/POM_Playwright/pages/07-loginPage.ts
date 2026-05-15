import { locators } from './locators.js';
import { PWWrapper } from '../utility/playwrightWrapper.js';

export class LoginPage extends PWWrapper {

    async loadUrl(url: string) {
        await this.lppage.goto(url);
    }

    async enterUsername(username: string) {
        await this.clearAndFill(locators.usernameInput, username, 'USERNAME');
        await this.lppage.waitForTimeout(1000); // simulate delay for UI catch-up
    }

    async enterPassword(password: string) {
        await this.clearAndFill(locators.passwordInput, password, 'PASSWORD');
        await this.lppage.waitForTimeout(1000); // simulate delay for UI catch-up
    }

    async clickLoginButton() {
        await this.lppage.locator(locators.loginButton).click();
        await this.lppage.waitForLoadState('networkidle');
        await this.lppage.waitForTimeout(2000); // waiting for potential redirects or modals
    }
}
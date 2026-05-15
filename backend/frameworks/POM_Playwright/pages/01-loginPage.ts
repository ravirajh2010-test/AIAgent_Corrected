import { locators } from "./locators.js"
import { PWWrapper } from "../utility/playwrightWrapper.js";
 export class LoginPage extends PWWrapper {

    // lppage : Page // Global variable that hold the page instance "page"

    // constructor(Tpage : Page){ // Tpage (Local variable) == page that is passed as a argument
    //    this.lppage = Tpage // this.lppage = Tpage (means lppage === page (instance))
    // }

    async loadurl(url : string){
        await this.lppage.goto(url)  // await page.goto   

    }

    async enterCredentials(username:string, password : string){
        // await this.lppage.locator(locators.usernameInput).fill(username)
        // await this.lppage.locator(locators.passwordInput).fill(password)

        await this.clearAndFill(locators.usernameInput,username,"USERNAME");
        await this.clearAndFill(locators.passwordInput,password,"PASSWORD")
        await this.lppage.waitForTimeout(3000)
    }

    async clickLogin(){
        await this.lppage.locator(locators.loginButton).click()
        // Wait for page navigation and content to load
        await this.lppage.waitForLoadState('networkidle');
        await this.lppage.waitForTimeout(2000);
    }

}


# 6. Writing Patterns

## 6.1 Rule 4: Log out after each test and leave no session behind

In apps that allow one session per account, forgetting to log out affects the next test, so always log out after each test.

---

## 6.2 Rule 5: Operating as a different user / in a different browser for exclusivity and concurrency tests

Create a separate session with `browser.newContext()`, and always log in with a different account.

```js
const ctxB = await browser.newContext();
const pageB = await ctxB.newPage();
// In pageB, log in with a different account and operate
await ctxB.close();
```

---

## 6.3 Rule 6: Create test data within the test case and restore the pre-test state at the end

- Create prerequisite data in a separate browser during the test run
- Mark the data so it does not mix with other data. Use phone numbers guaranteed not to exist, or names that change per run, such as `uniqueDrvnm`
- At the end, restore via screen operations (exit/cancel). Run queries that delete directly from the DB only after getting approval

**References:**
- Non-existent phone numbers (Japan): [電気通信番号指定状況 (Telecommunications Number Assignment Status)](https://www.soumu.go.jp/main_sosiki/joho_tsusin/top/tel_number/number_shitei.html)
- Domains usable for testing: [Reserved Domains](https://www.iana.org/domains/reserved)
  - `example.com`, `example.net`, and `example.org` are reserved for testing, so they do not collide with real domain names

---

## 6.4 Rule 7: Verifying programmatic HTTP requests

Send input that bypasses the screen (invalid values, missing headers, missing tokens) with `page.request.post()` or `page.evaluate(() => fetch(...))`. The session (cookies) is carried over within the same `page`.

```js
const res = await page.request.post('logi/xxx/assign.json', { form: { id: 'abc' } });
expect(res.status()).toBe(404);   // When there is no Ajax header
```

---

## 6.5 Rule 8: Drag & drop

With jQuery UI's `draggable` and `droppable`, `dragTo` sometimes does not work. Breaking it down finely into `mouse.move`, `down`, and `up` may make it work. Adding `steps` reduces stalling midway.

```js
const from = await card.boundingBox();
const to = await slot.boundingBox();
await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
await page.mouse.down();
await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
await page.mouse.up();
```

---

## 6.6 Rule 9: Confirmation dialogs

For dialogs whose DOM remains after closing, such as Bootstrap modals, `toHaveCount(0)` times out, so target only the visible one.

```js
const dialog = page.locator('.modal:visible');
await expect(dialog).toBeVisible();
await dialog.getByRole('button', { name: 'Yes' }).click();
await expect(dialog).toBeHidden();
```

---

## 6.7 Rule 10: Verifying auto-refresh via polling

When changing data in a separate browser, wait from a few seconds to a dozen or so seconds. Set the upper wait limit longer than the refresh interval, like `expect(...).toBeVisible({ timeout: 25000 })`. Keep fixed `waitForTimeout` calls to a minimum.

---

## 6.8 Rule 11: Rules for things sent outside the system, such as SMS and email

- When sending from the development environment, always set the destination to your own test destination
- Control tests that involve actual sending so they run only when explicitly permitted via a dedicated environment variable (`APP_ALLOW_SMS`)
- Strictly observe the sending conditions. e.g., destination, whether it is the email body, up to N messages per hour

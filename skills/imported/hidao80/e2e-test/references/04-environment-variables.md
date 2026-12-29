# 4. Environment Variables

Set them per window.

```powershell
$env:APP_BASE_URL = "https://dev-environment-host/subfolder"
$env:APP_USER     = "test account"
$env:APP_PASS     = "(type it in; do not write it to a file)"
$env:APP_ALLOW_WRITE = "1"      # Allow tests that create or modify data (if unset, @write tests are skipped automatically)
$env:APP_ALLOW_SMS   = "1"      # Allow tests that send externally, such as SMS or email (only when needed)
```

```bash
APP_BASE_URL = "https://dev-environment-host/subfolder"
APP_USER     = "test account"
APP_PASS     = "(type it in; do not write it to a file)"
APP_ALLOW_WRITE = "1"      # Allow tests that create or modify data (if unset, @write tests are skipped automatically)
APP_ALLOW_SMS   = "1"      # Allow tests that send externally, such as SMS or email (only when needed)
```

Example of skip control in test code:

```js
test('can register @write', async ({ page }) => {
  test.skip(process.env.APP_ALLOW_WRITE !== '1', 'Runs only when APP_ALLOW_WRITE=1');
  // ...
});
```

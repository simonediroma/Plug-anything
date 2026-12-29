# playwright.config.js Template

```js
const { defineConfig } = require('@playwright/test');

// Append a trailing "/" to the URL so the subfolder is not dropped when opening relative paths
const raw = process.env.APP_BASE_URL;
const baseURL = raw ? raw.replace(/\/+$/, '') + '/' : raw;

module.exports = defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.js/,
  workers: 1,  // Run one case at a time because they touch the same DB
  fullyParallel: false,
  retries: 0,
  timeout: 60 * 1000,
  expect: { timeout: 10 * 1000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: baseURL,
    actionTimeout: 20 * 1000,  // Time out within a minute when the server is down
    navigationTimeout: 20 * 1000,
    ignoreHTTPSErrors: process.env.APP_IGNORE_HTTPS_ERRORS === '1',
    locale: '{e.g.: ja-JP}',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Separate screen size and touch support per device
    { name: 'pc',     use: { viewport: { width: 1440, height: 900 }, hasTouch: false } },
    { name: 'tablet', use: { viewport: { width: 1280, height: 800 }, hasTouch: true } },
  ],
});
```

**Rules:**

- Open pages with relative paths. (`page.goto('logi/xxx/list')`. Do not prefix with `/`
- Separating `device` per screen type lets you switch devices like `--device=pc`. `tablet` is for verifying touch operations

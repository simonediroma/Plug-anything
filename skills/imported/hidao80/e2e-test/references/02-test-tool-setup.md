## 2. Setting Up the Test Tools

| Item | Details |
| --- | --- |
| OS | Windows |
| Shell | Git Bash, PowerShell, or Command Prompt |
| Node.js | Latest LTS, 20 or later |
| Target | A development server or a local runtime such as PHP's built-in server, Docker, Podman, or FrankenPHP |

```powershell
npm.cmd init -y
npm.cmd install -D @playwright/test
npx.cmd playwright install chromium
```

```bash
npm init -y
npm install -D @playwright/test
npx playwright install chromium
```

```json:package.json
"scripts": {
  "test": "playwright test",
  "test:readonly": "playwright test --grep-invert @write",
  "test:write": "playwright test --grep @write",
  "report": "start playwright-report/index.html"
}
```

```txt:.gitignore
node_modules/
test-results/
playwright-report/
```

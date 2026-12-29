---
name: e2e-test
description: |
  Run E2E tests by automating the browser with Playwright. Covers not only the test steps for a specific screen but also how to build and run E2E tests that work for any screen.
  Trigger examples: "Test it in the browser","Test this screen","Create browser tests","Create tests for this screen","Plan browser tests","Plan tests for this screen"
license: MIT
---
# General-Purpose E2E Testing with Playwright

## Instructions

I want to create automated tests for the screens of the currently open repository.

- Target screens: If not specified, all screens are targeted. If there are more than 5, prioritize screens without tests whose names suggest high importance (e.g., login, main menu, master data editing, the core business domain of the system)
- Specification: If not specified, refer to `spec/*.md`. If `ADR.md` exists, refer to it as well
- Folders for the tests: If not specified, use `test/e2e/features`, `test/e2e/screens`, and `test/e2e/screenshots`
- Secrets such as IDs and passwords: The user provides them via environment variables. You must propose the environment variable names

First, read the source of the target screens, propose a list of test items, and get the user's approval.
Once the user approves, create the Playwright tests.

---

## Basic Rules

- When development and production environments are separate, connect only to the development environment's URLs and DBs
- Do not write secrets such as IDs and passwords to files. Pass them via environment variables and standard output
- Create, in advance, test cases that create or modify DBs, files, directories, or data, or that send email or SMS, but skip running them by default. Run them only when explicitly permitted, using environment variables
- Do not jump straight into writing test code; first propose a list of test items and get approval
- When a test fails, before fixing the actual code, first suspect stale source in the execution environment, login state, or missing data. Next, suspect the test code
- For any deletion process, confirm the details with the user and get approval before executing
- Save queries for checking DB values after submission in files named like `verify_<test ID>.sql` so they can be checked manually
- Use the latest version of the OWASP Top 10 as the baseline for security considerations
- Checklist when creating a new test
  - Read the source of the target screen beforehand and compile a list of URLs, input field names, buttons, URLs, differences by user permission, and required master data
  - Confirm the login method and required accounts
  - Check whether the data needed for testing exists in the development environment; if not, ask the end user to prepare it. Execute destructive queries only after obtaining user approval
  - Check whether there are any cases that send data externally, such as SMS, email, or report downloads. If so, also double-check that the recipient settings are configured for development

---

1. Overall flow: Refer to `references/01-overall-flow.md`
2. Setting up the test tools: Refer to `references/02-test-tool-setup.md`
3. playwright.config.js template: Refer to `references/03-playwright.config.js-template.md`
4. Environment variables: Refer to `references/04-environment-variables.md`
5. How to decide test items: Refer to `references/05-deciding-test-items.md`
6. Writing patterns: Refer to `references/06-writing-patterns.md`
7. What to record in TESTING.md: Refer to `references/07-what-to-record-in-TESTING.md`

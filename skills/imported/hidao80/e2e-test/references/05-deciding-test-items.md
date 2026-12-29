# 5. How to Decide Test Items

## 5.1 Rule 1: Each test item verifies only one "fact"

- Assign IDs (e.g., `L-01` login, `B-05` assignment). Use the same IDs in result reports, specifications, and PR descriptions
- Separate "appears on screen", "is stored in the DB", and "results in an error" into individual items

---

## 5.2 Rule 2: Do not force automation

| Easy to automate | Better done manually |
| --- | --- |
| Display, input validation, error messages | Feel of operation on a real device (tablet) |
| On-screen results of create/update/delete | Screen restoration with the browser's "Back" |
| Invalid input, direct POST (no Ajax header, no CSRF) | Keeping a list open, updating the DB, and watching it reflect (requires DB updates) |

---

## 5.3 Rule 3: Record items not automated, along with the reasons

- Create a "Reasons for not creating automated tests" section in the README, so that during onboarding they are not mistaken for missing test cases.

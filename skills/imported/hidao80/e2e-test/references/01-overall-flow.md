# Overall Flow

1. Set up the test tools (Node.js and Playwright)
2. Decide the test items and propose them to the user
3. Provide connection information and secrets via environment variables
4. Create tests that do not modify data, and run the automated tests
5. Create tests that modify data, request the user's permission to run them automatically, and run the data-modifying tests only if permitted
6. Investigate the cause of failure for test items that failed. (e.g., a bug in the app implementation, an inappropriate test case, a bug in the test implementation, an environment configuration problem, an expected file is missing, an expected external tool/program/library is missing, a contradiction in the specification)
7. Summarize the test results and submit a report to the user that includes the following
  - Test item IDs and descriptions
  - Test results (pass/fail)
  - For failures, logs including the error message and the relevant lines
  - Results of isolating the cause of failure (app bug / test bug / environment problem)
  - Test items that were not created and the reasons why

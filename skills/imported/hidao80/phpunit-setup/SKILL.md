---
name: phpunit-setup
description: |
   Prerequisites, steps, and caveats for introducing PHPUnit into a PHP project under development, plus designing test cases from the source code and writing PHPUnit test code. Changes to the implementation code are out of scope.
   Trigger examples: "Set up PHPUnit", "Create a PHPUnit environment", "Set up the test infrastructure", "Create test cases", "Write PHPUnit tests"
license: MIT
---

# Introducing PHPUnit

The scope is the setup work, test case design, and writing test code. Modifying application code is out of scope (report any bugs found by the tests; fix them only after the user approves).
Before starting, re-check the latest version with `composer show -a phpunit/phpunit`.

## Prerequisites

| Item | Requirement | Rationale |
|---|---|---|
| PHP | Match the application code's requirements | Keep consistent with `composer.json` |
| PHP extensions | `dom`,`filter`,`json`,`libxml`,`mbstring`,`xmlwriter` | PHPUnit's `require`. `curl` is also required for Feature tests over HTTP |
| Composer | Match the application code's requirements | In CI, install with a pinned version and SHA256 |
| Docker / Podman | Optional | When running tests in a container using the `dev` stage |

## Steps

1. **Add the dependency**: `composer require --dev phpunit/phpunit:^{recommended version for the project}`. Commit `composer.lock` as well.
2. **autoload-dev**: Add `"autoload-dev": {"psr-4": {"Tests\\": "tests/"}}` to `composer.json` and run `composer dump-autoload`.
3. **scripts**: Add the following to `composer.json`.
   - `"lint": "php -l **/*.php"`
   - `"test": "phpunit"`
   - `"test:unit": "phpunit --testsuite Unit"`
   - `"test:feature": "phpunit --testsuite Feature"`
4. **phpunit.xml** (at the repository root):
   - `bootstrap="tests/bootstrap.php"`, `cacheDirectory=".phpunit.cache"`
   - Set `failOnWarning` `failOnNotice` `failOnDeprecation` to `true`
   - testsuites `Unit` (`tests/Unit`) and `Feature` (`tests/Feature`)
   - `<source><include><directory>{application code directory}</directory></include></source>`
5. **tests/bootstrap.php**: Write it in the following order.
   1. Load `vendor/autoload.php`
   2. Fix the environment variables the tests need (such as credentials) with `putenv()`. Defining them as constants lets you also pass them when starting the server for Feature tests
   3. If any file defines functions under test but is not covered by autoload, load it
6. **Exclusions**: Add `/.phpunit.cache/` to `.gitignore`; if `.dockerignore` exists, add `.phpunit.cache` and `.phpunit.result.cache`.
7. **Docker**: Run `composer install` in the `dev` stage of the `Dockerfile`. In `docker-compose.yml`, make the container's `vendor/` (e.g. `/app/vendor`) an anonymous volume so it is not overwritten by the host's `vendor/`. The `prod` stage must not include `vendor/` or `tests/`.
8. **CI** (`.github/workflows/phpunit.yml`):
   - `container: php:${{ matrix.php-version }}-cli`, with the matrix ranging from the lower bound in `composer.json` to the latest
   - Install `git` and `unzip` via `apt`, and install Composer with a pinned version and SHA256
   - Pin `actions/checkout` / `actions/cache` to commit SHAs
   - Composer cache → `composer install --no-interaction --no-progress --prefer-dist` → `vendor/bin/phpunit`
   - `permissions: contents: read`
9. **Test case design and test code**: Follow "Designing Test Cases" and "Writing Test Code" below.
10. **Verification**:
   - `composer lint` succeeds
   - `composer test` succeeds
   - For each added test, confirm it fails when the target behavior is temporarily broken (always revert afterward)

## Designing Test Cases

Read the source code to identify behaviors, with one behavior = one test case.

1. **What to look for in each function**:
   - Types of arguments and return values, and their possible value ranges
   - Paths for each branch (`if` / `??` / `match` / regular expressions)
   - Boundary values (min, max, 0, empty string, out of range, type limits)
   - Conditions under which exceptions are thrown
   - Side effects: `exit` `header()` `http_response_code()` `error_log()` `putenv()`/`getenv()`
   - State: `static` variables, `global` / `$GLOBALS`, top-level code executed on load
   - Security: Include the OWASP ASVS perspective, such as input validation, authentication and authorization, cryptography, session management, and CSRF/XSS/SQL injection countermeasures.
2. **Create the case list first**: Summarize in a table of "Target / Condition / Expected result / Type (see table below)", check for gaps in normal, error, and boundary cases, then write the code.

| Nature of the target | Type | Location | How to write |
|---|---|---|---|
| Pure function | Unit | `tests/Unit` | Call directly. Use `#[DataProvider]` for varying inputs |
| Depends on a `static` cache or `$GLOBALS` | Unit | `tests/Unit` | `#[RunInSeparateProcess]` + `#[PreserveGlobalState(false)]` |
| Throws exceptions | Unit | `tests/Unit` | Place `expectException()` before the call |
| Paths involving `exit` / `header()` / status codes (auth failure, 404) | Feature | `tests/Feature` | Start the PHP built-in server and verify over HTTP |
| Code executed on load | Unit / Feature | Both | Start a child process with `proc_open()` and check the exit code, or start the server with different environment variables |
| Behavior in the production image | E2E | Existing E2E tests | Outside the scope of PHPUnit |

## Writing Test Code

### Common Conventions

- `namespace Tests\Unit;` / `namespace Tests\Feature;`, `final class XxxTest extends TestCase`
- Add a docblock to the class describing the target file and reasons such as running in a separate process
- Readability: Add phpDocumentor-style doc comments and specify type hints where needed
- Method names describe the behavior in English (`testReturnsNotFoundForUnknownRoute`), with return type `: void`
- Separate Arrange, Act, and Assert with blank lines
- Use strict `assertSame()` for comparisons. For JSON, use `assertJsonStringEqualsJsonString()`
- DataProviders are `public static`, return keyed arrays, and have `@return array<string, array{...}>` (for PHPStan)
- Write metadata with attributes. Do not use annotations

### Pure Function + DataProvider

```php
/**
 * @return array<string, array{int, string}>
 */
public static function knownUserProvider(): array
{
   return [
      'first id' => [1, 'Chris'],
      'last id'  => [12, 'Tracey'],
   ];
}

#[DataProvider('knownUserProvider')]
public function testReturnsNameForKnownId(int $id, string $name): void
{
   $this->assertJsonStringEqualsJsonString(
      json_encode(['id' => $id, 'name' => $name]),
      getUserJson($id)
   );
}
```

### Exceptions

```php
#[DataProvider('invalidConfigProvider')]
public function testThrowsForInvalidConfig(array $config): void
{
   $this->expectException(InvalidArgumentException::class);

   loadConfig($config);
}
```

### Depending on static / Global State

```php
#[RunInSeparateProcess]
#[PreserveGlobalState(false)]
public function testTranslatesToJapanese(): void
{
   $GLOBALS['lang'] = 'ja';

   $this->assertSame('こんにちは！', __('hello!'));
}
```

### Over HTTP (Feature)

- In `setUpBeforeClass()`, find a free port, start the server with `proc_open([PHP_BINARY, '-S', '127.0.0.1:' . $port, '-t', $docRoot], ...)` (`$docRoot` is the document root, e.g. `public`), and wait until it accepts connections. In `tearDownAfterClass()`, call `proc_terminate()` + `proc_close()`.
- Choose where to discard stdout / stderr by OS (`NUL` on Windows, `/dev/null` otherwise).
- Send requests with curl and verify the status, headers, and body.

```php
public function testRejectsRequestWithoutCredentials(): void
{
   $response = $this->get('/api/v1/users/7');

   $this->assertSame(401, $response['status']);
   $this->assertStringContainsString('WWW-Authenticate: Basic', $response['headers']);
   $this->assertSame('You must be logged in to view this page.', $response['body']);
}
```

- For cases that need a separate server with different environment variables, start it within the test and always stop it with `try` / `finally`.

### Child Process Exit Code

```php
public function testCliExitsNonZeroWithoutRequiredEnv(): void
{
   $env = getenv();
   unset($env['APP_REQUIRED_SETTING']);
   $null = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
   $command = [PHP_BINARY, dirname(__DIR__, 2) . '/bin/console.php'];

   $process = proc_open($command, [1 => ['file', $null, 'w'], 2 => ['file', $null, 'w']], $pipes, null, $env);

   $this->assertSame(1, proc_close($process));
}
```

## Caveats

- **`exit` and exit codes**: In PHP, `exit('string')` exits with code 0. If an `exit` with a string runs during bootstrap, the run is treated as a success with zero tests and CI turns green. Always check the exit code.
- **Strict settings**: Because `failOnWarning` and the like are enabled, even a single Warning / Notice / Deprecation causes failure. Check what the existing code emits at the time of introduction.
- **PHP version consistency**: `composer.lock` is resolved with the local PHP. If `config.platform` is not set, confirm that install also works on the lowest version in the CI matrix.
- **Shell in container jobs**: In jobs with `container:`, the default shell for `run` is `sh`. Add `shell: bash` to steps that use bash syntax such as `mapfile` or `<<<`.

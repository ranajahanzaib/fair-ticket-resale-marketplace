# Contributing

Contributions are welcome. For a bug report, include reproduction steps,
expected behavior and relevant environment details. Remove credentials and
personal information from logs and screenshots. Report security issues through
the private channel described in [SECURITY.md](.github/SECURITY.md).

## Local development

Use Node.js 22 and pnpm 10.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The local sandbox runs at http://localhost:3000. See the [README](README.md)
for setup and sandbox behavior.

## Checks

```sh
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

Add tests for behavioral changes. Keep monetary values in integer minor units
and preserve authorization and audit checks. Describe the change and its
verification in the pull request.

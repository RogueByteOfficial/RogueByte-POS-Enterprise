# Contributing to RogueByte POS

Thank you for your interest in **RogueByte POS**, developed by **Roguebyte sido**.

- Official Website: https://roguebyte.online
- GitHub: https://github.com/RogueByteOfficial
- Support / Donations: https://ko-fi.com/roguebyte

## Development Workflow

1. Fork or branch from `main` in the authorized repository.
2. Ensure Node.js 22+ is installed and run `npm install`.
3. Follow strict TypeScript typing and exact decimal currency arithmetic (`src/lib/money.ts` using `decimal.js` — never IEEE-754 floating-point math for money).
4. Ensure any Firestore rule changes pass `npx eslint -c eslint.rules.config.mjs firestore.rules`.
5. Ensure all unit and integration tests pass via `npm test`, and verify `npm run lint` and `npm run build` before submitting a pull request.

## Pull Request Checklist

- [ ] No hardcoded secrets, API keys, or tenant credentials
- [ ] All multi-tenant operations scoped cleanly to `tenantId`
- [ ] Translations updated across `en`, `ar` (RTL), and `th` in `src/lib/i18n.ts`
- [ ] Automated tests added or updated in `tests/`

Copyright © 2026 Roguebyte sido. All rights reserved.

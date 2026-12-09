# site

One public website server for many travel companies, on the TMS portal API (`/portal/v1`).
React Router 8 in framework mode renders every page on the server. `docs/site.md` has the
architecture, the site list and local setup.

- A request's company comes only from its `Host` header, looked up in the site list
  (`server/hosts.ts`). An unknown host gets 421. `X-Forwarded-Host` is never read.
- `server/config.ts` is the one file that reads the environment. Secret keys come from the
  variables the site list names and print as `[secret]`.
- The server calls TMS as the company: `server/tms.ts` trades the secret key at core for a
  portal token and sends the visitor's address. Loaders reach it through `siteContext`
  (`app/context.ts`). Loader data goes to the browser, so return only what the page shows,
  picked field by field.
- The visitor's address comes from the socket, or from `X-Forwarded-For` only through
  `trustedProxies`. A visitor's `X-Visitor-Ip` is never forwarded.
- Types come from `@tms/api`: `PortalClient`, and `api/portal.contract.json`, which `pnpm openapi`
  writes. Business rules stay in TMS; the site only shows them.
- Pages live under their language (`/:lang/…`); loaders take it from `params.lang`, never from
  the address, which a browser navigation asks for as `….data`. Text uses `t('English words')`,
  with the Mongolian in `app/i18n/mn.json` and English plurals in `app/i18n/en.json`; `pnpm check:i18n`
  keeps both in step with the code.
- Loaders shape TMS's answers into views (`app/catalogue.server.ts`) and write dates and money
  there (`app/format.ts`), so the browser shows the words the server sent.
- Build pages from `app/ui` and the tokens in `app/app.css` (`bg-brand`, `text-brand-ink`,
  `bg-sunken`…); no raw colours or arbitrary values.
- What a company shows (name, colours, pictures, words, contact) is its published website in TMS
  (`server/website.ts`, `site` in `siteContext`), never the site list. Colours reach pages only
  through `/brand.css`. Pages carry no inline styles or scripts without the CSP nonce.
- A member's preview (`/site-preview`) answers `private, no-store` and is kept by no cache;
  shared answers take their `Cache-Control` from `sharedFor` (`app/caching.ts`).
- Route modules, the root and `app/entry.server.tsx` default-export, because React Router loads
  them that way. Nothing else does.
- Booking (`app/checkout`) calls TMS through `guest(key)`, as the visitor's guest
  (`X-Act-As: guest`), never through the catalogue's cached client. Guest keys and retry keys live
  only in the sealed `tms_checkout` cookie (`jar.server.ts`, `server/vault.ts`); loader and action
  answers never carry one. Passports and birth dates never go in the cookie.
- Prices, seats, hold expiry and payment status are TMS's answers: the site adds up and marks
  nothing. A step that TMS refuses says why (`ProblemNote`); a retry reuses the checkout's
  idempotency keys.
- Signing in is core's (`server/core.ts`, `app/account`): codes by email or phone, tokens kept in
  the sealed `tms_session` cookie (`server/session.ts`), renewed before pages render. Pages get the
  traveller's first name and id only (`customer`); tokens stay in `session`, on the server. A
  redirect after sign-in goes through `safeReturnPath`.
- Tests: `vp run test` runs `server/__tests__` (HTTP against stand-ins for core and TMS).
  `pnpm e2e:site` seeds two organisations (`e2e/catalogue.ts`, with pictures from `e2e/pictures`)
  on the isolated stack and drives the built server.

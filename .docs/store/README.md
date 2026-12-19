# Store listings

The App Store and Google Play listings for Rally, written from `product.md` 6.1 and checked
against the code. They're ready to paste into App Store Connect and Play Console once the items
under "Before submitting" are done.

| File | What it holds |
| --- | --- |
| `app-store.md` | Name, subtitle, keywords, promotional text and description per locale, category, age rating answers, the privacy label, the Pro subscriptions with the free trial, and the App Review notes |
| `google-play.md` | Title, short and full description, graphics, subscriptions, IARC answers, target audience, app access notes and the data safety answers |
| `screenshots.md` | The six screenshots, their sources in the screen gallery, sizes and captions, and the feature graphic |
| `preview-video.md` | The 26-second storyboard of one Sprint duel, used for both stores |

## The check

`pnpm e2e:store` runs `e2e/store/listing.e2e.ts` (tagged `@s6.1`). It needs no running stack and
opens no browser. It checks:

- every marked text field against its store's limit (Apple's keywords in bytes, everything else
  in characters), and that the required fields are present and not empty;
- that no field uses an em dash, other apps' names, or prices that would go stale;
- that the URLs use the site address in `packages/brand/src/product.ts`, that every site link
  in these files is a page in `apps/site/src/pages`, and that the product ids match
  `apps/app/src/purchase.ts`;
- that the review account is the seeded `DEMO_ACCOUNTS.review`;
- that the privacy answers match the code: every column in `packages/db/src/schema.ts`, every
  event in `packages/contract/src/events.ts`, and every data-collecting SDK in the app's
  dependencies maps to a declared key, every declared key has a source, the Play data safety keys
  pair up with the App Store keys, nothing is marked as tracking, and crash data is marked not
  linked only while `crash.ts` keeps `sendDefaultPii: false`;
- once the gallery has written `.docs/design/ios/` or `.docs/design/android/`, that every source
  capture in `screenshots.md` is there, and once `.docs/store/screenshots/` exists, that every
  store image is there at its exact size.

A new table column, analytics event or SDK makes the check fail until it's classified in the test
and, where it's personal data, declared here.

## Before submitting

These aren't done yet, and each one blocks submission:

- **The review account in production.** The seed's `review@rally.test` signs in through the
  local stand-ins only. Production needs a way for that address (or one on Rally's domain) to sign
  in with a fixed code that's never in the repo and sends no email, as Pottage does with
  `REVIEW_ACCOUNTS`. The Worker has no such path yet, and the account needs seeding in production
  with the same state as the demo.
- **The site deployed at its address.** `/privacy`, `/terms`, `/support` and
  `/delete-account` are linked from the listings and the app, and the site builds each of them.
  They need to be live at the listing's address before submitting; Play requires the deletion
  page.
- **The name check** (decision 9). If it changes the name or domain, the names, titles and URLs
  here change with it.
- **Prices** (decision 5). $5.99 and $39.99 are working prices; regional prices are set in each
  console.
- **Screenshots and the preview video.** The gallery hasn't run yet, so the captures, the framed
  store images, the feature graphic and the video don't exist.
- **Contact email for Play,** shown on the listing. It should be the address on the support page.
- **Age rating override to 13+** in App Store Connect after answering the questionnaire, and the
  target audience in Play Console, as each file says.

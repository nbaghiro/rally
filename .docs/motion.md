# Motion

Every animation in the Rally design, where it comes from and where it's rebuilt. The source is
`.scratchpad/rally`: `index.html` for the site, `app.html` for the app screens and `shared.css`
for the duel kit both use. Durations, delays and easing curves below are the design's, and the
site and the app use the same values.

The site rebuilds each animation in CSS inside the component that shows it. The app rebuilds
them as Reanimated CSS animations in `apps/app/src/motion.tsx`, one preset per keyframe.

## The duel kit (shared.css)

| Name | Timing | What it does | Site | App |
| --- | --- | --- | --- | --- |
| blink | 1s, steps(1), infinite | The answer caret blinks | `phone.astro` | `blink` |
| flip | 0.4s, cubic-bezier(.2,1.4,.4,1) | A score that changes flips in from above | `phone.astro` | `flip` |
| hot | 0.5s, cubic-bezier(.2,1.6,.4,1) | The combo pill swells when the run grows | `phone.astro` | `hot` |
| segin | 0.45s, cubic-bezier(.2,1.4,.4,1) | A new lane segment slides into place | `site.css` | `segin` |
| shake | 0.32s, ease | A wrong answer shakes the answer box | `phone.astro` | `shake` |
| zoomin | 0.32s, cubic-bezier(.2,1,.3,1) | The next question slides in, leaning forward, out of a blur | `phone.astro`, `link.astro` | `zoomin`, without the blur on phones |

## The site (index.html)

| Name | Timing | What it does | Site |
| --- | --- | --- | --- |
| sweep | 6s, linear, infinite | Light stripes drift across the orange hero field | `hero.astro` |
| dash | 2.4s, cubic-bezier(.3,.7,.2,1), infinite, 0.15s steps between bars | Three speed dashes draw out and leave to the right | `hero.astro` |
| lp | 1.4s, ease, infinite | The live dot's pulse ring in the hero pill | `hero.astro` |
| marker | 0.9s after 0.3s, cubic-bezier(.3,.8,.2,1), once | The orange stroke draws under "same sums" | `hero.astro` |
| bob | 5s, ease-in-out, infinite, offsets of 0, -1.2s and -2.5s | The three floating cards bob beside the phone | `hero.astro` |
| run | 40s, linear, infinite | The ink marquee band under the hero | `band.astro` |
| inl, inr | 3s, cubic-bezier(.2,1.2,.3,1), infinite | Step one: the two player plates swing in from each side | `how.astro` |
| vsin | 3s, ease, infinite | Step one: "VS" lands between the plates | `how.astro` |
| pop | 3s, cubic-bezier(.2,1.6,.4,1), infinite | Step three: the +15 pops up into place | `how.astro` |
| qs | 9s, linear, infinite | Sprint card: a row of questions scrolls left | `modes.astro` |
| fl | 4.8s, ease, infinite, 1.2s apart | Recall card: four numbers flash one after another | `modes.astro` |

`motion.tsx` also has a preset for each of these, with the same timing, for app screens that
reuse a site piece.

### Where the app reuses site pieces

- Welcome (`welcome.tsx`): the You and Ghost chips swing in on a loop with `inl` and `inr`, "VS"
  lands between them with `vsin`, and the orange card's light stripes drift with `sw`. All four
  are off under reduced motion, and the chips and "VS" rest in place.

Step two's race in the design is a script that fills one segment every 320 ms. The site draws
it in CSS instead (`race-you` and `race-opp` in `how.astro`, one 6.72 s loop of 21 ticks), so it
runs without JavaScript. Each segment slides in from 14 px to the left as the tick count passes
it, which is `segin`'s movement driven by the loop rather than its own animation. The
opponent's keyframes are uneven, so their lane stalls now and then as the design's does; unlike
the design's random ticks, the stalls fall in the same places on every loop.

The design also has three effects that are transitions, not keyframes, each played once as its
section comes into view: sections fade and rise into place (0.7s opacity, 0.8s transform), the
rating chart's line draws itself (2s) and the league bars grow one after another (1.2s, 70 ms
apart). The site does the same: a small inline script in `layout.astro` adds `js` to the page
and adds `in` to each `.reveal` once 15% of it is in view, and `site.css` and `ratings.astro`
hold the transitions. Without script nothing is hidden. Scroll-driven animations
(`animation-timeline: view()`) don't survive the CSS minifier, which folds them into the
`animation` shorthand, so `apps/site/src/motion.test.ts` keeps them out.

## The app (app.html)

| Name | Timing | What it does | App |
| --- | --- | --- | --- |
| pin, pin2 | 0.6s, cubic-bezier(.2,1.2,.3,1), the second 0.2s later | The two matchmaking plates slide in from each side | `pin`, `pin2` |
| rush | 1.4s, linear, infinite | Rushing lines cross the matchmaking screen | `rush` |
| stripemove | 1s, linear, infinite | The searching plate's hatch drifts by one period | `stripemove` |
| sw | 8s, linear, infinite | The lobby card's light stripes drift right | `sw` |
| widen | 3s, ease-in-out, infinite, alternate | The matchmaking range bar breathes wider and back | `widen` |

## The admin console

The admin console isn't in the design. It has four small animations of its own in
`apps/admin/src/console.css`.

| Name | Timing | What it does |
| --- | --- | --- |
| shimmer | 1.4s, linear, infinite | A loading skeleton's light band moves across it |
| blink | 1s, steps(1), infinite | The live dot blinks |
| fade | 0.15s, ease-out | A dialog's scrim fades in |
| rise | 0.18s, cubic-bezier(.2,1,.3,1) | A dialog rises 8 px into place as it fades in |

The console's own `prefers-reduced-motion: reduce` rule, at the end of `console.css`, turns all
four off along with every transition.

## Reduced motion

On the site, `prefers-reduced-motion: reduce` turns off every animation and transition through
one rule in `site.css`. The hero duel's script doesn't start, so the phone stays on its first
frame (12 to 10 with 52 seconds left), the race in step two shows 13 to 11, and the Recall card
shows its first number instead of an empty card. The reveals don't run and everything is
visible from the start.

In the app, reduced motion follows the system setting unless the player overrides it in
Settings (product.md 5.1). It removes slides, blurs, rushing lines and score flips, and duels
keep their timing. The web player's `zoomin` comes out of the design's 4 px blur; the phones
skip the blur. Recall's flashes are the game, so `fl` keeps a plain on and off.

One-shot animations play only on a change, never on a screen's first render: the score `flip`
on a gain, the combo `hot` when the run grows past one, and `shake` on each wrong answer (not
when the lock ends). `Motion`'s `still` and `useRise` in `motion.tsx` do this. Keypad presses
ease over 100 ms and the answer box's colour over 150 ms, as `shared.css` has them.

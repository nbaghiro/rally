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
| zoomin | 0.32s, cubic-bezier(.2,1,.3,1) | The next question slides in, leaning forward, out of a blur | `phone.astro`, `link.astro` (0.4s) | `zoomin`, without the blur |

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

Step two's race in the design is a script that fills one segment every 320 ms. The site draws
it in CSS instead (`race-you` and `race-opp` in `how.astro`, 6.72 s in 21 steps), so it runs
without JavaScript.

The design also has three scroll effects that are transitions, not keyframes: sections fade
and rise into place (0.7s opacity, 0.8s transform), the rating chart's line draws itself (2s)
and the league bars grow one after another (1.2s, 70 ms apart). The site drives these from the
scroll position with `animation-timeline: view()` in `site.css` and `ratings.astro`.

## The app (app.html)

| Name | Timing | What it does | App |
| --- | --- | --- | --- |
| pin, pin2 | 0.6s, cubic-bezier(.2,1.2,.3,1), the second 0.2s later | The two matchmaking plates slide in from each side | `pin`, `pin2` |
| rush | 1.4s, linear, infinite | Rushing lines cross the matchmaking screen | `rush` |
| stripemove | 1s, linear, infinite | The searching plate's hatch drifts by one period | `stripemove` |
| sw | 8s, linear, infinite | The lobby card's light stripes drift right | `sw` |
| widen | 3s, ease-in-out, infinite, alternate | The matchmaking range bar breathes wider and back | `widen` |

## Reduced motion

On the site, `prefers-reduced-motion: reduce` turns off every animation and transition through
one rule in `site.css`. The hero duel's script doesn't start, so the phone stays on its first
frame (12 to 10 with 52 seconds left), the race in step two shows 13 to 11, and the Recall card
shows its first number instead of an empty card. Scroll effects don't run and everything is
visible from the start.

In the app, reduced motion follows the system setting unless the player overrides it in
Settings (product.md 5.1). It removes slides, blurs, rushing lines and score flips, and duels
keep their timing. Recall's flashes are the game, so `fl` keeps a plain on and off.

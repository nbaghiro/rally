# Rally launch QA in Linear

The Rally launch board in Linear is where the launch QA is picked and tracked. It is made from
[the launch plan](launch-qa.md) by `scripts/linear-setup.ts`, in the same way as the Readaloud and
LingerCam boards. [The surface audit](launch-qa-surfaces.md) records why the plan is split the way
it is and the questions for Naib.

## What the setup makes

All of it lives in the `galleo` workspace (GalleoApp):

- **The team** Rally, key `RLY`. On 21 December 2026 the workspace had Linework (`LW`), LingerCam
  (`LCM`) and Readaloud (`RA`) on a paid plan, so a fourth team fits and the key is free. `LC` is
  reserved by a deleted LingerCam team.
- **The workflow states**, the dev flow: Backlog, Selected for dev, In progress, Ready for review,
  In production, Done, and Not doing and Duplicate, which the board hides. A new team's Todo, In
  Progress, In Review and Canceled are renamed into these rather than duplicated.
- **The label group** Automation, with Automated, Partly automated and Manual. Each issue carries
  the one its row in the plan's table names.
- **The project** Rally launch QA, with a summary, the milestones' outcomes and where to test.
  The project links to the [Rally repository](https://github.com/nbaghiro/rally).
- **Six milestones**, one per area in journey order, each described by its outcome and walk:
  Getting in, Playing, Progress, Friends and messages, Account, safety and money, and Launch.
- **35 issues**, one per ticket, in Backlog. Each description is the ticket's text in the plan,
  word for word.
- **21 blocking relations**, one per name in a ticket's "Depends on" line.
- **The shared view** Rally launch board: this team's issues as a board, columns by status, rows
  by milestone, completed issues shown, empty groups kept.

The issues aren't created yet, so the plan's Linear column reads "Not created". `--apply` creates
them in the table's order and then writes each ID into that column. On a new team that gives
RLY-1 for Marketing site through RLY-35 for Closed beta, in table order, but the IDs come from
Linear, so read them from the table once `--apply` has run.

## The three modes

```sh
node scripts/linear-setup.ts --check     # offline: reads and checks the plan
node scripts/linear-setup.ts --verify    # reads Linear and lists what --apply would change
node scripts/linear-setup.ts --apply     # makes those changes and writes the IDs into the plan
```

- `--check` runs in `pnpm check` (as `pnpm check:linear`). It needs no network. It fails if a
  ticket lacks Covers, Before you start, Where to test, QA steps, Done when, Automated by, To
  automate or Depends on, if a "Depends on" line names something that isn't a ticket, if the
  dependencies form a loop, if the table and the headings disagree, or if the plan stops being 6
  milestones and 35 tickets (change `EXPECTED` in the script with the plan).
- `--verify` uses the Linear CLI (`linear --workspace galleo api`), signed in as you. It writes
  nothing, prints each change as `[dry run]`, and exits 1 when Linear and the plan differ. Linear
  normalises list markers, emphasis, links and whitespace when it stores Markdown, so the script
  compares descriptions after the same normalising.
- `--apply` makes the changes. It keeps existing issue IDs, status, assignees and other labels,
  and it doesn't remove extra issues or relations. Run `--verify` again afterwards; it should
  report that Linear matches the plan.

## Where it stands

On 21 December 2026, `--check` read 6 milestones, 35 tickets and 21 blocking relations, and
`--verify` against the workspace proposed 74 changes: create the team, set up its 8 states, the
Automation label group, the project, 6 milestones, 35 issues, 21 blocking relations and the
shared view. Nothing has been written to Linear. Naib runs `--apply` once he's reviewed the plan,
and adds Raul to the team.

## Starting order

Production on Cloudflare and Neon blocks ten tickets and Store records, signed builds and review
blocks six, and both start with accounts that need Naib's go-ahead, so ask for those on day one.
Meanwhile, the 26 tickets that test what's built run locally on the demo accounts in any order.
Good first sessions:

| Session                      | Tickets                                                         | Why first                                                       |
| ---------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- |
| The one iOS failure          | Weekly leagues                                                  | Round 3's only real failure, a small fix in the flow or the app |
| Re-captures after the fixes  | Lobby, Reach and Recall, Sprint                                 | The lobby and italic number fixes have never been seen on a device |
| The Android pass             | First run, Sign-up and sign-in, Results and rematch, Ratings, Weekly leagues, Leaderboards and profiles | Android round 3 didn't run, and these had round 2 failures |
| A rated duel end to end      | Matchmaking, The live duel, Sprint, Results and rematch         | The core of the product, all local                              |
| Getting in                   | Marketing site, A guest duel in the web player, First run       | Mostly browser work, quick to run                               |

## Moving a ticket

Select it, reproduce what's open on it, fix it and add or update the test under the same ticket.
Record the commit, build, account, device, network, commands, the expected and the observed
result, and any steps still untested. Keep codes, tokens and personal email addresses out of the
evidence. Link the change for review. A merge alone doesn't prove a deployment: use In production
only once the deployed version is verified, and keep a missing deployment visible as a blocker.

## Maintaining the plan

- `launch-qa.md` owns ticket text, milestone walks, automation labels and dependencies. Change it
  there first, run `pnpm check:linear`, then `--verify` to see the changes and `--apply` to make
  them.
- A new ticket is a new player outcome no ticket covers. Agree it with Naib, add it to the table
  and the right milestone, raise `EXPECTED`, and apply.
- Status, assignees and comments live only in Linear.

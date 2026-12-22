#!/usr/bin/env node
// Keeps the Rally launch board in Linear in step with .docs/launch-qa.md.
//   node scripts/linear-setup.ts --check    reads the plan offline and checks it (in pnpm check)
//   node scripts/linear-setup.ts --verify   reads Linear and lists what --apply would change
//   node scripts/linear-setup.ts --apply    makes those changes, then writes the issue ids back
// --verify and --apply call the Linear CLI (`linear --workspace galleo api`), which must be
// signed in. Without a flag the script behaves like --verify but exits 0.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKSPACE = "galleo";
// RA (Readaloud), LCM (LingerCam) and LW (Linework) are taken in the workspace; LC is reserved.
const TEAM = { name: "Rally", key: "RLY" };
const EXPECTED = { areas: 6, tickets: 35 };
const PROJECT = {
    name: "Rally launch QA",
    description:
        "Test the Rally app, web player, site, admin console and Worker across 6 milestones and 35 tickets, connect production and every vendor, and fix issues on the ticket that owns the flow.",
};
const VIEW = {
    name: "Rally launch board",
    description:
        "Columns are the dev flow, rows the milestones in the order a player meets Rally. Pick from the top row first.",
};
const PROJECT_COLOR = "#FF4A1A";

// The dev flow. `from` names the default state a new team gets that becomes this one.
const STATES = [
    { name: "Backlog", type: "backlog", position: 0, color: "#bec2c8", description: "" },
    {
        name: "Selected for dev",
        type: "unstarted",
        position: 1,
        color: "#e2e2e2",
        description: "Picked to work on next",
        from: ["Todo"],
    },
    {
        name: "In progress",
        type: "started",
        position: 2,
        color: "#f2c94c",
        description: "Testing locally and fixing what comes up",
        from: ["In Progress"],
    },
    {
        name: "Ready for review",
        type: "started",
        position: 2.5,
        color: "#4ea7fc",
        description: "Fixes are in a commit or pull request waiting for review",
        from: ["In Review"],
    },
    {
        name: "In production",
        type: "started",
        position: 3,
        color: "#bb87fc",
        description: "Merged and deployed; testing on production",
    },
    {
        name: "Done",
        type: "completed",
        position: 3.5,
        color: "#5e6ad2",
        description: "Passed locally, and on production where the ticket has production steps",
    },
    {
        name: "Not doing",
        type: "canceled",
        position: 5,
        color: "#95a2b3",
        description: "Out of scope for launch",
        from: ["Canceled"],
    },
    { name: "Duplicate", type: "duplicate", position: 5, color: "#95a2b3", description: "" },
];
const HIDDEN_COLUMNS = ["Not doing", "Duplicate"];

const AUTOMATION = {
    group: { name: "Automation", color: "#6b7580" },
    labels: [
        { name: "Automated", color: "#2f7a52" },
        { name: "Partly automated", color: "#c49a2c" },
        { name: "Manual", color: "#a23b2c" },
    ],
};

const CHECK = process.argv.includes("--check");
const VERIFY = process.argv.includes("--verify");
const APPLY = process.argv.includes("--apply");
assert([CHECK, VERIFY, APPLY].filter(Boolean).length <= 1, "Use one of --check, --verify, --apply");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLAN_PATH = join(ROOT, ".docs", "launch-qa.md");
const NOT_CREATED = "Not created";

type Id = { id: string };
type Named = Id & { name: string };
type Team = (Named & { key: string }) | null;
type Nodes<T> = { nodes: T[] };
type State = Named & { type: string; color: string; position: number; description: string | null };
type Label = Named & { isGroup: boolean; parent: Id | null };
type Milestone = Named & { description: string | null; sortOrder: number };
type Project = Named & {
    description: string | null;
    content: string | null;
    projectMilestones: Nodes<Milestone>;
};
type Issue = Id & {
    identifier: string;
    title: string;
    description?: string | null;
    labels?: Nodes<Id>;
    project?: Id | null;
    projectMilestone?: Id | null;
    relations: Nodes<{ type: string; relatedIssue: Id }>;
};
type View = Named & {
    filterData?: { team?: { id?: { eq: string } } };
    organizationViewPreferences: (Id & { preferences: Record<string, unknown> }) | null;
};
type Plan = ReturnType<typeof readPlan>;
type Area = Plan["areas"][number];
type Ticket = Plan["tickets"][number];
type Ids = Map<string, string>;

function log(message: string) {
    process.stdout.write(message + "\n");
}

function gql<T = unknown>(query: string, variables: Record<string, unknown> = {}): T {
    const out = execFileSync(
        "linear",
        ["--workspace", WORKSPACE, "api", query, "--variables-json", JSON.stringify(variables)],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    const body = JSON.parse(out) as { data?: T; errors?: unknown };
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    if (!body.data) throw new Error("Linear returned no data");
    return body.data;
}

// Linear stores Markdown in its own normal form, so descriptions are compared after this.
function markdown(value: string | null | undefined) {
    return (value ?? "")
        .replace(/\[([^\]]+)\]\(<([^>]+)>\)/gu, (_match, label: string, href: string) =>
            [label, "http://" + label, "https://" + label, "mailto:" + label].includes(href)
                ? label
                : "[" + label + "](" + href + ")",
        )
        .replace(/\\([[\]_*])/gu, "$1")
        .replace(/\b_([^_\n]+)_\b/gu, "*$1*")
        .replace(/^\* /gmu, "- ")
        .replace(/\s+/gu, " ")
        .trim();
}

let changes = 0;
function step(message: string) {
    changes++;
    log(`${APPLY ? "" : "[dry run] "}${message}`);
}

// Reads the milestones, tickets, automation labels and dependencies from launch-qa.md.
function readPlan() {
    const text = readFileSync(PLAN_PATH, "utf8");
    const rows = new Map<string, { area: string; label: string; identifier: string | null }>();
    const identifiers = new Set<string>();
    for (const line of text.split("\n")) {
        const cells = line.split("|").map((c) => c.trim());
        const [, area, title, link, label] = cells;
        if (cells.length !== 6 || !area || !/^\d\. /.test(area)) continue;
        assert(title && link && label, "Incomplete row: " + line);
        assert(!rows.has(title), "Duplicate ticket: " + title);
        let identifier: string | null = null;
        if (link !== NOT_CREATED) {
            identifier =
                link.match(
                    new RegExp(
                        `^\\[(${TEAM.key}-\\d+)\\]\\(https://linear\\.app/${WORKSPACE}/issue/\\1\\)$`,
                    ),
                )?.[1] ?? null;
            assert(identifier && !identifiers.has(identifier), "Invalid issue link: " + link);
            identifiers.add(identifier);
        }
        rows.set(title, { area, label, identifier });
    }
    const areas = text
        .split(/\n(?=## \d\. )/)
        .slice(1)
        .map((chunk, index) => {
            const [head = "", ...rest] = chunk.split(/\n(?=### )/);
            const name = head.match(/^## (.+)$/m)?.[1];
            assert(name, "Missing milestone name");
            const paragraphs = head
                .replace(/\n---\s*$/, "")
                .split(/\n\n/)
                .map((p) => p.trim())
                .filter(Boolean);
            const outcome = paragraphs[1]?.replace(/\n/g, " ");
            const walk = paragraphs.find((p) => p.startsWith("**Walk:**"))?.replace(/\n/g, " ");
            assert(outcome && walk, "Missing milestone outcome or walk for " + name);
            const tickets = rest.map((t) => {
                const body = t.replace(/\n---\s*$/, "").trim();
                const title = body.match(/^### (.+)$/m)?.[1];
                assert(title);
                const row = rows.get(title);
                assert(row && row.area === name, "Wrong or missing milestone for " + title);
                const description = body.slice(body.indexOf("\n") + 1).trim();
                for (const heading of [
                    "Covers:",
                    "Before you start:",
                    "Where to test",
                    "QA steps",
                    "Done when:",
                    "Automated by",
                    "To automate",
                ]) {
                    assert(
                        description.includes("**" + heading + "**"),
                        title + " lacks " + heading,
                    );
                }
                const depends = description
                    .split("\n**Depends on:** ")[1]
                    ?.split("\n\n")[0]
                    ?.replace(/\s+/g, " ")
                    .trim();
                assert(depends, "Missing dependencies for " + title);
                if (row.label === "Automated") {
                    assert(
                        !description.includes("**By hand only**") &&
                            !description.includes("**Automated by**\n\n- None"),
                        "Incomplete automation for " + title,
                    );
                }
                return {
                    title,
                    identifier: row.identifier,
                    description,
                    depends,
                    automation: row.label,
                    blockedBy: Array<string>(),
                };
            });
            return { name, outcome, walk, sortOrder: (index + 1) * 1000, tickets };
        });
    const tickets = areas.flatMap((a) => a.tickets.map((t) => ({ ...t, area: a.name })));
    const titles = tickets.map((t) => t.title);
    assert.equal(titles.length, new Set(titles).size, "Duplicated ticket heading");
    assert.equal(rows.size, titles.length, "Table and ticket headings differ");
    for (const t of tickets) {
        if (!AUTOMATION.labels.some((l) => l.name === t.automation)) {
            throw new Error(`${t.title} has no Automation label in the table.`);
        }
        if (t.depends === "Nothing") continue;
        t.blockedBy = titles.filter((other) => t.depends.includes(other));
        const rest = [...t.blockedBy]
            .sort((a, b) => b.length - a.length)
            .reduce((left, title) => left.replace(title, ""), t.depends);
        if (t.blockedBy.length === 0 || rest.replace(/[,\s]/g, "") !== "") {
            throw new Error(`${t.title} depends on "${t.depends}", which names an unknown ticket.`);
        }
        assert(!t.blockedBy.includes(t.title), t.title + " depends on itself");
    }
    if (areas.length !== EXPECTED.areas || tickets.length !== EXPECTED.tickets) {
        throw new Error(
            `Expected ${EXPECTED.areas} milestones and ${EXPECTED.tickets} tickets, read ${areas.length} and ${tickets.length}.`,
        );
    }
    const remaining = new Map(tickets.map((t) => [t.title, t.blockedBy]));
    while (remaining.size) {
        const before = remaining.size;
        for (const [title, deps] of remaining)
            if (deps.every((dep) => !remaining.has(dep))) remaining.delete(title);
        assert(
            remaining.size < before,
            "Circular dependencies: " + [...remaining.keys()].join(", "),
        );
    }
    return { text, areas, tickets };
}

function findTeam(): Team {
    const data = gql<{ teams: Nodes<Named & { key: string; archivedAt: string | null }> }>(
        `query($key: String!) { teams(filter: { key: { eq: $key } }, includeArchived: true) { nodes { id key name archivedAt } } }`,
        { key: TEAM.key },
    );
    const team = data.teams.nodes[0];
    if (team && (team.name !== TEAM.name || team.archivedAt)) {
        throw new Error(
            `The key ${TEAM.key} belongs to the ${team.archivedAt ? "archived " : ""}team "${team.name}". Choose another key at the top of this script.`,
        );
    }
    return team ?? null;
}

function ensureTeam(): Team {
    const team = findTeam();
    if (team) {
        log(`Team ${TEAM.name} (${TEAM.key}) exists.`);
        return team;
    }
    step(`Create team ${TEAM.name} with key ${TEAM.key}.`);
    if (!APPLY) return null;
    return gql<{ teamCreate: { team: Named & { key: string } } }>(
        `mutation($input: TeamCreateInput!) { teamCreate(input: $input) { team { id key name } } }`,
        { input: { name: TEAM.name, key: TEAM.key } },
    ).teamCreate.team;
}

function ensureStates(team: Team): Ids {
    if (!team) {
        for (const s of STATES) step(`Set up state ${s.name} (${s.type}, position ${s.position}).`);
        return new Map();
    }
    const read = () =>
        gql<{ team: { states: Nodes<State> } }>(
            `query($id: String!) { team(id: $id) { states { nodes { id name type position color description } } } }`,
            { id: team.id },
        ).team.states.nodes;
    const existing = read();
    for (const want of STATES) {
        const same = existing.find((s) => s.name === want.name);
        const renamed = existing.find(
            (s) => (want.from ?? []).includes(s.name) && s.type === want.type,
        );
        const input = {
            name: want.name,
            color: want.color,
            description: want.description || null,
            position: want.position,
        };
        const current = same ?? renamed;
        if (current) {
            const matches =
                current.name === want.name &&
                current.color === want.color &&
                (current.description ?? "") === want.description &&
                current.position === want.position;
            if (matches) continue;
            step(`Update state ${current.name} to ${want.name}.`);
            if (APPLY) {
                gql(
                    `mutation($id: String!, $input: WorkflowStateUpdateInput!) { workflowStateUpdate(id: $id, input: $input) { success } }`,
                    { id: current.id, input },
                );
            }
        } else {
            step(`Create state ${want.name} (${want.type}).`);
            if (APPLY) {
                gql(
                    `mutation($input: WorkflowStateCreateInput!) { workflowStateCreate(input: $input) { success } }`,
                    { input: { ...input, type: want.type, teamId: team.id } },
                );
            }
        }
    }
    const extra = existing.filter(
        (s) => !STATES.some((w) => w.name === s.name || (w.from ?? []).includes(s.name)),
    );
    for (const s of extra) {
        log(`Note: the team has a state "${s.name}" the plan doesn't use. Archive it by hand.`);
    }
    return new Map((APPLY ? read() : existing).map((s) => [s.name, s.id]));
}

function ensureLabels(team: Team): Ids {
    if (!team) {
        step(
            `Create label group ${AUTOMATION.group.name} with ${AUTOMATION.labels.map((l) => l.name).join(", ")}.`,
        );
        return new Map();
    }
    const read = () =>
        gql<{ team: { labels: Nodes<Label> } }>(
            `query($id: String!) { team(id: $id) { labels(first: 100) { nodes { id name isGroup parent { id } } } } }`,
            { id: team.id },
        ).team.labels.nodes;
    let labels = read();
    let group = labels.find((l) => l.name === AUTOMATION.group.name && l.isGroup);
    if (!group) {
        step(`Create label group ${AUTOMATION.group.name}.`);
        if (APPLY) {
            group = gql<{ issueLabelCreate: { issueLabel: Label } }>(
                `mutation($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { issueLabel { id name isGroup parent { id } } } }`,
                { input: { ...AUTOMATION.group, isGroup: true, teamId: team.id } },
            ).issueLabelCreate.issueLabel;
        }
    }
    for (const want of AUTOMATION.labels) {
        if (labels.some((l) => l.name === want.name && group && l.parent?.id === group.id))
            continue;
        step(`Create label ${AUTOMATION.group.name} / ${want.name}.`);
        if (APPLY) {
            assert(group);
            gql(
                `mutation($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { success } }`,
                { input: { ...want, parentId: group.id, teamId: team.id } },
            );
        }
    }
    if (APPLY) labels = read();
    return new Map(
        labels
            .filter(
                (l) =>
                    group &&
                    l.parent?.id === group.id &&
                    AUTOMATION.labels.some((a) => a.name === l.name),
            )
            .map((l) => [l.name, l.id]),
    );
}

const TESTING = [
    "## Where to test",
    "**Local build.** Run `pnpm install`, `pnpm services:up`, `pnpm db:migrate`, `pnpm db:seed`, then `pnpm dev`, `pnpm bots` and `pnpm app` in separate terminals, and install the development build with `pnpm --filter app ios` on Shared iPhone 17 Pro or `pnpm --filter app android` on Linework_Pixel. Rally uses ports 9500 to 9519, and 19500 to 19519 for test stacks. Every vendor runs through a local stand-in. See `.docs/test-accounts.md` in the repository.",
    "**Regression checks.** Run `pnpm check` before every commit and `pnpm test:db` for database changes. Run the e2e suite for the platform you changed: `pnpm e2e:site`, `e2e:web`, `e2e:admin`, `e2e:store`, `e2e:api`, `e2e:ios` or `e2e:android`. One Maestro run at a time on the shared devices.",
    "**Build QA.** Round 3 of the build's QA left one iOS failure (RLY tickets name it under Open from the build's QA), Android not run, and the manual rows that need a vendor or a real phone. Each sits on the ticket that owns the flow with its command to reproduce.",
    "**Production.** Nothing is deployed and no vendor has been called. Production on Cloudflare and Neon and Store records, signed builds and review come first; the vendor tickets wait on them. Use a disposable account and delete it after each walk.",
].join("\n\n");

function projectContent(areas: Area[]) {
    const list = areas.map((a) => `- **${a.name}.** ${a.outcome}`).join("\n");
    return [
        "Rally is a live mental-maths duel app for iPhone, Android and the web, published by GalleoApp, Inc.",
        "",
        "In the [Rally repository](https://github.com/nbaghiro/rally), follow the launch plan in `.docs/launch-qa.md` and the start guide in `.docs/raul-start.md`. Work from the Rally launch board, top row first. Each ticket owns its flow, its regression coverage and its failures. Record the build, account, device, steps, results and remaining blockers. Finish each milestone with its walk, locally and in production where it applies.",
        "",
        "## Milestones",
        "",
        list,
        "",
        TESTING,
    ].join("\n");
}

function milestoneDescription(area: Area) {
    return `${area.outcome}\n\n${area.walk}`;
}

function ensureProject(team: Team, areas: Area[]) {
    let project = team
        ? gql<{ team: { projects: Nodes<Project> } }>(
              `query($id: String!) { team(id: $id) { projects(first: 50) { nodes { id name description content projectMilestones { nodes { id name description sortOrder } } } } } }`,
              { id: team.id },
          ).team.projects.nodes.find((p) => p.name === PROJECT.name)
        : undefined;
    const content = projectContent(areas);
    if (!project) {
        step(`Create project ${PROJECT.name} with its summary and testing instructions.`);
        if (APPLY) {
            assert(team);
            project = gql<{ projectCreate: { project: Project } }>(
                `mutation($input: ProjectCreateInput!) { projectCreate(input: $input) { project { id name description content projectMilestones { nodes { id name description sortOrder } } } } }`,
                {
                    input: {
                        ...PROJECT,
                        content,
                        teamIds: [team.id],
                        color: PROJECT_COLOR,
                        state: "started",
                    },
                },
            ).projectCreate.project;
        }
    } else if (
        project.description !== PROJECT.description ||
        markdown(project.content) !== markdown(content)
    ) {
        step("Update the project summary and testing instructions.");
        if (APPLY)
            gql(
                `mutation($id: String!, $input: ProjectUpdateInput!) { projectUpdate(id: $id, input: $input) { success } }`,
                { id: project.id, input: { description: PROJECT.description, content } },
            );
    }
    const milestones = new Map<string, string>();
    for (const area of areas) {
        let milestone = project?.projectMilestones.nodes.find((m) => m.name === area.name);
        const description = milestoneDescription(area);
        if (
            milestone &&
            (markdown(milestone.description) !== markdown(description) ||
                milestone.sortOrder !== area.sortOrder)
        ) {
            step("Update milestone " + area.name + ".");
            if (APPLY)
                gql(
                    `mutation($id: String!, $input: ProjectMilestoneUpdateInput!) { projectMilestoneUpdate(id: $id, input: $input) { success } }`,
                    { id: milestone.id, input: { description, sortOrder: area.sortOrder } },
                );
        }
        if (!milestone) {
            step(`Create milestone ${area.name} with its walk.`);
            if (APPLY) {
                assert(project);
                milestone = gql<{ projectMilestoneCreate: { projectMilestone: Milestone } }>(
                    `mutation($input: ProjectMilestoneCreateInput!) { projectMilestoneCreate(input: $input) { projectMilestone { id name description sortOrder } } }`,
                    {
                        input: {
                            projectId: project.id,
                            name: area.name,
                            description,
                            sortOrder: area.sortOrder,
                        },
                    },
                ).projectMilestoneCreate.projectMilestone;
            }
        }
        if (milestone) milestones.set(area.name, milestone.id);
    }
    return { id: project?.id, milestones };
}

function readIssues(team: Team) {
    if (!team) return [];
    return gql<{ team: { issues: Nodes<Issue> } }>(
        `query($id: String!) { team(id: $id) { issues(first: 100) { nodes { id identifier title description labels(first: 25) { nodes { id } } project { id } projectMilestone { id } relations(first: 20) { nodes { type relatedIssue { id } } } } } } }`,
        { id: team.id },
    ).team.issues.nodes;
}

function ensureIssues(
    team: Team,
    tickets: Ticket[],
    project: ReturnType<typeof ensureProject>,
    labels: Ids,
    states: Ids,
) {
    const existing = readIssues(team);
    const issues = new Map<string, Issue>();
    for (const t of tickets) {
        const issue = t.identifier
            ? existing.find((i) => i.identifier === t.identifier)
            : existing.find((i) => i.title === t.title);
        if (issue) {
            assert.equal(issue.title, t.title, "Title differs for " + issue.identifier);
            const milestoneId = project.milestones.get(t.area);
            const input: Record<string, unknown> = {};
            if (issue.project?.id !== project.id || issue.projectMilestone?.id !== milestoneId) {
                input.projectId = project.id;
                input.projectMilestoneId = milestoneId;
            }
            if (markdown(issue.description) !== markdown(t.description))
                input.description = t.description;
            const label = labels.get(t.automation);
            const current = issue.labels?.nodes.map((l) => l.id) ?? [];
            const managed = new Set(labels.values());
            if (
                label &&
                (!current.includes(label) || current.some((id) => id !== label && managed.has(id)))
            ) {
                input.labelIds = [...current.filter((id) => !managed.has(id)), label];
            }
            if (Object.keys(input).length) {
                step("Update " + issue.identifier + " (" + Object.keys(input).join(", ") + ").");
                if (APPLY)
                    gql(
                        `mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`,
                        { id: issue.id, input },
                    );
            }
            issues.set(t.title, issue);
            continue;
        }
        assert(
            !t.identifier,
            "Missing mapped issue " + t.identifier + " in Linear. Check before creating another.",
        );
        step(`Create issue "${t.title}" in ${t.area}, labelled ${t.automation}.`);
        if (!APPLY) continue;
        assert(team && project.id);
        const created = gql<{ issueCreate: { issue: Pick<Issue, "id" | "identifier" | "title"> } }>(
            `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { issue { id identifier title } } }`,
            {
                input: {
                    teamId: team.id,
                    projectId: project.id,
                    projectMilestoneId: project.milestones.get(t.area),
                    title: t.title,
                    description: t.description,
                    labelIds: [labels.get(t.automation)],
                    stateId: states.get("Backlog"),
                },
            },
        ).issueCreate.issue;
        issues.set(t.title, { ...created, relations: { nodes: [] } });
    }
    return issues;
}

function ensureRelations(tickets: Ticket[], issues: Map<string, Issue>) {
    for (const t of tickets) {
        for (const before of t.blockedBy) {
            const from = issues.get(before);
            const to = issues.get(t.title);
            const exists = from?.relations.nodes.some(
                (r) => r.type === "blocks" && r.relatedIssue.id === to?.id,
            );
            if (exists) continue;
            step(`"${before}" blocks "${t.title}".`);
            if (APPLY) {
                assert(from && to);
                gql(
                    `mutation($input: IssueRelationCreateInput!) { issueRelationCreate(input: $input) { success } }`,
                    { input: { type: "blocks", issueId: from.id, relatedIssueId: to.id } },
                );
            }
        }
    }
}

function ensureView(team: Team, states: Ids) {
    const views = gql<{ customViews: Nodes<View> }>(
        `{ customViews(first: 100) { nodes { id name filterData organizationViewPreferences { id preferences { layout issueGrouping issueSubGrouping viewOrdering showCompletedIssues showEmptyGroups showEmptyGroupsBoard hiddenColumns } } } } }`,
    ).customViews.nodes;
    let view = views.find((v) => v.name === VIEW.name && v.filterData?.team?.id?.eq === team?.id);
    if (!view) {
        step(
            `Create the shared view ${VIEW.name}: this team's issues, board, columns by status, rows by milestone.`,
        );
        if (!APPLY) return;
        assert(team);
        view = gql<{ customViewCreate: { customView: View } }>(
            `mutation($input: CustomViewCreateInput!) { customViewCreate(input: $input) { customView { name id organizationViewPreferences { id preferences { layout issueGrouping issueSubGrouping viewOrdering showCompletedIssues showEmptyGroups showEmptyGroupsBoard hiddenColumns } } } } }`,
            { input: { ...VIEW, shared: true, filterData: { team: { id: { eq: team.id } } } } },
        ).customViewCreate.customView;
    }
    const preferences = {
        layout: "board",
        issueGrouping: "workflowState",
        issueSubGrouping: "projectMilestone",
        viewOrdering: "manual",
        showCompletedIssues: "all",
        showEmptyGroups: true,
        showEmptyGroupsBoard: true,
        hiddenColumns: HIDDEN_COLUMNS.map((name) => states.get(name)).filter(Boolean),
    };
    const saved = view.organizationViewPreferences?.preferences;
    if (
        saved &&
        Object.entries(preferences).every(
            ([key, value]) => JSON.stringify(saved[key]) === JSON.stringify(value),
        )
    )
        return;
    step("Set the shared launch board layout.");
    if (APPLY && view.organizationViewPreferences) {
        gql(
            `mutation($id: String!, $input: ViewPreferencesUpdateInput!) { viewPreferencesUpdate(id: $id, input: $input) { success } }`,
            { id: view.organizationViewPreferences.id, input: { preferences } },
        );
    } else if (APPLY) {
        gql(
            `mutation($input: ViewPreferencesCreateInput!) { viewPreferencesCreate(input: $input) { success } }`,
            {
                input: {
                    type: "organization",
                    viewType: "customView",
                    customViewId: view.id,
                    preferences,
                },
            },
        );
    }
}

// After --apply, the table's Linear column links each ticket to its issue.
function writeIds(text: string, issues: Map<string, Issue>) {
    const lines = text.split("\n").map((line) => {
        const cells = line.split("|");
        if (cells.length !== 6 || !/^ \d\. /.test(cells[1] ?? "")) return line;
        const issue = issues.get(cells[2]?.trim() ?? "");
        if (!issue?.identifier) return line;
        cells[3] = ` [${issue.identifier}](https://linear.app/${WORKSPACE}/issue/${issue.identifier}) `;
        return cells.join("|");
    });
    writeFileSync(PLAN_PATH, lines.join("\n"));
    execFileSync("pnpm", ["exec", "prettier", "--write", "--ignore-path", "", PLAN_PATH], {
        cwd: ROOT,
        stdio: "inherit",
    });
    log("Wrote the issue ids into .docs/launch-qa.md.");
}

const plan = readPlan();
const blocks = plan.tickets.reduce((n, t) => n + t.blockedBy.length, 0);
log(
    `Read ${plan.areas.length} milestones, ${plan.tickets.length} tickets and ${blocks} blocking relations from launch-qa.md.`,
);
if (CHECK) process.exit(0);
const team = ensureTeam();
const states = ensureStates(team);
const labels = ensureLabels(team);
const project = ensureProject(team, plan.areas);
const issues = ensureIssues(team, plan.tickets, project, labels, states);
ensureRelations(plan.tickets, APPLY ? new Map(readIssues(team).map((i) => [i.title, i])) : issues);
ensureView(team, states);
if (APPLY) writeIds(plan.text, new Map(readIssues(team).map((i) => [i.title, i])));
else if (changes) {
    log(`No writes. ${changes} changes proposed; review them before running with --apply.`);
    if (VERIFY) process.exitCode = 1;
} else log("Linear matches the launch plan.");

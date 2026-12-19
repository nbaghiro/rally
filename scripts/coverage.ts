// Checks that every v1 surface in product.md has an e2e test on each platform it must be tested
// on, and regenerates .docs/surface-coverage.md. Playwright and API tests carry @s<id> in their
// titles or tags; Maestro flows carry `tags: [s<id>, ios, android]`. Unit, object and database
// tests don't count. Run as `pnpm check:coverage`.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const ROOT = join(import.meta.dirname, "..");

export const PLATFORMS = ["site", "web", "admin", "store", "api", "ios", "android"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** The platforms each v1 surface must have a tagged e2e test on. */
export const REQUIRED: Record<string, Platform[]> = {
    "1.1": ["site"],
    "1.2": ["web"],
    "1.3": ["ios", "android", "web"],
    "1.4": ["ios", "android", "web"],
    "1.5": ["ios", "android", "web"],
    "2.1": ["ios", "android"],
    "2.2": ["ios", "android", "api"],
    "2.3": ["ios", "android", "api"],
    "2.4": ["ios", "android", "api"],
    "2.5": ["ios", "android", "api"],
    "2.6": ["ios", "android", "api"],
    "2.8": ["ios", "android", "api"],
    "2.9": ["ios", "android", "api"],
    "2.10": ["ios", "android", "api"],
    "2.11": ["ios", "android", "api"],
    "2.13": ["ios", "android", "api"],
    "2.14": ["ios", "android", "api"],
    "3.1": ["ios", "android", "api"],
    "3.2": ["ios", "android", "api"],
    "3.3": ["ios", "android", "api"],
    "3.4": ["ios", "android", "api"],
    "3.5": ["ios", "android", "api"],
    "3.6": ["ios", "android", "api"],
    "4.1": ["ios", "android", "api"],
    "4.2": ["ios", "android", "api"],
    "5.1": ["ios", "android"],
    "5.2": ["ios", "android", "web"],
    "5.3": ["ios", "android", "admin"],
    "5.4": ["api", "admin", "ios", "android"],
    "5.5": ["ios", "android", "api"],
    "6.1": ["store"],
    "6.2": ["admin"],
    "6.3": ["api"],
};

export interface Surface {
    id: string;
    name: string;
    release: string;
    v1: boolean;
}

/** The rows of product.md's surface inventory table. */
export function readInventory(product: string): Surface[] {
    const start = product.indexOf("## Surface inventory");
    if (start < 0) throw new Error("product.md has no Surface inventory section");
    const section = product.slice(start, product.indexOf("\n## ", start + 1));
    const surfaces: Surface[] = [];
    for (const line of section.split("\n")) {
        const cells = line
            .split("|")
            .slice(1, -1)
            .map((cell) => cell.trim());
        const [id, name, , release] = cells;
        if (!id || !name || release === undefined || !/^\d+\.\d+$/.test(id)) continue;
        // "v1", "v1 (basic), v1.1 (plans)" ship in v1; "v1.1" and "v1.1 and later" don't.
        surfaces.push({ id, name, release, v1: /\bv1\b(?!\.)/.test(release) });
    }
    return surfaces;
}

export interface Tagged {
    file: string;
    title: string;
    platforms: Platform[];
    surfaces: string[];
}

const SURFACE_TAG = /@s(\d+\.\d+)\b/g;

/**
 * The tests in a Playwright file and the surfaces each is tagged with. A tag on a describe block
 * (in its title or its `tag` option) applies to every test in the file.
 */
export function readPlaywright(file: string, text: string, platform: Platform): Tagged[] {
    const code = text
        .split("\n")
        .filter((line) => !line.trim().startsWith("//"))
        .join("\n");
    const blockTags = new Set<string>();
    for (const match of code.matchAll(/test\.describe(?:\.\w+)?\(\s*([`"'])([^]*?)\1([^)]*)/g)) {
        for (const tag of `${match[2] ?? ""} ${match[3] ?? ""}`.matchAll(SURFACE_TAG)) {
            if (tag[1]) blockTags.add(tag[1]);
        }
    }
    const tests: Tagged[] = [];
    const title =
        /\btest(?:\.(?:only|skip|fixme|fail))?\(\s*([`"'])([^]*?)\1\s*,([^]*?)(?:async|\()/g;
    for (const match of code.matchAll(title)) {
        const text = `${match[2] ?? ""} ${match[3] ?? ""}`;
        const surfaces = new Set(blockTags);
        for (const tag of text.matchAll(SURFACE_TAG)) if (tag[1]) surfaces.add(tag[1]);
        if (surfaces.size === 0) continue;
        const name = (match[2] ?? "").replace(SURFACE_TAG, "").replace(/\s+/g, " ").trim();
        tests.push({ file, title: name, platforms: [platform], surfaces: [...surfaces] });
    }
    return tests;
}

/** A Maestro flow's surface tags and the platforms (ios, android) it's tagged for. */
export function readMaestro(file: string, text: string): Tagged | undefined {
    const header = text.split(/^---$/m)[0] ?? "";
    const tags = /^tags:\s*\[([^\]]*)\]/m.exec(header)?.[1];
    if (!tags) return undefined;
    const names = tags.split(",").map((tag) => tag.trim());
    const surfaces = names.flatMap((tag) => (/^s\d+\.\d+$/.test(tag) ? [tag.slice(1)] : []));
    const platforms = names.filter((tag): tag is Platform => tag === "ios" || tag === "android");
    const title = /^name:\s*(.+)$/m.exec(header)?.[1]?.trim() ?? file;
    return { file, title, platforms, surfaces };
}

function walk(dir: string, keep: (path: string) => boolean): string[] {
    if (!existsSync(dir)) return [];
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules") continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) found.push(...walk(path, keep));
        else if (keep(path)) found.push(path);
    }
    return found;
}

/** Every tagged e2e test in the repo. */
export function collect(root = ROOT): Tagged[] {
    const tests: Tagged[] = [];
    const e2e = join(root, "e2e");
    for (const path of walk(e2e, (p) => p.endsWith(".e2e.ts"))) {
        const project = relative(e2e, path).split("/")[0] as Platform;
        if (!PLATFORMS.includes(project)) continue;
        tests.push(...readPlaywright(relative(root, path), readFileSync(path, "utf8"), project));
    }
    const maestro = join(root, "apps/app/maestro");
    const flows = walk(maestro, (p) => p.endsWith(".yaml") && !p.includes("/shared/"));
    for (const path of flows) {
        const flow = readMaestro(relative(root, path), readFileSync(path, "utf8"));
        if (flow) tests.push(flow);
    }
    return tests;
}

export interface Report {
    surfaces: Surface[];
    tests: Tagged[];
    missing: { id: string; platform: Platform }[];
    problems: string[];
}

export function check(product: string, tests: Tagged[]): Report {
    const surfaces = readInventory(product);
    const problems: string[] = [];
    const v1 = surfaces.filter((s) => s.v1).map((s) => s.id);
    for (const id of v1) {
        if (!REQUIRED[id]) problems.push(`${id} is v1 in product.md but has no required platforms`);
    }
    for (const id of Object.keys(REQUIRED)) {
        if (!v1.includes(id)) problems.push(`${id} has required platforms but isn't v1`);
    }
    const known = new Set(surfaces.map((s) => s.id));
    for (const test of tests) {
        for (const id of test.surfaces) {
            if (!known.has(id))
                problems.push(`${test.file} is tagged s${id}, which isn't a surface`);
        }
        if (test.file.endsWith(".yaml") && test.platforms.length === 0) {
            problems.push(`${test.file} has surface tags but no ios or android tag`);
        }
    }
    const missing: Report["missing"] = [];
    for (const id of v1) {
        for (const platform of REQUIRED[id] ?? []) {
            const covered = tests.some(
                (t) => t.surfaces.includes(id) && t.platforms.includes(platform),
            );
            if (!covered) missing.push({ id, platform });
        }
    }
    return { surfaces, tests, missing, problems };
}

export function render(report: Report): string {
    const lines = [
        "# Surface coverage",
        "",
        "Generated by `pnpm check:coverage` (scripts/coverage.ts) from the surface inventory in",
        "`product.md` and the tags on the e2e tests. Edit the tests, not this file.",
        "",
        "Each cell counts the e2e tests tagged for that surface on that platform. A cell is blank",
        "where the platform isn't required, **missing** where it's required and nothing covers it.",
        "Playwright and API tests are tagged `@s<id>`; Maestro flows carry `tags: [s<id>, ios,",
        "android]`. Unit, object and database tests don't count here; `test-plan.md` lists them.",
        "",
        `Required cells covered: ${countCovered(report)} of ${countRequired(report)}.`,
        "",
        `| # | Surface | ${PLATFORMS.join(" | ")} |`,
        `| --- | --- | ${PLATFORMS.map(() => "---").join(" | ")} |`,
    ];
    for (const surface of report.surfaces.filter((s) => s.v1)) {
        const cells = PLATFORMS.map((platform) => {
            const count = report.tests.filter(
                (t) => t.surfaces.includes(surface.id) && t.platforms.includes(platform),
            ).length;
            const required = REQUIRED[surface.id]?.includes(platform) ?? false;
            if (count > 0) return required ? `${count}` : `(${count})`;
            return required ? "**missing**" : "";
        });
        lines.push(`| ${surface.id} | ${surface.name} | ${cells.join(" | ")} |`);
    }
    lines.push(
        "",
        "A count in brackets is a test on a platform the surface doesn't require.",
        "",
        "## Out of scope for v1",
        "",
    );
    for (const surface of report.surfaces.filter((s) => !s.v1)) {
        lines.push(`- ${surface.id} ${surface.name} (${surface.release})`);
    }
    lines.push("", "## Tests by surface", "");
    for (const surface of report.surfaces.filter((s) => s.v1)) {
        const tests = report.tests.filter((t) => t.surfaces.includes(surface.id));
        lines.push(`### ${surface.id} ${surface.name}`, "");
        if (tests.length === 0) lines.push("No tagged e2e tests yet.");
        for (const test of tests) {
            lines.push(`- ${test.platforms.join(", ")}: \`${test.file}\`, ${test.title}`);
        }
        lines.push("");
    }
    return `${lines.join("\n").trimEnd()}\n`;
}

function countRequired(report: Report): number {
    return report.surfaces
        .filter((s) => s.v1)
        .reduce((sum, s) => sum + (REQUIRED[s.id]?.length ?? 0), 0);
}

function countCovered(report: Report): number {
    return countRequired(report) - report.missing.length;
}

if (import.meta.main) {
    const product = readFileSync(join(ROOT, ".docs/product.md"), "utf8");
    const report = check(product, collect());
    writeFileSync(join(ROOT, ".docs/surface-coverage.md"), render(report));
    const failures = [
        ...report.problems,
        ...report.missing.map(({ id, platform }) => {
            const name = report.surfaces.find((s) => s.id === id)?.name ?? "";
            return `${id} ${name}: no e2e test tagged for ${platform}`;
        }),
    ];
    process.stdout.write(
        `${countCovered(report)} of ${countRequired(report)} required surface and platform cells covered.\n`,
    );
    if (failures.length > 0) {
        process.stderr.write(`${failures.join("\n")}\n`);
        process.exitCode = 1;
    }
}

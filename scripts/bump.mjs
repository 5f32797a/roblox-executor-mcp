// usage:
//   node scripts/bump.mjs 3.1.4
//   node scripts/bump.mjs patch|minor|major
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const arg = process.argv[2];
if (!arg) {
    console.error("usage: node scripts/bump.mjs <semver | patch | minor | major>");
    process.exit(1);
}

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
const current = pkg.version;

function compute(bump) {
    if (/^\d+\.\d+\.\d+$/.test(bump)) return bump;
    const [maj, min, pat] = current.split(".").map(Number);
    if (bump === "patch") return `${maj}.${min}.${pat + 1}`;
    if (bump === "minor") return `${maj}.${min + 1}.0`;
    if (bump === "major") return `${maj + 1}.0.0`;
    throw new Error(`bad arg: ${bump}`);
}

const next = compute(arg);
console.log(`[bump] ${current} -> ${next}`);

// package.json: version + connectorVersion
pkg.version = next;
if (pkg.connectorVersion !== undefined) pkg.connectorVersion = next;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

// package-lock.json: top two version fields, leave dep versions alone
const lockPath = path.join(root, "package-lock.json");
if (fs.existsSync(lockPath)) {
    let lock = fs.readFileSync(lockPath, "utf8");
    // only the first two `"version": "x.y.z"` (root + "" package)
    let hits = 0;
    lock = lock.replace(/"version":\s*"\d+\.\d+\.\d+"/g, (m) => {
        if (hits++ < 2) return `"version": "${next}"`;
        return m;
    });
    fs.writeFileSync(lockPath, lock);
}

// ui.luau: CONNECTOR_VERSION constant
const uiPath = path.join(root, "ui.luau");
if (fs.existsSync(uiPath)) {
    let ui = fs.readFileSync(uiPath, "utf8");
    ui = ui.replace(/(CONNECTOR_VERSION\s*=\s*)"[\d.]+"/, `$1"${next}"`);
    fs.writeFileSync(uiPath, ui);
}

// README.md: header pill, badge, and the most recent "new in v3.x.x" heading
// only swaps exact old version. older changelog sections stay put.
const readmePath = path.join(root, "README.md");
if (fs.existsSync(readmePath)) {
    let md = fs.readFileSync(readmePath, "utf8");
    md = md
        .replace(new RegExp(`<code>v${current.replace(/\./g, "\\.")}</code>`), `<code>v${next}</code>`)
        .replace(
            new RegExp(`what's%20new-v${current.replace(/\./g, "\\.")}-`),
            `what's%20new-v${next}-`
        );
    fs.writeFileSync(readmePath, md);
}

console.log(`[bump] done. files touched: package.json, package-lock.json, ui.luau, README.md`);
console.log(`[bump] add a "new in v${next}" section to README.md by hand`);

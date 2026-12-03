#!/usr/bin/env node
// #241: a scaffold with no node_modules used to look ready. init_project now puts the install
// step first in nextSteps, preflight has a project-deps check (Remotion and React resolvable from
// the project root) whose fix is the install command, and the playwright check passes only for a
// Playwright installed in the project, naming that install.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, distDir, check, finish } from "./_harness.mjs";

const { resolveFromProject, installCommand } = require(path.join(distDir, "tools", "preflight.js"));

/** Writes a fake installed package into <root>/node_modules/<name>. */
function fakeInstall(root, name, version) {
  const dir = path.join(root, "node_modules", ...name.split("/"));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version, main: "index.js" }));
  fs.writeFileSync(path.join(dir, "index.js"), "module.exports = {};\n");
}

const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-project-deps-empty-"));
const installed = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-project-deps-installed-"));
fakeInstall(installed, "remotion", "4.0.545");
fakeInstall(installed, "react", "19.3.1");
fakeInstall(installed, "playwright", "1.65.1");

console.log("\n== resolveFromProject looks inside the project only ==");
{
  check("nothing resolves in a project with no node_modules", resolveFromProject(empty, "remotion") === null && resolveFromProject(empty, "react") === null && resolveFromProject(empty, "playwright") === null);
  const r = resolveFromProject(installed, "remotion");
  // The folder is the real path: on macOS os.tmpdir() is /var/..., a symlink to /private/var/....
  check("an installed package resolves with its version and folder", r?.version === "4.0.545" && r.dir.startsWith(fs.realpathSync(installed)));
  check("playwright resolves from the project with its version", resolveFromProject(installed, "playwright")?.version === "1.65.1");
  // A project reached through a symlink (a junction on Windows) still finds its own install. This
  // failed on macOS CI, where every temp folder is behind the /var symlink.
  const linked = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ovs-project-deps-link-")), "project");
  fs.symlinkSync(installed, linked, "junction");
  check("a project reached through a symlink resolves its own install", resolveFromProject(linked, "remotion")?.version === "4.0.545");
  check("...and a package it does not have still does not resolve", resolveFromProject(linked, "left-pad") === null);
}

console.log("\n== the install command follows the lockfile ==");
{
  check("npm install with no lockfile", installCommand(empty) === "npm install");
  const pnpm = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-project-deps-pnpm-"));
  fs.writeFileSync(path.join(pnpm, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  check("pnpm install with a pnpm lockfile", installCommand(pnpm) === "pnpm install");
}

console.log("\n== preflight and init_project ==");
{
  const src = fs.readFileSync(path.join(distDir, "tools", "preflight.js"), "utf8");
  check("preflight has a project-deps check", /name: "project-deps"/.test(src));
  check("its fix is the project's install command", /installCommand\(projectRoot\)\} \(in \$\{projectRoot\}\)/.test(src));
  check("the playwright check passes only for the project's own install", /ok: projectPw !== null/.test(src) && /installed in this project/.test(src));
  check("a copy npx finds elsewhere is named but does not pass", /outside the project, which capture does not use/.test(src));
  const init = fs.readFileSync(path.join(distDir, "tools", "initProject.js"), "utf8");
  check("init_project puts the install step first when remotion does not resolve", /resolveFromProject\)\(projectRoot, "remotion"\)|resolveFromProject\(projectRoot, "remotion"\)/.test(init) && /Install the project's dependencies first/.test(init));
}

console.log("\n== the docs say the same ==");
{
  const root = path.join(distDir, "..", "..", "..");
  const api = fs.readFileSync(path.join(root, "packages", "docs", "API.md"), "utf8");
  const pipeline = fs.readFileSync(path.join(root, "packages", "docs", "PIPELINE.md"), "utf8");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  check("API.md describes project-deps and the playwright rule", /`project-deps` check/.test(api) && /installed in the project itself/.test(api));
  check("PIPELINE.md section 0 names the check and the nextSteps install", /project-deps/.test(pipeline) && /nextSteps/.test(pipeline));
  check("the README table has the project dependencies row", /The project's own dependencies/.test(readme) && /project-deps/.test(readme));
}

finish();

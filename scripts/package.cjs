"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
(async () => {
  const { packager } = await import("@electron/packager");
  const root = path.resolve(__dirname, ".."),
    work = path.resolve(root, "../../work/windows"),
    stage = path.join(work, "app-stage");
  if (!fs.existsSync(path.join(root, "vendor/tools/python/python.exe")))
    throw Error(
      "Restore vendor/tools and vendor/ThirdParty from the portable ZIP resources before rebuilding. See README.md.",
    );
  // python.exe needs the VC++ runtime; the embeddable build ships it beside python.exe.
  for (const dll of ["vcruntime140.dll"])
    if (!fs.existsSync(path.join(root, "vendor/tools/python", dll)))
      throw Error(
        dll +
          " is missing beside vendor/tools/python/python.exe; copy it from the Python embeddable ZIP so ClipDock starts on PCs without the Visual C++ Redistributable.",
      );
  fs.mkdirSync(stage, { recursive: true });
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  fs.writeFileSync(
    path.join(stage, "package.json"),
    JSON.stringify({
      name: pkg.name,
      productName: pkg.productName,
      version: pkg.version,
      description: pkg.description,
      main: pkg.main,
      author: pkg.author,
    }),
  );
  const build = spawnSync(
    process.execPath,
    [path.join(root, "node_modules/vite/bin/vite.js"), "build"],
    { cwd: root, stdio: "inherit" },
  );
  if (build.status !== 0) throw Error("Renderer build failed");
  for (const name of ["electron", "dist"]) {
    fs.rmSync(path.join(stage, name), { recursive: true, force: true });
    fs.cpSync(path.join(root, name), path.join(stage, name), {
      recursive: true,
    });
  }
  const stageModules = path.join(stage, "node_modules");
  fs.rmSync(stageModules, { recursive: true, force: true });
  const runtime = new Set(["youtubei.js"]);
  for (const name of runtime) {
    const source = path.join(root, "node_modules", name);
    const dependency = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
    for (const child of Object.keys(dependency.dependencies || {})) runtime.add(child);
    fs.mkdirSync(path.dirname(path.join(stageModules, name)), { recursive: true });
    fs.cpSync(source, path.join(stageModules, name), { recursive: true });
  }
  const result = await packager({
    dir: stage,
    name: "ClipDock",
    executableName: "ClipDock",
    platform: "win32",
    arch: "x64",
    electronVersion: pkg.devDependencies.electron,
    asar: true,
    prune: false,
    overwrite: true,
    out: path.join(work, "package"),
    download: { cacheRoot: path.join(work, "electron-cache") },
    icon: path.join(root, "assets/clipdock.ico"),
    appVersion: pkg.version,
    buildVersion: pkg.version,
    win32metadata: {
      CompanyName: "ClipDock",
      FileDescription: "ClipDock media workshop",
      ProductName: "ClipDock",
      "requested-execution-level": "asInvoker",
    },
    extraResource: [
      path.join(root, "vendor/tools"),
      path.join(root, "vendor/ThirdParty"),
    ],
  });
  const folder = result[0];
  fs.copyFileSync(
    path.join(root, "QUICK-START.txt"),
    path.join(folder, "READ-ME-FIRST.txt"),
  );
  fs.copyFileSync(
    path.join(root, "scripts/verify-windows.ps1"),
    path.join(folder, "Verify-Windows.ps1"),
  );
  fs.copyFileSync(path.join(root, "README.md"), path.join(folder, "README.md"));
  fs.copyFileSync(
    path.join(root, "VALIDATION.md"),
    path.join(folder, "VALIDATION.md"),
  );
  const release = pkg.version.split(".").slice(0, 2).join(".");
  const zip = path.resolve(root, `../ClipDock-${release}-Windows-x64.zip`);
  const r =
    process.platform === "win32"
      ? spawnSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            "Compress-Archive -LiteralPath '" +
              folder.replace(/'/g, "''") +
              "' -DestinationPath '" +
              zip.replace(/'/g, "''") +
              "' -Force",
          ],
          { stdio: "inherit" },
        )
      : spawnSync(
          "/usr/bin/ditto",
          ["-c", "-k", "--norsrc", "--noextattr", "--keepParent", folder, zip],
          {
            stdio: "inherit",
          },
        );
  if (r.status !== 0) throw Error("ZIP creation failed");
  console.log("Packaged " + zip);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

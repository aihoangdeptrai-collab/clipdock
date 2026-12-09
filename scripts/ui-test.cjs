const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
(async () => {
  const root = path.resolve(__dirname, ".."),
    work = path.resolve(root, "../../work/windows");
  fs.rmSync(path.join(work, "ui-state"), { recursive: true, force: true });
  const app = await electron.launch({
    args: [root, "--data-directory", path.join(work, "ui-state")],
    env: {
      ...process.env,
      CLIPDOCK_TEST_MAC_RESOURCES: path.resolve(
        root,
        "../ClipDock.app/Contents/Resources",
      ),
    },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  let errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.getByRole("heading", { name: "Search", exact: true }).waitFor();
    await page.waitForTimeout(2800);
    await page.screenshot({
      path: path.join(work, "windows-search-light.png"),
    });
    assert.equal(await page.title(), "ClipDock");
    await page.getByRole("button", { name: "Queue", exact: true }).click();
    await page.getByRole("heading", { name: "Ready when you are." }).waitFor();
    await page.screenshot({ path: path.join(work, "windows-empty-queue.png") });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(work, "windows-search-dark.png") });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Reduce animations", { exact: true }).check();
    await page.getByLabel("Appearance", { exact: true }).selectOption("light");
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    assert.equal(
      await page
        .locator(".drawing .reel")
        .first()
        .evaluate((e) => getComputedStyle(e).animationName),
      "none",
    );
    await page
      .getByRole("textbox", { name: "Search YouTube" })
      .fill("https://www.youtube.com/watch?v=Pka9aM1Vh4o");
    await page
      .locator("form")
      .getByRole("button", { name: "Search", exact: true })
      .click();
    await page.locator(".select-result").first().waitFor({ timeout: 90000 });
    await page.locator(".select-result").first().click();
    assert.equal(
      await page.getByLabel("Quality", { exact: true }).inputValue(),
      "0",
    );
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(work, "windows-results.png") });
    const dest = path.join(work, "ui-download");
    await page.evaluate(async (folder) => {
      const s = await window.clipdock.snapshot();
      await window.clipdock.options({
        ...s.state.options,
        videoFolder: folder,
        artwork: false,
      });
    }, dest);
    await page.getByRole("button", { name: /^Download selection/ }).click();
    await page.locator(".toast").waitFor();
    await page
      .getByRole("button", { name: /^Queue/ })
      .first()
      .click();
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
      const current = await page.evaluate(() => window.clipdock.snapshot());
      if (
        current.state.jobs.some((j) =>
          ["completed", "failed"].includes(j.status),
        )
      )
        break;
      await page.waitForTimeout(500);
    }
    const snap = await page.evaluate(() => window.clipdock.snapshot());
    const job = snap.state.jobs.at(-1);
    assert.equal(job.status, "completed", job.message);
    assert.equal(job.actualQuality.width, job.plannedQuality.width);
    assert.equal(job.actualQuality.height, job.plannedQuality.height);
    assert.equal(job.actualQuality.videoCodec, job.plannedQuality.videoCodec);
    await page.screenshot({
      path: path.join(work, "windows-queue-completed.png"),
    });
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await page.getByText("Saved · quality checked", { exact: true }).waitFor();
    await page.screenshot({ path: path.join(work, "windows-library.png") });
    await page.getByRole("button", { name: "Log", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1100, 740),
    );
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    await page.screenshot({ path: path.join(work, "windows-minimum.png") });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    );
    assert.equal(overflow, false);
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(work, "ui-result.json"),
      JSON.stringify(
        {
          errors,
          actualQuality: job.actualQuality,
          plannedQuality: job.plannedQuality,
          testedPlatform: process.platform,
          browserMethod: "Playwright Electron; Browser plugin not available",
        },
        null,
        2,
      ),
    );
    console.log(
      "PASS rendered UI: real search → select → download → verify → library; settings, reduced motion, logs and minimum window",
    );
  } finally {
    await page.evaluate(() => window.clipdock.pauseAll()).catch(() => {});
    await page.waitForTimeout(400).catch(() => {});
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

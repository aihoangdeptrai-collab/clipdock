const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
(async () => {
  const root = path.resolve(__dirname, ".."),
    work = path.resolve(root, "../../work/windows");
  const dir = path.join(work, "layout-state");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(
    path.join(work, "ui-state/state.json"),
    path.join(dir, "state.json"),
  );
  const app = await electron.launch({
    args: [root, "--data-directory", dir],
    env: {
      ...process.env,
      CLIPDOCK_TEST_MAC_RESOURCES: path.resolve(
        root,
        "../ClipDock.app/Contents/Resources",
      ),
    },
  });
  const page = await app.firstWindow();
  const errors = [];
  const networkFailures = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (r) =>
    networkFailures.push({ url: r.url(), error: r.failure()?.errorText }),
  );
  try {
    await page.getByRole("heading", { name: "Search", exact: true }).waitFor();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Reduce animations", { exact: true }).uncheck();
    await page.getByLabel("Appearance", { exact: true }).selectOption("light");
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    const first = await page.locator(".drawing svg").screenshot();
    await page.waitForTimeout(2400);
    const last = await page.locator(".drawing svg").screenshot();
    assert.ok(!first.equals(last), "Illustration did not visibly animate");
    await page.screenshot({ path: path.join(work, "final-light.png") });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    await page.waitForTimeout(2400);
    await page.screenshot({ path: path.join(work, "final-dark.png") });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Reduce animations", { exact: true }).check();
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    await page.waitForFunction(() =>
      document.documentElement.classList.contains("reduced"),
    );
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    const still = await page.locator(".drawing svg").screenshot();
    const box1 = await page.locator(".drawing svg").boundingBox();
    const animations = await page
      .locator(".drawing svg")
      .evaluate((e) => e.getAnimations({ subtree: true }).length);
    await page.waitForTimeout(300);
    const still2 = await page.locator(".drawing svg").screenshot();
    const box2 = await page.locator(".drawing svg").boundingBox();
    fs.writeFileSync(path.join(work, "reduced-first.png"), still);
    fs.writeFileSync(path.join(work, "reduced-second.png"), still2);
    const pixels = await app.evaluate(
      ({ nativeImage }, data) => {
        const a = nativeImage
          .createFromBuffer(Buffer.from(data[0], "base64"))
          .toBitmap();
        const b = nativeImage
          .createFromBuffer(Buffer.from(data[1], "base64"))
          .toBitmap();
        let changed = 0;
        for (let i = 0; i < a.length; i += 4)
          if (!a.subarray(i, i + 4).equals(b.subarray(i, i + 4))) changed++;
        return { changed, total: a.length / 4 };
      },
      [still.toString("base64"), still2.toString("base64")],
    );
    fs.writeFileSync(
      path.join(work, "motion-pixels.json"),
      JSON.stringify({ pixels, animations, box1, box2 }, null, 2),
    );
    console.log("Reduced motion comparison", pixels, animations, box1, box2);
    assert.equal(animations, 0, "Reduced-motion animation remains active");
    assert.deepEqual(box1, box2, "Artwork layout shifted");
    assert.equal(pixels.changed, 0, "Reduced-motion artwork pixels changed");
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await page.getByText("Saved · quality checked", { exact: true }).waitFor();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(work, "final-library.png") });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Appearance", { exact: true }).selectOption("light");
    await page
      .getByRole("button", { name: "Search", exact: true })
      .first()
      .click();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1000, 600),
    );
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(work, "final-minimum.png") });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const rect = await page.locator(".download-footer").boundingBox();
    assert.ok(rect && rect.height > 0);
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(work, "layout-result.json"),
      JSON.stringify(
        {
          errors,
          networkFailures,
          animatedArtworkChanges: true,
          reducedArtworkStable: true,
          horizontalOverflow: false,
          minimumWindow: [1000, 600],
          testedPlatform: process.platform,
        },
        null,
        2,
      ),
    );
    console.log(
      "PASS light/dark, real illustrated motion, reduced-motion pixel stability, history quality readouts, minimum desktop layout",
    );
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

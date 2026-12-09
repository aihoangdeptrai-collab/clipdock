"use strict";
const nodeFs = require("node:fs");
const nodeOs = require("node:os");
const path = require("node:path");
// Replaces the user's home folder and any cookie/authorization header text.
function redact(text, home = nodeOs.homedir()) {
  let out = String(text ?? "");
  if (home && home.length > 3) {
    const esc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(esc(home), "gi"), "%USERPROFILE%");
    out = out.replace(
      new RegExp(esc(home.replace(/\\/g, "/")), "gi"),
      "%USERPROFILE%",
    );
  }
  out = out.replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s'"]+/gi, "%USERPROFILE%");
  out = out.replace(/\/Users\/[^/\s'"]+/g, "%USERPROFILE%");
  out = out.replace(
    /\b(cookie|set-cookie|authorization)\s*[:=]\s*[^\n]*/gi,
    "$1: [redacted]",
  );
  return out;
}
class RollingLog {
  constructor({
    dir,
    name = "clipdock.log",
    maxBytes = 5 * 1024 * 1024,
    files = 3,
    fs = nodeFs,
    now = Date.now,
  }) {
    Object.assign(this, { dir, name, maxBytes, files, fs, now });
    this.file = path.join(dir, name);
    this.size = null;
  }
  rotate() {
    const { fs } = this;
    for (let i = this.files - 1; i >= 1; i--) {
      const from = i === 1 ? this.file : this.file + "." + (i - 1);
      const to = this.file + "." + i;
      try {
        if (fs.existsSync(from)) {
          fs.rmSync(to, { force: true });
          fs.renameSync(from, to);
        }
      } catch {}
    }
    this.size = 0;
  }
  write(event, data = {}) {
    try {
      const { fs } = this;
      fs.mkdirSync(this.dir, { recursive: true });
      if (this.size === null) {
        try {
          this.size = fs.statSync(this.file).size;
        } catch {
          this.size = 0;
        }
      }
      const line =
        redact(
          new Date(this.now()).toISOString() +
            " " +
            event +
            " " +
            JSON.stringify(data),
        ).replace(/[\r\n]+/g, " ") + "\n";
      if (this.size + Buffer.byteLength(line) > this.maxBytes) this.rotate();
      fs.appendFileSync(this.file, line, "utf8");
      this.size += Buffer.byteLength(line);
    } catch {}
  }
  tail(count = 200) {
    const { fs } = this;
    let lines = [];
    for (let i = this.files - 1; i >= 0; i--) {
      const f = i ? this.file + "." + i : this.file;
      try {
        lines = lines.concat(
          fs.readFileSync(f, "utf8").split("\n").filter(Boolean),
        );
      } catch {}
    }
    return lines.slice(-count);
  }
}
module.exports = { RollingLog, redact };

const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFile, readdir } = require("node:fs/promises");
const { createServer } = require("node:http");
const { once } = require("node:events");
const { join } = require("node:path");
const { test } = require("node:test");

const packRoot = join(__dirname, "..");

function runNode(args, input = "") {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, args, { timeout: 15_000 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`Node.js subprocess failed: ${stderr || error.message}`, { cause: error }));
      } else {
        resolve(stdout);
      }
    });
    child.stdin.end(input);
  });
}

async function runAction(name, parameters) {
  const entry = join(packRoot, "actions", `${name}.js`);
  return JSON.parse(await runNode([entry], `${JSON.stringify(parameters)}\n`));
}

test("complete MIT license and attribution", async () => {
  const license = await readFile(join(packRoot, "LICENSE"));
  assert.equal(createHash("sha256").update(license).digest("hex"),
    "19c3c4853b1e6ef6a7dabf41fdf427e44579637de81c40cd91b2275257f5d935");
  assert.equal(license.toString().split("\n")[2], "Copyright (c) 2025 Attune Automation");
});

test("pack manifest and package.json agree on license and version", async () => {
  const manifestLines = (await readFile(join(packRoot, "pack.yaml"), "utf8")).split("\n");
  const { version } = require("../package.json");
  assert.ok(manifestLines.includes("license: MIT"));
  assert.ok(manifestLines.includes(`version: "${version}"`));
});

test("action and sensor sources parse as JavaScript", async () => {
  for (const dir of ["actions", "sensors"]) {
    const sourceDir = join(packRoot, dir);
    for (const file of await readdir(sourceDir)) {
      if (file.endsWith(".js")) await runNode(["--check", join(sourceDir, file)]);
    }
  }
});

test("hello prints default and custom greetings", async () => {
  assert.deepEqual(await runAction("hello", {}), { message: "Hello, Node.js" });
  assert.deepEqual(await runAction("hello", { name: "Release check" }), { message: "Hello, Release check" });
});

test("read_counter formats default and supplied counters", async () => {
  const defaultCounter = await runAction("read_counter", {});
  assert.equal(defaultCounter.counter, 0);
  assert.equal(defaultCounter.rule_ref, "unknown");
  const counter = await runAction("read_counter", { counter: 42, rule_ref: "test.rule" });
  assert.equal(counter.counter, 42);
  assert.equal(counter.rule_ref, "test.rule");
});

test("HTTP example makes a real loopback request", async () => {
  const body = "release HTTP smoke\n";
  const server = createServer((_request, response) => response.end(body));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const result = await runAction("http_example", { url: `http://127.0.0.1:${server.address().port}/` });
    assert.equal(result.status_code, 200);
    assert.equal(result.snippet, body);
    assert.equal(result.success, true);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

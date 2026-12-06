const { spawnSync } = require("node:child_process");
const { mkdtempSync, readdirSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const temporaryRoot = path.resolve(tmpdir());
const output = mkdtempSync(
  path.join(temporaryRoot, "clicko-operations-tests-"),
);
function collect(directory, suffix) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory()
      ? collect(file, suffix)
      : file.endsWith(suffix)
        ? [file]
        : [];
  });
}
function run(args, env = process.env) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}
try {
  const sources = ["src", "server"]
    .flatMap((dir) => [
      ...collect(path.join(root, dir), ".test.ts"),
      ...collect(path.join(root, dir), ".test.tsx"),
    ])
    .filter((file) => !/[\\/]studios[\\/]/.test(file));
  const compiled = run([
    require.resolve("typescript/bin/tsc"),
    ...sources,
    "--target",
    "ES2022",
    "--module",
    "commonjs",
    "--moduleResolution",
    "node",
    "--jsx",
    "react-jsx",
    "--esModuleInterop",
    "--skipLibCheck",
    "--outDir",
    output,
  ]);
  process.exitCode =
    compiled ||
    run(["--test", `--test-concurrency=${process.env.CLICKO_AUDIT_CONCURRENCY === '1' ? 1 : 2}`, ...collect(output, ".test.js")], {
      ...process.env,
      NODE_ENV: "test",
      NODE_PATH: path.join(root, "node_modules"),
      CLICKO_DEV_MODE: "false",
      CLICKO_LOCAL_OWNER_MODE: "false",
      CLICKO_SOCIAL_SCHEDULER_ENABLED: "false",
    });
} finally {
  if (
    path.dirname(path.resolve(output)) === temporaryRoot &&
    path.basename(output).startsWith("clicko-operations-tests-")
  )
    rmSync(output, { recursive: true, force: true });
}

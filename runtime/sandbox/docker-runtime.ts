import { SANDBOX_LIMITS, type SandboxExecutionRequest, type SandboxExecutionResult } from "./sandbox-contract.ts";
import type { SandboxRuntime } from "./sandbox-runner.ts";
export type DockerRuntimeOptions = { dockerBinary: string; imageDigest: string };
export function countDiscoveredDenoTests(output: string): number | null {
  const matches = [...output.matchAll(/running\s+(\d+)\s+tests?\s+from/gi)];
  if (matches.length === 0) return null;
  return matches.reduce((sum, match) => sum + Number(match[1]), 0);
}
export function hasSuccessfulDenoTestRun(exitCode: number, output: string): boolean {
  const executedTests = countDiscoveredDenoTests(output);
  return exitCode === 0 && executedTests !== null && executedTests > 0;
}
export function hasDenoTestFiles(files: Array<{ path: string; content: string }>): boolean {
  return files.some((file) =>
    /(?:^|\/)[^/]+(?:_test|\.test)\.tsx?$/.test(file.path) &&
    /\bDeno\.test\s*\(/.test(file.content)
  );
}

function decode(bytes: Uint8Array): string { return new TextDecoder().decode(bytes).slice(0, SANDBOX_LIMITS.maxLogBytes); }
function safePath(path: string): string {
  if (!/^(?:src\/)?[A-Za-z0-9._/-]+\.(?:ts|tsx|js|mjs|json)$/.test(path) || path.startsWith("/") || path.split("/").includes("..")) throw new Error("UNSAFE_SANDBOX_PATH");
  return path;
}
export class DockerSandboxRuntime implements SandboxRuntime {
  constructor(private readonly options: DockerRuntimeOptions) {
    if (!options.dockerBinary.startsWith("/")) throw new Error("DOCKER_BINARY_MUST_BE_ABSOLUTE");
    if (!/@sha256:[a-f0-9]{64}$/.test(options.imageDigest)) throw new Error("SANDBOX_IMAGE_MUST_BE_PINNED_BY_DIGEST");
  }
  private async command(args: string[], timeoutMs: number) {
    const child = new Deno.Command(this.options.dockerBinary, {
      args, clearEnv: true, env: { PATH: "/usr/bin:/bin", HOME: "/tmp" },
      stdout: "piped", stderr: "piped", signal: AbortSignal.timeout(timeoutMs),
    });
    return await child.output();
  }
  async execute(request: SandboxExecutionRequest): Promise<SandboxExecutionResult> {
    const startedAt = new Date().toISOString();
    const workspace = await Deno.makeTempDir({ prefix: "agent-sandbox-" });
    const containerName = "agent-sandbox-" + crypto.randomUUID();
    let containerId = "", stdout = "", stderr = "";
    let exitCode: number | null = null;
    let status: SandboxExecutionResult["status"] = "unavailable";
    try {
      let totalBytes = 0;
      if (request.files.length < 1 || request.files.length > SANDBOX_LIMITS.maxFiles) throw new Error("SANDBOX_FILE_COUNT_LIMIT");
      if (!hasDenoTestFiles(request.files)) {
        status = "failed";
        exitCode = 1;
        stderr = "SANDBOX_TEST_FILES_REQUIRED: at least one *_test.ts or *.test.ts file containing Deno.test(...) is required.";
        return this.result(status, exitCode, stdout, stderr, request.actionHash, startedAt);
      }
      for (const file of request.files) {
        const relative = safePath(file.path), bytes = new TextEncoder().encode(file.content);
        totalBytes += bytes.byteLength;
        if (bytes.byteLength > SANDBOX_LIMITS.maxFileBytes || totalBytes > SANDBOX_LIMITS.maxBundleBytes) throw new Error("SANDBOX_BUNDLE_SIZE_LIMIT");
        const destination = workspace + "/" + relative, parent = destination.slice(0, destination.lastIndexOf("/"));
        await Deno.mkdir(parent, { recursive: true });
        await Deno.writeFile(destination, bytes, { createNew: true });
      }
      const args = [
        "create", "--name", containerName, "--network", "none",
        "--memory", SANDBOX_LIMITS.memory, "--cpus", SANDBOX_LIMITS.cpuCount,
        "--pids-limit", String(SANDBOX_LIMITS.pidsLimit), "--read-only",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--user", "65532:65532",
        "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=" + SANDBOX_LIMITS.tempStorage,
        "--mount", "type=bind,src=" + workspace + ",dst=/workspace,readonly",
        "--env", "HOME=/tmp", "--env", "DENO_DIR=/tmp/deno-dir",
        this.options.imageDigest, "deno", "test", "--no-prompt", "--cached-only",
        "--deny-net", "--deny-env", "--deny-run", "--deny-ffi",
        "--allow-read=/workspace", "--allow-write=/tmp", "/workspace",
      ];
      const created = await this.command(args, 10_000);
      if (created.code !== 0) { stderr = decode(created.stderr); status = "unavailable"; return this.result(status, null, stdout, stderr, request.actionHash, startedAt); }
      containerId = decode(created.stdout).trim().split(/\s+/)[0];
      if (!/^[a-f0-9]{12,64}$/i.test(containerId)) throw new Error("DOCKER_CREATE_RETURNED_INVALID_CONTAINER_ID");
      try {
        const started = await this.command(["start", "--attach", containerId], SANDBOX_LIMITS.timeoutMs);
        exitCode = started.code; stdout = decode(started.stdout); stderr = decode(started.stderr);
        const executedTests = countDiscoveredDenoTests(stdout);
        status = hasSuccessfulDenoTestRun(exitCode, stdout) ? "passed" : "failed";
        if (status === "failed" && (executedTests === null || executedTests === 0)) {
          stderr = (stderr ? stderr + "\n" : "") + "SANDBOX_NO_TESTS_EXECUTED: runtime output did not prove that at least one Deno test ran.";
        }
      } catch {
        status = "timed_out"; stderr = "Sandbox execution exceeded the configured time limit.";
        try { await this.command(["kill", containerId], 3_000); } catch { /* best-effort kill */ }
      }
    } catch (error) {
      status = "unavailable"; stderr = error instanceof Error ? error.message.slice(0, 500) : "Sandbox setup failed.";
    } finally {
      try { await this.command(["rm", "--force", containerId || containerName], 5_000); } catch { /* alert on orphan cleanup operationally */ }
      await Deno.remove(workspace, { recursive: true }).catch(() => {});
    }
    return this.result(status, exitCode, stdout, stderr, request.actionHash, startedAt);
  }
  private result(status: SandboxExecutionResult["status"], exitCode: number | null, stdout: string, stderr: string, actionHash: string, startedAt: string): SandboxExecutionResult {
    return {
      status, exitCode, stdout: stdout.slice(0, SANDBOX_LIMITS.maxLogBytes), stderr: stderr.slice(0, SANDBOX_LIMITS.maxLogBytes),
      actionHash, startedAt, finishedAt: new Date().toISOString(), runtime: "docker",
      networkEnabled: false, secretsMounted: false, productionAccess: false, artifactsPersisted: false,
    };
  }
}

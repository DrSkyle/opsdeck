import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The backend and the UI name every IPC command twice: `#[tauri::command]` plus `generate_handler!`
// in Rust and `invoke("…")` in TypeScript. The compiler checks only the Rust half, so a renamed or
// forgotten command reaches the release as «command not found» inside a running app. These tests
// read both sides and fail on a name that exists on only one of them.
const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

function files(dir: string, ext: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), ext) : e.name.endsWith(ext) ? [join(dir, e.name)] : [],
  );
}

function rustCommands(): Set<string> {
  // the attribute may be followed by a comment before the signature (clip_read explains itself)
  const command = /#\[tauri::command[^\]]*\](?:\s|\/\/[^\n]*)*(?:pub\s+)?(?:async\s+)?fn\s+([a-z0-9_]+)/g;
  const found = new Set<string>();
  for (const file of files(root("src-tauri/src"), ".rs")) {
    for (const m of readFileSync(file, "utf8").matchAll(command)) found.add(m[1]);
  }
  return found;
}

function registeredCommands(): Set<string> {
  const lib = readFileSync(join(root("src-tauri/src"), "lib.rs"), "utf8");
  const list = /generate_handler!\[([\s\S]*?)\]/.exec(lib)?.[1] ?? "";
  return new Set([...list.matchAll(/::([a-z0-9_]+)/g)].map((m) => m[1]));
}

function invokedCommands(): Set<string> {
  // invoke<Record<string, string>>("…"): the generic may contain nested angle brackets
  const invoke = /invoke\s*(?:<[^"(]*>)?\s*\(\s*"([a-z0-9_]+)"/g;
  const found = new Set<string>();
  for (const file of files(root("src"), ".ts")) {
    for (const m of readFileSync(file, "utf8").matchAll(invoke)) found.add(m[1]);
  }
  return found;
}

describe("IPC command contract", () => {
  const commands = rustCommands();
  const registered = registeredCommands();
  const invoked = invokedCommands();

  it("finds both sides (a broken pattern must not make the check pass)", () => {
    expect(commands.size).toBeGreaterThan(200);
    expect(invoked.size).toBeGreaterThan(200);
  });

  it("every command the UI invokes is registered in the backend", () => {
    expect([...invoked].filter((name) => !registered.has(name)).sort()).toEqual([]);
  });

  it("every #[tauri::command] is listed in generate_handler!", () => {
    expect([...commands].filter((name) => !registered.has(name)).sort()).toEqual([]);
  });

  it("every name in generate_handler! is a #[tauri::command]", () => {
    expect([...registered].filter((name) => !commands.has(name)).sort()).toEqual([]);
  });
});

#!/usr/bin/env node
// Build the Go agent server and place the binary where Tauri bundles it.
//
// Two outputs, on purpose:
//   sidexai/sidex-server/restazy-server(.exe)  -> found by `tauri dev`
//   src-tauri/restazy-server(.exe)             -> listed in bundle.resources,
//                                                 copied next to ideazy.exe by the installer
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = join(root, 'sidexai', 'sidex-server');
const exe = process.platform === 'win32' ? 'restazy-server.exe' : 'restazy-server';
const built = join(serverDir, exe);

try {
	execFileSync('go', ['build', '-tags', 'fts5', '-o', exe, './cmd/server'], {
		cwd: serverDir,
		stdio: 'inherit',
	});
} catch (err) {
	if (err.code === 'ENOENT') {
		console.error('[server] `go` not found in PATH. Install Go 1.26+ and retry.');
	} else {
		console.error('[server] go build failed');
	}
	process.exit(1);
}

if (!existsSync(built)) {
	console.error(`[server] build reported success but ${built} is missing`);
	process.exit(1);
}

const dest = join(root, 'src-tauri', exe);
copyFileSync(built, dest);
const mb = (statSync(dest).size / 1048576).toFixed(1);
console.log(`[server] ${exe} built (${mb} MB) -> src-tauri/${exe}`);

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('Windows startup uses a private fixed launcher and refuses foreign task/file state', { skip: process.platform !== 'win32' }, () => {
  const fixture = fileURLToPath(new URL('./helpers/windows-startup-tests.ps1', import.meta.url));
  const powershell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = JSON.parse(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fixture], { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: { ...process.env, PSModulePath: path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/Modules') } }));
  assert.equal(result.passed, 12);
  assert.equal(result.mockRegistrations, 1);
  assert.equal(result.mockStarts, 1);
});

function runLauncher(args, result) {
  const source = readFileSync(new URL('../scripts/windows/wsl-keepalive.js', import.meta.url), 'utf8');
  const calls = [];
  let exit;
  const WScript = {
    Arguments: { length: args.length, Item: i => args[i] },
    CreateObject(name) {
      assert.equal(name, 'WScript.Shell');
      return { Run(...params) { calls.push(params); return result; } };
    },
    Quit(code) { exit = code; },
  };
  runInNewContext(source, { WScript });
  return { calls, exit };
}

test('logon keeps WSL hidden and waits for its actual exit code', () => {
  for (const result of [0, 7]) {
    assert.deepEqual(runLauncher(['Ubuntu-24.04', 'runner'], result), {
      calls: [['"%SystemRoot%\\System32\\wsl.exe" -d Ubuntu-24.04 -u runner --exec /bin/sleep infinity', 0, true]],
      exit: result,
    });
  }
});

test('the launcher refuses unexpected arguments before starting WSL', () => {
  for (const args of [[], ['Ubuntu'], ['Ubuntu', 'runner', 'extra'], ['Ubuntu -u other', 'runner'], ['Ubuntu', 'a&b'], ['Ubuntu', '-u']]) {
    assert.deepEqual(runLauncher(args, 0), { calls: [], exit: 2 });
  }
});

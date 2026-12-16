import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const RECEIPT = 'paper-kit-host.json';
const CONFIG_KEYS = new Set(['root', 'instanceId', 'host', 'port', 'databasePort',
  'bootstrapCli', 'nodePath', 'persistentService', 'userHomeDir', 'runtimeDir']);
// In local_trusted mode Paperclip serves callers it can identify as this computer's own user. For a
// server inside WSL a browser on Windows is not one, so there the Board signs in.
const MODES = ['local_trusted', 'authenticated'];

function absolute(value, name) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || path.resolve(value) !== value || /[\r\n\0]/.test(value)) {
    throw new Error(`${name} must be an explicit normalized absolute path.`);
  }
  return value;
}

function target(given, dependencies = {}) {
  const platform = dependencies.platform ?? process.platform;
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Error('Unsupported host configuration field.');
  const extra = Object.keys(given).filter((key) => !CONFIG_KEYS.has(key));
  if (extra.length) {
    throw new Error(`Unsupported host configuration field${extra.length > 1 ? 's' : ''}: ${extra.join(', ')}. Allowed: ${[...CONFIG_KEYS].join(', ')}.`);
  }
  // host and persistentService each have one value for setup, so a config may leave them out. One
  // that names them is the same host as one that does not.
  const config = { ...given, host: given.host ?? '127.0.0.1', persistentService: given.persistentService ?? true };
  const root = absolute(config.root, 'root');
  if (root === path.parse(root).root || root === os.homedir() || os.homedir().startsWith(`${root}${path.sep}`)) {
    throw new Error('Unsafe root: choose a dedicated new instance directory.');
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(config.instanceId ?? '') || config.instanceId === 'default') {
    throw new Error('An explicit non-default instanceId is required.');
  }
  if (config.host !== '127.0.0.1') throw new Error('host must be the literal loopback address 127.0.0.1.');
  for (const name of ['port', 'databasePort']) {
    if (!Number.isInteger(config[name]) || config[name] < 1 || config[name] > 65535) throw new Error(`Invalid ${name}.`);
  }
  if (config.port === config.databasePort) throw new Error('HTTP and database ports must differ.');
  if (typeof config.persistentService !== 'boolean') throw new Error('persistentService must be boolean.');
  const nodePath = absolute(config.nodePath, 'nodePath');
  const bootstrapCli = absolute(config.bootstrapCli, 'bootstrapCli');
  const home = path.join(root, 'home'), paperclipHome = path.join(root, 'data');
  const instanceRoot = path.join(paperclipHome, 'instances', config.instanceId);
  const paths = {
    root, home, paperclipHome, instanceRoot,
    configPath: path.join(instanceRoot, 'config.json'), runtimeInfoPath: path.join(instanceRoot, 'runtime-info.json'),
    installManifest: path.join(paperclipHome, 'cli', 'install.json'),
    shimPath: path.join(home, '.local', 'bin', 'paperclipai'), launcherPath: path.join(root, 'launch-paperclip'),
    managerPath: path.join(root, 'paperclip'), receiptPath: path.join(root, RECEIPT),
    // The instance's own temp directory. Nothing outside the installation cleans it, so the launcher
    // empties it each time the server starts: Paperclip leaves entries in it that it never removes.
    tmpDir: path.join(root, 'tmp'),
  };
  // Native names the service after its manager: a launchd agent label on macOS, a systemd unit elsewhere.
  const serviceName = platform === 'darwin' ? `ing.paperclip.paperclipai.${config.instanceId}` : `paperclipai-${config.instanceId}.service`;
  if (config.persistentService) {
    absolute(config.userHomeDir, 'userHomeDir');
    if (platform !== 'darwin' || config.runtimeDir !== undefined) absolute(config.runtimeDir, 'runtimeDir');
    if (config.userHomeDir === root || config.userHomeDir.startsWith(`${root}${path.sep}`)) throw new Error('Service userHomeDir must identify the actual user home.');
    if (platform === 'darwin') {
      // launchd reads one plist and has no drop-ins; it is reached through the user's GUI domain.
      paths.serviceDefinitionPath = path.join(config.userHomeDir, 'Library', 'LaunchAgents', `${serviceName}.plist`);
    } else {
      paths.serviceDefinitionPath = path.join(config.userHomeDir, '.config', 'systemd', 'user', serviceName);
      paths.serviceDropInPath = `${paths.serviceDefinitionPath}.d/paper-kit.conf`;
    }
  }
  const run = dependencies.execFile ?? (async (file, args) => (await execFileAsync(file, args, { encoding: 'utf8' })).stdout);
  return { ...config, root, nodePath, bootstrapCli, paths, platform, serviceName, run, apiOrigin: `http://127.0.0.1:${config.port}` };
}

async function stat(file) {
  try { return await fs.lstat(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function safeAncestors(file) {
  for (let current = file; ; current = path.dirname(current)) {
    const info = await stat(current);
    if (info && (info.isSymbolicLink() || !info.isDirectory())) throw new Error(`Unsafe directory or symlink: ${current}`);
    if (current === path.dirname(current)) return;
  }
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw new Error(`Cannot read JSON at ${file}.`); }
}

function identity(t) {
  return { schemaVersion: 1, root: t.root, instanceId: t.instanceId, host: t.host, port: t.port,
    databasePort: t.databasePort, nodePath: t.nodePath,
    persistentService: t.persistentService ?? false, userHomeDir: t.userHomeDir ?? null, runtimeDir: t.runtimeDir ?? null };
}

async function ownership(t) {
  await safeAncestors(t.root);
  const rootInfo = await stat(t.root);
  if (!rootInfo) return null;
  if (rootInfo.uid !== process.getuid()) throw new Error('Unsafe root ownership.');
  await safeFile(t.paths.receiptPath);
  const receipt = await readJson(t.paths.receiptPath);
  if (!receipt) {
    if ((await fs.readdir(t.root)).length) throw new Error(`Refusing occupied unowned destination ${t.root}.`);
    return null;
  }
  // Only the fields Paper Kit records are compared.
  const expected = identity(t), recorded = receipt.target && typeof receipt.target === 'object' ? receipt.target : {};
  const differs = Object.keys(expected).filter((key) => JSON.stringify(recorded[key]) !== JSON.stringify(expected[key]));
  if (differs.length) {
    throw new Error(`${t.paths.receiptPath} was written for a different config: ${differs.join(', ')} `
      + `${differs.length > 1 ? 'differ' : 'differs'}. Use the config this host was prepared with.`);
  }
  for (const directory of [t.paths.home, t.paths.paperclipHome, t.paths.instanceRoot]) await safeAncestors(directory);
  // host-status prints what the link check read beside the receipt it was run for.
  return { ...receipt, isolatedHome: await isolatedHome(t) };
}

/** The instance home is the employees' home. An entry directly under it or under its .config that
 *  links out of the instance root hands them another home's settings or logins, and a linked .config
 *  makes native write its unit copy over the registered unit. Deeper links are not looked at.
 *  Returns the directories it read. A link out of the root is an error, so the list it returns is empty. */
async function isolatedHome(t) {
  const root = await fs.realpath(t.root), found = [];
  const inside = (place) => place === root || Boolean(place?.startsWith(`${root}${path.sep}`));
  // .config is read through a link that stays inside the root, the way tools read it. One that leaves
  // the root is reported as an entry of the home, and the other home's own links are not listed.
  const settings = path.join(t.paths.home, '.config');
  const directories = inside(await fs.realpath(settings).catch(() => null)) && (await fs.stat(settings)).isDirectory()
    ? [t.paths.home, settings] : [t.paths.home];
  for (const directory of directories) {
    for (const name of await fs.readdir(directory)) {
      const entry = path.join(directory, name);
      if (!(await stat(entry))?.isSymbolicLink()) continue;
      const written = await fs.readlink(entry), destination = await fs.realpath(entry).catch(() => null);
      // /dev/null is where a history file is pointed to keep nothing; it shares nothing.
      if (inside(destination) || destination === '/dev/null') continue;
      found.push(`${path.relative(t.paths.home, entry)} links to ${written}${destination === null ? ', which does not exist'
        : destination === written ? '' : ` (${destination})`}`);
    }
  }
  if (found.length) {
    throw new Error(`Instance home entry ${found.join('; ')}: outside the instance root. Replace each link with a file or `
      + 'directory of the instance\'s own. A login the instance needs is made there through the provider\'s own sign-in; '
      + 'a link to another home\'s login shares it with every company on the instance.');
  }
  return { checked: directories, linksOutsideRoot: found };
}

async function safeFile(file) {
  await safeAncestors(path.dirname(file));
  const info = await stat(file);
  if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.uid !== process.getuid())) {
    throw new Error(`Unsafe file ${file}.`);
  }
  return info;
}

function environment(t, management = false) {
  const env = {
    HOME: t.paths.home, PWD: t.paths.home, USER: os.userInfo().username, LOGNAME: os.userInfo().username,
    PATH: `${path.dirname(t.nodePath)}:${t.platform === 'darwin' ? '/opt/homebrew/bin:' : ''}/usr/local/bin:/usr/bin:/bin`, LANG: t.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8',
    PAPERCLIP_HOME: t.paths.paperclipHome,
    PAPERCLIP_INSTANCE_ID: t.instanceId, PAPERCLIP_CONFIG: t.paths.configPath,
    PORT: String(t.port), PAPERCLIP_NO_BROWSER: '1', PAPERCLIP_OPEN_ON_LISTEN: 'false',
    PAPERCLIP_CODEX_AUTH_CACHE: '0',
  };
  if (management) {
    // Native writes the unit again from the caller's environment on every service start, restart
    // and update, so each of those commands names the launcher. 'update' also writes the managed
    // shim, which lives under the instance HOME.
    if (management !== 'update') env.HOME = t.userHomeDir;
    env.PAPERCLIP_SHIM_PATH = t.paths.launcherPath;
    if (t.platform !== 'darwin') {
      env.XDG_RUNTIME_DIR = t.runtimeDir;
      env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${t.runtimeDir}/bus`;
    }
  }
  return env;
}

/** What the instance's own processes run with: the server and the agents it starts, through the
 *  launcher, and every command run through <root>/paperclip. host-prepare's own native calls use
 *  environment() alone. */
function instanceEnvironment(t, management = false) {
  return { ...environment(t, management), TMPDIR: t.paths.tmpDir };
}

async function command(t, args, phase, management = false) {
  try {
    return await execFileAsync(t.nodePath, args, { cwd: t.paths.home, env: environment(t, management),
      encoding: 'utf8', timeout: 1_200_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  } catch {
    // Native configuration may contain generated secrets. Do not copy command output into errors.
    throw new Error(`Native Paperclip ${phase} failed; inspect the dedicated instance locally.`);
  }
}

async function saveReceipt(t, state, service = null) {
  const temporary = `${t.paths.receiptPath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify({ target: identity(t), state, service }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, t.paths.receiptPath);
  } finally { await fs.rm(temporary, { force: true }); }
}

/** The instance's own Paperclip install, whichever release it holds: the managed store under the
 *  instance, the payload its manifest names, and the shim that runs it. */
async function installed(t) {
  await safeFile(t.paths.installManifest);
  const manifest = await readJson(t.paths.installManifest);
  if (!manifest) return null;
  const store = path.join(t.paths.paperclipHome, 'cli'), payloadPath = manifest.payloadPath;
  if (manifest.schemaVersion !== 1 || typeof payloadPath !== 'string' || path.resolve(payloadPath) !== payloadPath ||
      !payloadPath.startsWith(`${path.join(store, 'installs')}${path.sep}`) || !Array.isArray(manifest.previous)) {
    throw new Error('Native install manifest or destination mismatch.');
  }
  await safeAncestors(payloadPath);
  const marker = await fs.readFile(path.join(store, '.managed-install'), 'utf8');
  if (marker !== 'paperclipai managed install store v1\n') throw new Error('Native install store marker mismatch.');
  if (await fs.realpath(path.join(store, 'current')) !== await fs.realpath(payloadPath)) {
    throw new Error('Native install current payload mismatch.');
  }
  const packageRoot = path.join(payloadPath, 'node_modules', 'paperclipai');
  await safeAncestors(packageRoot);
  const pkg = await readJson(path.join(packageRoot, 'package.json'));
  if (pkg?.name !== 'paperclipai') throw new Error('Native installed package mismatch.');
  await safeFile(t.paths.shimPath);
  const currentEntrypoint = path.join(t.paths.paperclipHome, 'cli/current/node_modules/paperclipai/dist/index.js');
  const expectedShim = `#!/bin/sh\n# paperclipai managed install shim v1\nset -eu\nexport PATH=${shellQuote(path.dirname(t.nodePath))}:"\${PATH:-/usr/local/bin:/usr/bin:/bin}"\nexec ${shellQuote(t.nodePath)} ${shellQuote(currentEntrypoint)} "$@"\n`;
  if (await fs.readFile(t.paths.shimPath, 'utf8') !== expectedShim) throw new Error('Native managed shim mismatch.');
  return { payloadPath, packageRoot, currentEntrypoint, entrypoint: path.join(packageRoot, 'dist', 'index.js') };
}

async function configured(t, install) {
  if (!await safeFile(t.paths.configPath)) return false;
  if (!install) throw new Error('Native config exists without its verified install.');
  const c = await readJson(t.paths.configPath);
  const p = t.paths;
  if (c?.server?.host !== t.host || c.server.port !== t.port || c.server.bind !== 'loopback' ||
      !MODES.includes(c.server.deploymentMode) || c.server.exposure !== 'private' ||
      c.database.mode !== 'embedded-postgres' || c.database.embeddedPostgresPort !== t.databasePort ||
      c.database.embeddedPostgresDataDir !== path.join(p.instanceRoot, 'db') ||
      c.database.backup?.dir !== path.join(p.instanceRoot, 'data/backups') ||
      c.logging?.logDir !== path.join(p.instanceRoot, 'logs') ||
      c.storage?.provider !== 'local_disk' || c.storage.localDisk?.baseDir !== path.join(p.instanceRoot, 'data/storage') ||
      c.secrets?.provider !== 'local_encrypted' || c.secrets.localEncrypted?.keyFilePath !== path.join(p.instanceRoot, 'secrets/master.key') ||
      c.database.connectionString || c.llm) throw new Error('Native config target mismatch.');
  const envPath = path.join(p.instanceRoot, '.env');
  if (await safeFile(envPath)) {
    for (const line of (await fs.readFile(envPath, 'utf8')).split(/\r?\n/)) {
      if (!line.trim() || line.trimStart().startsWith('#')) continue;
      const key = line.match(/^(?:export )?([A-Z_][A-Z_0-9]*)=/)?.[1];
      if (!['PAPERCLIP_AGENT_JWT_SECRET', 'PAPERCLIP_TOOL_ACTION_SIGNING_SECRET'].includes(key)) {
        throw new Error('Unexpected environment setting in the dedicated native config.');
      }
    }
  }
  return true;
}

function initialConfig(t, release = os.release()) {
  const p = t.paths;
  // Public native config schema, @paperclipai/shared/config-schema, 2026.1012.0.
  // No LLM configuration: native per-employee provider setup is a later step.
  // The daily upkeep backs the database up, so Paperclip's own timer is off.
  return {
    $meta: { version: 1, updatedAt: new Date().toISOString(), source: 'configure' },
    database: { mode: 'embedded-postgres', embeddedPostgresDataDir: path.join(p.instanceRoot, 'db'),
      embeddedPostgresPort: t.databasePort, backup: { enabled: false, dir: path.join(p.instanceRoot, 'data/backups') } },
    logging: { mode: 'file', logDir: path.join(p.instanceRoot, 'logs') },
    server: { deploymentMode: /microsoft/i.test(release) ? 'authenticated' : 'local_trusted', exposure: 'private', bind: 'loopback', host: t.host,
      port: t.port, allowedHostnames: [], serveUi: true },
    auth: { baseUrlMode: 'auto', disableSignUp: false }, telemetry: { enabled: true },
    storage: { provider: 'local_disk', localDisk: { baseDir: path.join(p.instanceRoot, 'data/storage') } },
    secrets: { provider: 'local_encrypted', strictMode: false,
      localEncrypted: { keyFilePath: path.join(p.instanceRoot, 'secrets/master.key') } },
  };
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const shellQuote = (value) => `'${value.replaceAll("'", "'\"'\"'")}'`;

/** Makes the temp directory when it is missing, and leaves what is in it. */
const makeTemporaryDirectory = (t) => `[ -d ${shellQuote(t.paths.tmpDir)} ] || mkdir -m 700 ${shellQuote(t.paths.tmpDir)}`;

/** The launcher's lines before either exec. The server's start empties the temp directory and makes it
 *  again, so it does not grow; any other command only makes it when it is missing. The path in rm is
 *  the one written here, never a value from the environment or an argument. Before it, find opens every
 *  directory under that path to its owner, without following links, so that one left read-only or
 *  closed cannot stop rm and keep the server down. When the directory cannot be made, set -eu ends
 *  the script with mkdir's message. Kept to what dash and macOS's sh both run. */
function temporaryDirectory(t) {
  const tmp = shellQuote(t.paths.tmpDir);
  const open = `find ${tmp} -type d ! -perm -700 -exec chmod u+rwx {} \\; 2>/dev/null || :`;
  return `case "\${1-}" in\n  run) ${open}; rm -rf -- ${tmp}; mkdir -m 700 ${tmp} ;;\n  *) ${makeTemporaryDirectory(t)} ;;\nesac\n`;
}

function launcher(t) {
  const env = { ...instanceEnvironment(t), PAPERCLIP_SERVICE_MANAGED: '1' };
  const invoke = `${Object.entries(env).map(([key, value]) => shellQuote(`${key}=${value}`)).join(' ')} ${shellQuote(t.paths.shimPath)} "$@"`;
  return `#!/bin/sh\nset -eu\ncd ${shellQuote(t.paths.home)}\n${temporaryDirectory(t)}notify_socket=\${NOTIFY_SOCKET-}\nif [ -n "$notify_socket" ]; then\n  [ "\${#notify_socket}" -le 107 ] || exit 64\n  case "$notify_socket" in /*|@?*) ;; *) exit 64 ;; esac\n  case "$notify_socket" in *[!a-zA-Z0-9_./:@-]*|*/../*|*/./*|*//*|*/..|*/.) exit 64 ;; esac\n  exec /usr/bin/env -i "NOTIFY_SOCKET=$notify_socket" ${invoke}\nfi\nexec /usr/bin/env -i ${invoke}\n`;
}

/** The Paperclip CLI for this instance. Service commands get the user's service manager and the
 *  launcher setting. Paperclip's updater restarts the service, so it gets them too, from the instance
 *  home. Every other command gets the instance home as HOME and the Board's address, because a browser
 *  signed in at 127.0.0.1 is not signed in at the localhost that Paperclip's links would name. The
 *  service runs the instance, so the commands that would start it another way, or remove the install
 *  it runs, are refused. */
function manager(t) {
  const invoke = (env) => `exec /usr/bin/env -i "PWD=$PWD" "TERM=\${TERM-dumb}" ${Object.entries(env).filter(([key]) => key !== 'PWD')
    .map(([key, value]) => shellQuote(`${key}=${value}`)).join(' ')} ${shellQuote(t.paths.shimPath)} "$@"`;
  const refuse = (text) => `echo ${shellQuote(text)} >&2; exit 64`;
  return `#!/bin/sh\n# Paper Kit: the Paperclip CLI for ${t.instanceId}, in this instance's own environment.\nset -eu\numask 022\n${makeTemporaryDirectory(t)}\ncase "\${1-}" in\n`
    + `  update|upgrade) ${invoke(instanceEnvironment(t, 'update'))} ;;\n`
    + `  uninstall) ${refuse(`The service of this instance runs this Paperclip install. To stop it, use: ${t.paths.managerPath} service stop --instance ${t.instanceId}`)} ;;\n`
    + `  run|onboard) ${refuse(`Paper Kit prepared this instance and its service runs it. Use: ${t.paths.managerPath} service start|stop|restart|status --instance ${t.instanceId}. To watch a start in the foreground, stop the service, check that service status shows it inactive, then run: ${t.paths.launcherPath} run --instance ${t.instanceId}. The launcher does not check for a running service.`)} ;;\n`
    + `  service) [ "\${2-}" != uninstall ] || { ${refuse(`Paper Kit registered this service, and host-prepare cannot restore a removed one. To stop it, use: ${t.paths.managerPath} service stop --instance ${t.instanceId}`)}; }\n`
    + `    ${invoke(instanceEnvironment(t, true))} ;;\nesac\n${invoke({ ...instanceEnvironment(t), PAPERCLIP_SHIM_PATH: t.paths.launcherPath, PAPERCLIP_API_URL: t.apiOrigin })}\n`;
}

/** Native writes the unit again from the caller's environment. This drop-in keeps ExecStart on the launcher. */
function dropIn(t) {
  const quoted = t.paths.launcherPath.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('$', () => '$$').replaceAll('%', '%%');
  return `# Paper Kit: keeps ${t.instanceId} on its launcher when the unit file is rewritten.\n[Service]\nExecStart=\nExecStart="${quoted}" run --instance "${t.instanceId}"\n`;
}

/** The user's service manager, reached the way the native service commands reach it. */
async function systemctl(t, dependencies, args) {
  if (dependencies.systemctl) return dependencies.systemctl(args, environment(t, true));
  return (await execFileAsync('/usr/bin/systemctl', args, { env: environment(t, true), encoding: 'utf8' })).stdout;
}

async function replaceFile(file, contents, mode) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(temporary, contents, { flag: 'wx', mode });
    await fs.rename(temporary, file);
  } finally { await fs.rm(temporary, { force: true }); }
}

/** host-prepare writes both files; host-status only accepts them as Paper Kit wrote them. */
async function generatedServiceFiles(t, receipt, dependencies, repair) {
  const dropInPath = t.paths.serviceDropInPath;
  await safeFile(t.paths.managerPath);
  if (dropInPath) await safeFile(dropInPath);
  const read = async (file) => await stat(file) ? fs.readFile(file, 'utf8') : null;
  const command = await read(t.paths.managerPath), override = dropInPath ? await read(dropInPath) : null;
  if (!repair) {
    if (command !== manager(t)) {
      throw new Error('Management command missing or changed; run host-prepare with this config to write it.');
    }
    if (dropInPath && (override === null || sha256(override) !== receipt.service.dropInSha256)) {
      throw new Error('Service drop-in missing or changed; run host-prepare with this config to restore it.');
    }
    return;
  }
  if (command !== manager(t)) await replaceFile(t.paths.managerPath, manager(t), 0o700);
  if (!dropInPath) return;
  const canonical = dropIn(t);
  if (override !== canonical) await replaceFile(dropInPath, canonical, 0o644);
  if (override !== canonical || receipt.service.dropInSha256 !== sha256(canonical)) {
    await systemctl(t, dependencies, ['--user', 'daemon-reload']);
    receipt.service.dropInSha256 = sha256(canonical);
    await saveReceipt(t, receipt.state, receipt.service);
  }
}

/** Asks systemd what it would start now: the unit with every drop-in applied, as of its last reload. */
async function launcherIsStarted(t, dependencies, repair) {
  const show = async () => Object.fromEntries((await systemctl(t, dependencies,
    ['--user', 'show', path.basename(t.paths.serviceDefinitionPath), '--property=ExecStart,NeedDaemonReload']))
    .trim().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  let shown = await show();
  if (repair && shown.NeedDaemonReload !== 'no') {
    await systemctl(t, dependencies, ['--user', 'daemon-reload']);
    shown = await show();
  }
  if (shown.NeedDaemonReload !== 'no') throw new Error('The service manager has a reload pending for this service; run host-prepare with this config.');
  const started = shown.ExecStart?.match(/path=(.*?) ; argv\[\]=/)?.[1] ?? 'nothing';
  if (started !== t.paths.launcherPath) {
    throw new Error(`systemd would start ${started} for this service, not the launcher: another drop-in overrides Paper Kit's. Remove it, then run host-prepare with this config.`);
  }
}

function validNotifySocket(value) {
  return typeof value === 'string' && value.length > 1 && Buffer.byteLength(value) <= 107 &&
    /^(?:\/|@)[a-zA-Z0-9_./:@-]+$/.test(value) && !/(?:\/\.{1,2}(?:\/|$)|\/\/)/.test(value);
}

/** host-status verifies and writes nothing. host-prepare (repair) restores what Paper Kit owns. Its
 *  launcher and native-install refusals come before the first write. The management command is
 *  written before host-prepare asks for a running service to be stopped, because the request names
 *  it. The check of what systemd would start comes after Paper Kit's own files are back, so nothing
 *  else may be written before it. */
async function verifyServiceFiles(t, receipt, dependencies = {}, repair = false) {
  if (!t.persistentService) return;
  await safeFile(t.paths.launcherPath);
  await safeFile(t.paths.serviceDefinitionPath);
  await safeFile(t.paths.managerPath);
  const read = async (file) => await stat(file) ? fs.readFile(file, 'utf8') : null;
  const unit = await read(t.paths.serviceDefinitionPath), actual = await read(t.paths.launcherPath);
  if (unit !== null && !receipt?.service?.definitionSha256) {
    throw new Error('A service unit for this instance exists, but Paper Kit did not write it. Remove it or choose another instanceId, then run host-prepare again.');
  }
  if (unit === null && receipt?.service) throw new Error('Service definition missing from the verified target.');
  const legacyLauncher = actual !== null && actual !== launcher(t);
  const ownLauncher = legacyLauncher && Boolean(receipt?.service) && sha256(actual) === receipt.service.launcherSha256;
  const stop = `${t.paths.managerPath} service stop --instance ${t.instanceId}`;
  const stopFirst = `This host's service launcher is out of date. Stop the service with ${stop}, `
    + 'then run host-prepare with this config to replace the launcher and start the service on it.';
  if (legacyLauncher && !ownLauncher) throw new Error('Service launcher mismatch; refusing replacement.');
  if (legacyLauncher && !repair) {
    if (await stat(t.paths.managerPath)) throw new Error(stopFirst);
    throw new Error(`This host's service launcher is out of date, and this host has no ${t.paths.managerPath} yet. `
      + `Run host-prepare with this config: it writes that command, and if the service is running it asks for it to be stopped with ${stop} `
      + 'before it replaces the launcher and starts the service on it.');
  }
  const rewritten = unit !== null && sha256(unit) !== receipt.service.definitionSha256;
  const install = repair && (legacyLauncher || rewritten) ? await installed(t) : null;
  if (repair && (legacyLauncher || rewritten) && !install) throw new Error('Service repair requires its verified native install.');
  if (legacyLauncher) {
    if (await read(t.paths.managerPath) !== manager(t)) await replaceFile(t.paths.managerPath, manager(t), 0o700);
    const status = await serviceCommand(t, install, 'status');
    if (status.active || status.pid) throw new Error(stopFirst);
    await replaceFile(t.paths.launcherPath, launcher(t), 0o700);
    receipt.service.launcherSha256 = sha256(launcher(t));
    await saveReceipt(t, receipt.state, receipt.service);
  }
  if (!receipt?.service) return;
  await generatedServiceFiles(t, receipt, dependencies, repair);
  // With the drop-in in place, systemd itself confirms that a rewritten unit still starts the launcher.
  if (t.paths.serviceDropInPath) await launcherIsStarted(t, dependencies, repair);
  if (!rewritten) return;
  if (!repair && t.platform === 'darwin') {
    // launchd has nothing like a drop-in. It keeps the definition it loaded, so after a rewriting
    // restart the job still runs the launcher, and after a rewriting start or install it no longer does.
    throw new Error(`Service definition was rewritten outside Paper Kit; it starts ${unit.match(/<key>ProgramArguments<\/key>\s*<array>\s*<string>([^<]*)</)?.[1] ?? 'nothing'}. `
      + 'Nothing keeps the launcher in place on macOS: the service runs without it once launchd loads this definition, '
      + 'at once if a service start or install rewrote it and at the next login if a restart did. '
      + 'Run host-prepare with this config to restore the definition; that restarts the service.');
  }
  if (!repair) {
    throw new Error(`Service unit was rewritten outside Paper Kit; its ExecStart reads ${unit.match(/^ExecStart=(.*)$/m)?.[1] ?? 'missing'}. `
      + 'The drop-in still starts the service through the launcher. Run host-prepare with this config to restore the unit.');
  }
  // Native renders the unit again for the launcher, and that rendering becomes the recorded one.
  if ((await serviceCommand(t, install, 'install')).definitionPath !== t.paths.serviceDefinitionPath) throw new Error('Native service definition path mismatch.');
  receipt.service.definitionSha256 = sha256(await fs.readFile(t.paths.serviceDefinitionPath));
  await saveReceipt(t, receipt.state, receipt.service);
}

async function serviceCommand(t, install, verb) {
  const args = [install.entrypoint, 'service', verb, '--instance', t.instanceId];
  if (verb === 'install') args.push('--no-start-now');
  args.push('--json');
  const result = await command(t, args, `service ${verb}`, true);
  let value;
  try { value = JSON.parse(result.stdout); } catch { throw new Error('Native service returned no machine-readable result.'); }
  // On macOS install loads the job and, without a start, unloads it again; a rewritten definition is
  // unloaded first. launchd can answer before that process has gone, so host-prepare waits here for
  // the HTTP and database ports, up to a minute, and starts the service afterwards.
  for (let waited = 0; verb === 'install' && t.platform === 'darwin' && waited < 60_000
      && !(await portAvailable(t.port) && await portAvailable(t.databasePort)); waited += 250) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (value.supported === false || value.serviceName !== t.serviceName) throw new Error(`Native service identity mismatch or unavailable ${t.platform === 'darwin' ? 'launchd user domain' : 'systemd user manager'}.`);
  return value;
}

async function processIdentity(t, install, runtime) {
  if (runtime?.schemaVersion !== 1 || runtime.instanceId !== t.instanceId || runtime.host !== t.host ||
      runtime.port !== t.port || !Number.isInteger(runtime.pid) || runtime.pid <= 0 ||
      runtime.dashboardUrl?.replace(/\/$/, '') !== t.apiOrigin) throw new Error('Occupied port has no matching runtime identity.');
  if (t.platform === 'darwin') return processIdentityWithoutProc(t, install, runtime);
  let env, cmdline;
  try {
    env = Object.fromEntries((await fs.readFile(`/proc/${runtime.pid}/environ`, 'utf8')).split('\0').filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    cmdline = (await fs.readFile(`/proc/${runtime.pid}/cmdline`, 'utf8')).split('\0');
    const expected = instanceEnvironment(t);
    if (env.NOTIFY_SOCKET !== undefined && (!t.persistentService || !validNotifySocket(env.NOTIFY_SOCKET))) throw new Error('notification socket mismatch');
    const allowed = { ...expected, PAPERCLIP_SERVICE_MANAGED: '1', ...(env.NOTIFY_SOCKET === undefined ? {} : { NOTIFY_SOCKET: env.NOTIFY_SOCKET }) };
    if (Object.keys(env).some((key) => !(key in allowed)) ||
        Object.entries(expected).some(([key, value]) => key === 'PATH'
          ? ![value, `${path.dirname(t.nodePath)}:${value}`].includes(env[key]) : env[key] !== value) ||
        await fs.realpath(`/proc/${runtime.pid}/exe`) !== await fs.realpath(t.nodePath) ||
        await fs.realpath(cmdline[1]) !== await fs.realpath(install.entrypoint) || !cmdline.includes('run')) {
      throw new Error('mismatch');
    }
    const links = await Promise.all((await fs.readdir(`/proc/${runtime.pid}/fd`)).map(async (fd) => {
      try { return await fs.readlink(`/proc/${runtime.pid}/fd/${fd}`); } catch { return ''; }
    }));
    const socketIds = new Set(links.filter((link) => link.startsWith('socket:[')).map((link) => link.slice(8, -1)));
    const tcp = await fs.readFile(`/proc/${runtime.pid}/net/tcp`, 'utf8');
    if (!tcp.split('\n').slice(1).some((line) => {
      const fields = line.trim().split(/\s+/);
      return fields[1] === `0100007F:${t.port.toString(16).toUpperCase().padStart(4, '0')}` &&
        fields[3] === '0A' && socketIds.has(fields[9]);
    })) throw new Error('socket mismatch');
  } catch { throw new Error('Runtime process identity or clean environment mismatch.'); }
}

/** macOS has no /proc. The process must run this install's entrypoint with the selected node and
 *  listen on the instance port. Its environment is not read: it is the launcher's, because the pid is
 *  the launchd job's (inspectHost compares them) and that job's definition and launcher are verified. */
async function processIdentityWithoutProc(t, install, runtime) {
  try {
    if (!t.persistentService) throw new Error('no registered service');
    // ps joins arguments with spaces, including when a path contains a space itself.
    const commandLine = (await t.run('/bin/ps', ['-ww', '-p', String(runtime.pid), '-o', 'args='])).trim();
    const nodePaths = [t.nodePath, await fs.realpath(t.nodePath)];
    const entrypoints = [install.currentEntrypoint, install.entrypoint];
    if (!nodePaths.some((node) => entrypoints.some((entrypoint) =>
      commandLine === `${node} ${entrypoint} run --instance ${t.instanceId}`))) throw new Error('mismatch');
    const listening = await t.run('/usr/sbin/lsof', ['-nP', '-a', '-p', String(runtime.pid), `-iTCP@127.0.0.1:${t.port}`, '-sTCP:LISTEN', '-Fn']);
    if (!listening.split('\n').includes(`n127.0.0.1:${t.port}`)) throw new Error('socket mismatch');
  } catch { throw new Error('Runtime process identity mismatch.'); }
}

async function health(t, install) {
  if (await portAvailable(t.port)) return { ok: false, status: 'not-listening' };
  await safeFile(t.paths.runtimeInfoPath);
  const runtime = await readJson(t.paths.runtimeInfoPath);
  await processIdentity(t, install, runtime);
  let response, body;
  try {
    response = await fetch(`${t.apiOrigin}/api/health`, { redirect: 'error', signal: AbortSignal.timeout(2_000) });
    body = await response.json();
  } catch { throw new Error('Verified runtime did not return native health.'); }
  if (!response.ok || body.status !== 'ok' || !MODES.includes(body.deploymentMode) || body.deploymentExposure !== 'private') {
    throw new Error('Native runtime health or mode mismatch.');
  }
  return { ok: true, status: body.status, pid: runtime.pid,
    deploymentMode: body.deploymentMode, deploymentExposure: body.deploymentExposure };
}

async function portAvailable(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (error) => error.code === 'EADDRINUSE' ? resolve(false) : reject(error));
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

export async function prepareHost(config, dependencies = {}) {
  const t = target(config, dependencies);
  if (!['linux', 'darwin'].includes(t.platform)) throw new Error('Host bootstrap requires Linux (including WSL Ubuntu) or macOS.');
  if (t.platform === 'darwin' && t.persistentService) {
    // Paperclip writes the plist before calling launchctl. Check the domain while setup can still be retried.
    try { await t.run('/bin/launchctl', ['print', `gui/${process.getuid()}`]); }
    catch { throw new Error('Paperclip requires a macOS graphical login for the installation user. Sign in to macOS as that user and rerun host-prepare.'); }
  }
  const owned = await ownership(t);
  if (t.persistentService && !owned && await stat(t.paths.serviceDefinitionPath)) throw new Error('Refusing existing unrelated service unit.');
  await verifyServiceFiles(t, owned, dependencies, true);
  if (!await portAvailable(t.port) && owned) {
    const current = await inspectHost(config, dependencies);
    if (current.health.ok) return current;
  }
  for (const port of [t.port, t.databasePort]) if (!await portAvailable(port)) throw new Error(`Target port ${port} is occupied.`);
  // bootstrapCli runs only to install, so a host that has its install keeps it whatever bootstrapCli is.
  let install = await installed(t);
  if (!install) {
    if (!await stat(t.bootstrapCli)) throw new Error('Explicit native bootstrapCli is missing.');
    const bootstrapPackage = await readJson(path.resolve(path.dirname(t.bootstrapCli), '..', 'package.json'));
    if (bootstrapPackage?.name !== 'paperclipai') throw new Error('bootstrapCli is not the paperclipai CLI.');
  }
  const nodeVersion = await execFileAsync(t.nodePath, ['--version'], { env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, encoding: 'utf8' });
  const nodeParts = nodeVersion.stdout.trim().match(/^v24\.(\d+)\.(\d+)$/);
  if (!nodeParts || Number(nodeParts[1]) < 11) throw new Error(`A ${t.platform === 'darwin' ? 'macOS' : 'Linux'} Node 24.11 or newer 24.x executable is required.`);
  await fs.mkdir(t.root, { recursive: true, mode: 0o700 });
  for (const directory of [t.paths.home, t.paths.paperclipHome]) await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await saveReceipt(t, 'preparing', owned?.service);
  if (!install) {
    // Asked for no version, Paperclip's installer takes the latest stable release.
    await command(t, [t.bootstrapCli, 'install', '--yes'], 'install');
    install = await installed(t);
    if (!install) throw new Error('Native install did not produce its manifest.');
  }
  if (!await stat(t.paths.configPath)) {
    await fs.mkdir(t.paths.instanceRoot, { recursive: true, mode: 0o700 });
    await fs.writeFile(t.paths.configPath, `${JSON.stringify(initialConfig(t, dependencies.release), null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  }
  await configured(t, install);
  // Existing-config onboarding initializes secrets natively. Omitting --yes prevents startup.
  await command(t, [install.entrypoint, 'onboard', '--config', t.paths.configPath,
    '--data-dir', t.paths.paperclipHome, '--no-install-service'], 'existing-config onboarding');
  await configured(t, install);
  let serviceBinding = owned?.service ?? null;
  if (t.persistentService) {
    if (!await stat(t.paths.launcherPath)) await fs.writeFile(t.paths.launcherPath, launcher(t), { mode: 0o700, flag: 'wx' });
    if (!serviceBinding) {
      if (await stat(t.paths.serviceDefinitionPath)) throw new Error('Refusing existing unrelated service unit.');
      const result = await serviceCommand(t, install, 'install');
      if (result.installed !== true || result.definitionPath !== t.paths.serviceDefinitionPath) throw new Error('Native service definition path mismatch.');
      await safeFile(t.paths.serviceDefinitionPath);
      serviceBinding = { serviceName: result.serviceName, definitionSha256: sha256(await fs.readFile(t.paths.serviceDefinitionPath)),
        launcherSha256: sha256(await fs.readFile(t.paths.launcherPath)) };
      await saveReceipt(t, 'service-installed', serviceBinding);
      await generatedServiceFiles(t, { state: 'service-installed', service: serviceBinding }, dependencies, true);
      if (t.paths.serviceDropInPath) await launcherIsStarted(t, dependencies, true);
    }
    let status = await serviceCommand(t, install, 'status');
    if (!status.active) status = await serviceCommand(t, install, 'start');
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const runtime = await readJson(t.paths.runtimeInfoPath);
      if (runtime?.pid === status.pid && !await portAvailable(t.port)) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
      // launchd reports a job's pid once the job has spawned, and may have started it again since.
      if (t.platform === 'darwin') status = await serviceCommand(t, install, 'status');
    }
    if ((await readJson(t.paths.runtimeInfoPath))?.pid !== status.pid || await portAvailable(t.port)) {
      throw new Error('Native service did not publish its matching runtime identity at the selected port.');
    }
    await health(t, install);
  }
  await saveReceipt(t, t.persistentService ? 'running' : 'prepared', serviceBinding);
  return inspectHost(config, dependencies);
}

export async function inspectHost(config, dependencies = {}) {
  const t = target(config, dependencies);
  const owned = await ownership(t);
  const install = owned ? await installed(t) : null;
  const isConfigured = owned ? await configured(t, install) : false;
  await verifyServiceFiles(t, owned, dependencies);
  const currentHealth = isConfigured ? await health(t, install) : { ok: false, status: 'not-listening' };
  const nativeStatus = t.persistentService && owned?.service && install ? await serviceCommand(t, install, 'status') : null;
  if (currentHealth.ok && t.persistentService && (!nativeStatus?.active || nativeStatus.pid !== currentHealth.pid)) {
    throw new Error('Native service runtime PID mismatch.');
  }
  const service = nativeStatus ? { platform: nativeStatus.platform, serviceName: nativeStatus.serviceName,
    installed: nativeStatus.installed, active: nativeStatus.active, enabled: nativeStatus.enabled,
    pid: nativeStatus.pid, linger: nativeStatus.linger ?? null } : null;
  return { apiOrigin: t.apiOrigin, instanceId: t.instanceId,
    paths: { ...t.paths, payloadPath: install?.payloadPath ?? null }, installed: Boolean(install), configured: isConfigured,
    health: currentHealth, service, isolatedHome: owned?.isolatedHome ?? null, state: currentHealth.ok ? 'running' : isConfigured ? 'prepared' : owned ? 'preparing' : 'absent' };
}

const commands = { 'host-prepare': prepareHost, 'host-status': inspectHost };
const usage = `Paper Kit host (Linux, including WSL, or macOS)\n\n`
  + `  node scripts/host.mjs host-prepare --config <private-host.json>\n`
  + `  node scripts/host.mjs host-status --config <private-host.json>\n\n`
  + `host-prepare installs the latest stable Paperclip.\n`;

async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: { config: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true });
  if (values.help) return process.stdout.write(usage);
  const [name] = positionals;
  if (positionals.length !== 1 || !Object.hasOwn(commands, name) || !values.config) throw new Error(usage);
  // Paperclip refuses a program file of its install that others can change, as umask 002 leaves it.
  process.umask(0o022);
  const result = await commands[name](JSON.parse(await fs.readFile(values.config, 'utf8')));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

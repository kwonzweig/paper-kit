import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { unusedPorts } from './helpers/ports.mjs';

// The supported host and /proc assertions require Linux and Paperclip's Node 24 runtime.
const test = process.platform === 'linux' && Number(process.versions.node.split('.')[0]) === 24 ? nodeTest : nodeTest.skip;

const hostModule = new URL('../scripts/host.mjs', import.meta.url);
const reloads = [];
const fakeCli = (env) => path.join(env.PAPERCLIP_HOME, 'cli/current/node_modules/paperclipai/dist/index.js');
const systemTools = async (file, args) => (await execFileAsync(path.basename(file), args)).stdout;
const loadHost = async (platform, tools, release = '6.8.0-generic') => {
  const host = await import(hostModule);
  // systemctl --user is answered by the fake CLI's unit loader, in the environment host.mjs passes.
  const dependencies = { release, systemctl: async (args, env) => {
    if (args.includes('daemon-reload')) reloads.push(args.join(' '));
    return (await execFileAsync(process.execPath, [fakeCli(env), '__systemd', ...args], { env })).stdout;
  } };
  // Another platform is simulated on this Linux host: /bin/ps and /usr/sbin/lsof of macOS are answered
  // by the Linux tools of the same name. No test here runs on a Mac.
  if (platform) Object.assign(dependencies, { platform, execFile: tools ?? (async (file, args) =>
    file === '/bin/launchctl' && args.join(' ') === `print gui/${process.getuid()}` ? '' : systemTools(file, args)) });
  return { ...host, prepareHost: (config) => host.prepareHost(config, dependencies),
    inspectHost: (config) => host.inspectHost(config, dependencies) };
};

// External native boundaries only. Shapes and helper contracts were read from official
// bba6a45f: install-store.ts, commands/onboard.ts, config/store.ts and service-manager.ts.
// This fixture does not establish integration with Paperclip or systemd.
const nativeIndex = `
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import net from 'node:net'; import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
async function main(){
// detectServiceManager: launchd on macOS, systemd on Linux. The fixture marks a simulated Mac with platform.json.
const mac=fs.existsSync(new URL('../platform.json',import.meta.url))?JSON.parse(fs.readFileSync(new URL('../platform.json',import.meta.url),'utf8')):null;
const Manager=mac?LaunchdServiceManager:SystemdServiceManager;
if(process.argv[2]==='__systemd'){
 // Stand-in for systemctl --user, sharing the unit loader of the fake service manager below.
 const manager=new SystemdServiceManager(process.env.PAPERCLIP_INSTANCE_ID,null,process.env.PAPERCLIP_HOME,null,process.env.HOME);
 if(process.argv.includes('daemon-reload'))manager.reload();
 else{const {commands,files}=manager.loaded();console.log((commands.length===1?'ExecStart={ path='+commands[0]+' ; argv[]='+commands[0]+' run --instance '+manager.instanceId+' ; ignore_errors=no }\\n':'')+'NeedDaemonReload='+(files===manager.files()?'no':'yes'));}
 return;
}
const root=path.dirname(process.env.PAPERCLIP_HOME);
fs.appendFileSync(path.join(root,'native-calls.jsonl'),JSON.stringify({args:process.argv.slice(2),env:process.env})+'\\n');
if(process.argv[2]==='install'){
  // commands/install.ts: with no --version the installer takes the npm latest tag, Paperclip's stable channel.
  if(JSON.stringify(process.argv.slice(2))!==JSON.stringify(['install','--yes'])) throw Error('wrong install contract');
  const cli=path.join(process.env.PAPERCLIP_HOME,'cli'), payload=path.join(cli,'installs/npm/2026.1012.0');
  fs.mkdirSync(path.join(payload,'node_modules'),{recursive:true});
  fs.cpSync(fileURLToPath(new URL('..',import.meta.url)),path.join(payload,'node_modules/paperclipai'),{recursive:true});
  fs.writeFileSync(path.join(cli,'.managed-install'),'paperclipai managed install store v1\\n');
  fs.symlinkSync('installs/npm/2026.1012.0',path.join(cli,'current'),'dir');
  fs.writeFileSync(path.join(cli,'install.json'),JSON.stringify({schemaVersion:1,source:'npm',version:'2026.1012.0',channel:'latest',payloadPath:payload,installedAt:'2026-10-14T00:00:00Z',previous:[]}));
  const shim=path.join(process.env.HOME,'.local/bin/paperclipai'); fs.mkdirSync(path.dirname(shim),{recursive:true});
  const quote=value=>String.fromCharCode(39)+value+String.fromCharCode(39);
  fs.writeFileSync(shim,'#!/bin/sh\\n# paperclipai managed install shim v1\\nset -eu\\nexport PATH='+quote(path.dirname(process.execPath))+':"$'+'{PATH:-/usr/local/bin:/usr/bin:/bin}"\\nexec '+quote(process.execPath)+' '+quote(path.join(cli,'current/node_modules/paperclipai/dist/index.js'))+' "$@"\\n',{mode:0o755});
}else if(process.argv[2]==='--version') console.log(JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version+' (managed npm latest)');
else if(process.argv[2]==='onboard'){
 const args=process.argv.slice(2);
 if(JSON.stringify(args)!==JSON.stringify(['onboard','--config',process.env.PAPERCLIP_CONFIG,'--data-dir',process.env.PAPERCLIP_HOME,'--no-install-service']))throw Error('unsafe public onboard contract');
 await onboard({config:process.env.PAPERCLIP_CONFIG});
}else if(process.argv[2]==='service'){
 const args=process.argv.slice(2), verb=args[1];
 if(args[2]!=='--instance'||args[3]!==process.env.PAPERCLIP_INSTANCE_ID)throw Error('wrong service identity');
 // service-manager.ts: without PAPERCLIP_SHIM_PATH the unit names the shim under HOME, and start and
 // restart write the unit again before they ask systemd.
 const manager=new Manager(process.env.PAPERCLIP_INSTANCE_ID,null,process.env.PAPERCLIP_HOME,process.env.PAPERCLIP_SHIM_PATH||path.join(process.env.HOME,'.local/bin/paperclipai'),process.env.HOME);
 if(verb==='install'){await manager.install({startNow:false,startOnLogin:true});console.log(JSON.stringify({installed:true,changed:true,platform:manager.platform,serviceName:manager.serviceName,definitionPath:manager.definitionPath,lingerEnabled:false}));}
 else if(verb==='start'){if(!mac)manager.ensureCurrent();await manager.start();const status=await manager.status();console.log(JSON.stringify(mac&&fs.existsSync(path.join(mac.userHome,'launchd-late-pid'))?{...status,active:false,pid:null}:status));}
 else if(verb==='restart'){manager.ensureCurrent();await manager.restart();console.log(JSON.stringify(await manager.status()));}
 else if(verb==='status')console.log(JSON.stringify(await manager.status()));
 else if(verb==='stop'){await manager.stop();console.log(JSON.stringify(await manager.status()));}
 else throw Error('unexpected service command');
}
else if(process.argv[2]==='update'||process.argv[2]==='upgrade'){
 // commands/update.ts and service-manager.ts: the updater, which also answers to upgrade, switches the
 // payload, reaches the user service manager through the runtime directory, renders the unit from this
 // command's own environment into HOME, and restarts whatever unit is registered. With no --version it
 // takes the newest release of its channel, 2026.1106.0 here.
 const args=process.argv.slice(2), version=args.length===1?'2026.1106.0':args[2];
 if(args.length!==1&&(args.length!==4||args[1]!=='--version'||args[3]!=='--yes'))throw Error('update refused');
 const cli=path.join(process.env.PAPERCLIP_HOME,'cli'), payload=path.join(cli,'installs/npm',version);
 const {previous,schemaVersion,...old}=JSON.parse(fs.readFileSync(path.join(cli,'install.json'),'utf8'));
 const record={source:'npm',version,channel:'pinned',payloadPath:payload,installedAt:'2026-11-16T00:00:00Z'};
 const activate=(active,retained)=>{fs.rmSync(path.join(cli,'current'));fs.symlinkSync('installs/npm/'+active.version,path.join(cli,'current'),'dir');fs.writeFileSync(path.join(cli,'install.json'),JSON.stringify({schemaVersion:1,...active,previous:[retained]}));};
 fs.mkdirSync(path.join(payload,'node_modules'),{recursive:true});
 fs.cpSync(fileURLToPath(new URL('..',import.meta.url)),path.join(payload,'node_modules/paperclipai'),{recursive:true});
 fs.writeFileSync(path.join(payload,'node_modules/paperclipai/package.json'),JSON.stringify({name:'paperclipai',version,type:'module',commit:'c'.repeat(40)}));
 activate(record,old);
 const userHome=mac?mac.userHome:(process.env.XDG_RUNTIME_DIR&&path.dirname(process.env.XDG_RUNTIME_DIR));
 const registered=userHome&&new Manager(process.env.PAPERCLIP_INSTANCE_ID,null,process.env.PAPERCLIP_HOME,null,userHome);
 const restart=async()=>{
  const status=registered&&await registered.status();
  if(!status?.active)return;
  const rendered=new Manager(process.env.PAPERCLIP_INSTANCE_ID,null,process.env.PAPERCLIP_HOME,process.env.PAPERCLIP_SHIM_PATH||path.join(process.env.HOME,'.local/bin/paperclipai'),process.env.HOME);
  fs.mkdirSync(path.dirname(rendered.definitionPath),{recursive:true});
  if(!fs.existsSync(rendered.definitionPath)||fs.readFileSync(rendered.definitionPath,'utf8')!==rendered.renderDefinition()){fs.writeFileSync(rendered.definitionPath,rendered.renderDefinition());registered.reload?.();}
  await registered.restart();
 };
 await restart();
}
else if(process.argv[2]==='run'){
  const config=JSON.parse(fs.readFileSync(process.env.PAPERCLIP_CONFIG,'utf8'));
  const self=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  const server=http.createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({status:'ok',serverVersion:self.version,deploymentMode:config.server.deploymentMode,deploymentExposure:'private',bootstrapStatus:'ready',commit:self.commit??'bba6a45f0d364cfd962ac59b3bdf2426a8222adb',secret:'must-not-return'}));});
  if(mac&&fs.existsSync(path.join(mac.userHome,'launchd-slow-exit'))){net.createServer().on('error',()=>{}).listen(config.database.embeddedPostgresPort,'127.0.0.1');process.on('SIGTERM',()=>{server.close();server.closeAllConnections();setTimeout(()=>process.exit(0),700);});}
  server.listen(config.server.port,config.server.host,()=>{fs.writeFileSync(path.join(path.dirname(process.env.PAPERCLIP_CONFIG),'runtime-info.json'),JSON.stringify({schemaVersion:1,instanceId:process.env.PAPERCLIP_INSTANCE_ID,pid:process.pid,host:'127.0.0.1',port:config.server.port,dashboardUrl:'http://127.0.0.1:'+config.server.port,startedAt:new Date().toISOString()}));if(process.env.NOTIFY_SOCKET)execFileSync('/usr/bin/python3',['-c',"import socket,os; s=socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM); s.sendto(b'READY=1',os.environ['NOTIFY_SOCKET'])"]);});
}else throw Error('unexpected native command');
}
`;

const nativeOnboard = `
import fs from 'node:fs'; import path from 'node:path';
export async function onboard(opts){
 const config=JSON.parse(fs.readFileSync(opts.config,'utf8'));
 if(config.server.port!==Number(process.env.PORT)||config.server.bind!=='loopback'||config.database.embeddedPostgresPort===54329)throw Error('config was not prepared safely');
 fs.writeFileSync(path.join(path.dirname(process.env.PAPERCLIP_HOME),'onboard-options.json'),JSON.stringify(opts));
}
`;

const nativeService = `
import fs from 'node:fs'; import path from 'node:path'; import {spawn} from 'node:child_process';
export class SystemdServiceManager{
 constructor(instanceId,runner,homeDir,shimPath,userHomeDir){Object.assign(this,{instanceId,homeDir,shimPath,userHomeDir});this.platform='systemd';this.serviceName='paperclipai-'+instanceId+'.service';this.definitionPath=path.join(userHomeDir,'.config/systemd/user',this.serviceName);}
 renderDefinition(){return '[Unit]\\nDescription=Paperclip AI ('+this.instanceId+')\\nAfter=network.target\\nStartLimitIntervalSec=60\\nStartLimitBurst=5\\n\\n[Service]\\nType=notify\\nNotifyAccess=all\\nExecStart="'+this.shimPath+'" run --instance "'+this.instanceId+'"\\nEnvironment="PAPERCLIP_SERVICE_MANAGED=1"\\nEnvironment="PAPERCLIP_INSTANCE_ID='+this.instanceId+'"\\nEnvironment="PAPERCLIP_HOME='+this.homeDir+'"\\nWorkingDirectory=%h\\nRestart=always\\nRestartSec=5\\nTimeoutStopSec=300\\n\\n[Install]\\nWantedBy=default.target\\n';}
 async install(opts){if(opts.startNow!==false||opts.startOnLogin!==true)throw Error('wrong native service install flags');fs.mkdirSync(path.dirname(this.definitionPath),{recursive:true});fs.writeFileSync(this.definitionPath,this.renderDefinition());this.reload();fs.writeFileSync(path.join(this.userHomeDir,'service-call.json'),JSON.stringify(opts));return {changed:true};}
 // systemd reads a unit on daemon-reload: the unit file, then its drop-ins by name. An empty ExecStart=
 // clears the commands so far, any other ExecStart= adds one, and a notify service needs exactly one.
 files(){const dropIns=this.definitionPath+'.d';return [this.definitionPath,...(fs.existsSync(dropIns)?fs.readdirSync(dropIns).filter(name=>name.endsWith('.conf')).sort().map(name=>path.join(dropIns,name)):[])].filter(file=>fs.existsSync(file)).map(file=>fs.readFileSync(file,'utf8')).join('\\n');}
 reload(){const commands=[];for(const line of this.files().split('\\n')){const match=line.match(/^ExecStart=(?:"([^"]+)")?/);if(match){if(match[1])commands.push(match[1]);else commands.length=0;}}fs.writeFileSync(path.join(this.userHomeDir,'systemd-loaded.json'),JSON.stringify({commands,files:this.files()}));}
 loaded(){try{return JSON.parse(fs.readFileSync(path.join(this.userHomeDir,'systemd-loaded.json'),'utf8'));}catch{return {commands:[],files:''};}}
 executable(){const {commands}=this.loaded();if(commands.length!==1)throw Error('unit has '+commands.length+' ExecStart commands');return commands[0];}
 ensureCurrent(){if(!fs.existsSync(this.definitionPath)||fs.readFileSync(this.definitionPath,'utf8')!==this.renderDefinition()){fs.writeFileSync(this.definitionPath,this.renderDefinition());this.reload();}}
 async restart(){const before=(await this.status()).pid;if(before){process.kill(before,'SIGTERM');for(;;){try{process.kill(before,0);await new Promise(resolve=>setTimeout(resolve,20));}catch{break;}}}await this.start();const pid=(await this.status()).pid,runtimeInfo=path.join(this.homeDir,'instances',this.instanceId,'runtime-info.json');for(let attempt=0;attempt<250;attempt+=1){try{if(JSON.parse(fs.readFileSync(runtimeInfo,'utf8')).pid===pid)break;}catch{}await new Promise(resolve=>setTimeout(resolve,20));}}
 async stop(){const pid=(await this.status()).pid;if(pid){process.kill(pid,'SIGTERM');for(;;){try{process.kill(pid,0);await new Promise(resolve=>setTimeout(resolve,20));}catch{break;}}}}
 async start(){const notifyPath=path.join(this.userHomeDir,'notify-path');const notify=fs.existsSync(notifyPath)?{NOTIFY_SOCKET:fs.readFileSync(notifyPath,'utf8')}:{};const child=spawn(this.executable(),['run','--instance',this.instanceId],{detached:true,stdio:'ignore',env:{...process.env,...notify,OPENAI_API_KEY:'injected-manager-key',CODEX_HOME:'/old/codex'}});child.unref();fs.writeFileSync(path.join(this.userHomeDir,'service-pid'),String(child.pid));}
 async status(){let pid=null;try{pid=Number(fs.readFileSync(path.join(this.userHomeDir,'service-pid'),'utf8'));process.kill(pid,0);}catch{pid=null;}return {platform:'systemd',serviceName:this.serviceName,installed:fs.existsSync(this.definitionPath),active:Boolean(pid),enabled:fs.existsSync(this.definitionPath),pid,linger:true};}
}
// service-manager.ts, LaunchdServiceManager. launchd keeps the definition it read at bootstrap: install
// and start boot the job out and in again when the file changed, restart only kickstarts the loaded job.
export class LaunchdServiceManager{
 constructor(instanceId,runner,homeDir,shimPath,userHomeDir){Object.assign(this,{instanceId,homeDir,shimPath,userHomeDir});this.platform='launchd';this.serviceName='ing.paperclip.paperclipai.'+instanceId;this.definitionPath=path.join(userHomeDir,'Library/LaunchAgents',this.serviceName+'.plist');this.loadedPath=path.join(userHomeDir,'launchd-loaded');}
 renderDefinition(){return '<?xml version="1.0" encoding="UTF-8"?>\\n<plist version="1.0"><dict><key>Label</key><string>'+this.serviceName+'</string><key>ProgramArguments</key><array><string>'+this.shimPath+'</string><string>run</string><string>--instance</string><string>'+this.instanceId+'</string></array><key>EnvironmentVariables</key><dict><key>PAPERCLIP_HOME</key><string>'+this.homeDir+'</string></dict><key>KeepAlive</key><true/></dict></plist>\\n';}
 ensureCurrent(){const changed=!fs.existsSync(this.definitionPath)||fs.readFileSync(this.definitionPath,'utf8')!==this.renderDefinition();if(changed){fs.mkdirSync(path.dirname(this.definitionPath),{recursive:true});fs.writeFileSync(this.definitionPath,this.renderDefinition());}return changed;}
 async end(pid){if(pid){process.kill(pid,'SIGTERM');if(fs.existsSync(path.join(this.userHomeDir,'launchd-slow-exit')))return;for(;;){try{process.kill(pid,0);await new Promise(resolve=>setTimeout(resolve,20));}catch{break;}}}}
 launch(){const child=spawn(fs.readFileSync(this.loadedPath,'utf8'),['run','--instance',this.instanceId],{detached:true,stdio:'ignore',env:{...process.env,OPENAI_API_KEY:'injected-manager-key',CODEX_HOME:'/old/codex'}});child.unref();fs.writeFileSync(path.join(this.userHomeDir,'service-pid'),String(child.pid));}
 async stop(){await this.end((await this.status()).pid);fs.rmSync(this.loadedPath,{force:true});}
 async install(opts){if(opts.startOnLogin!==true)throw Error('wrong native service install flags');if(this.ensureCurrent())await this.stop();fs.writeFileSync(path.join(this.userHomeDir,'service-call.json'),JSON.stringify(opts));if(!fs.existsSync(this.loadedPath)){fs.writeFileSync(this.loadedPath,fs.readFileSync(this.definitionPath,'utf8').match(/<key>ProgramArguments<.key><array><string>([^<]+)</)[1]);this.launch();}if(!opts.startNow)await this.stop();return {changed:true};}
 async start(){await this.install({startNow:true,startOnLogin:true});}
 async restart(){await this.end((await this.status()).pid);this.launch();const pid=(await this.status()).pid,runtimeInfo=path.join(this.homeDir,'instances',this.instanceId,'runtime-info.json');for(let attempt=0;attempt<250;attempt+=1){try{if(JSON.parse(fs.readFileSync(runtimeInfo,'utf8')).pid===pid)break;}catch{}await new Promise(resolve=>setTimeout(resolve,20));}}
 async status(){let pid=null;try{pid=Number(fs.readFileSync(path.join(this.userHomeDir,'service-pid'),'utf8'));process.kill(pid,0);}catch{pid=null;}return {platform:'launchd',serviceName:this.serviceName,installed:fs.existsSync(this.definitionPath),active:Boolean(pid),enabled:fs.existsSync(this.definitionPath),pid};}
}
`;

async function officialFixture(config, platform) {
  const packageRoot = path.dirname(path.dirname(config.bootstrapCli));
  const files = {
    ...(platform === 'darwin' ? { 'platform.json': JSON.stringify({ userHome: config.userHomeDir }) } : {}),
    'package.json': JSON.stringify({ name: 'paperclipai', version: '2026.1012.0', type: 'module' }),
    'dist/index.js': [nativeIndex,
      ...[nativeOnboard, nativeService].map((code) => code.replace(/^import .*$/m, '').replaceAll('export ', '')),
      'void main();\n//# sourceMappingURL=index.js.map\n',
    ].join('\n'),
  };
  for (const [name, contents] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(packageRoot, name)), { recursive: true });
    await fs.writeFile(path.join(packageRoot, name), contents);
  }
}

// The sandboxes' instanceId.
const ID = 'paper-kit-test';

async function sandbox(t, rootName = 'new-instance') {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-host-'));
  t.after(async () => {
    try { process.kill(Number(await fs.readFile(path.join(base, 'actual-user/service-pid'), 'utf8')), 'SIGTERM'); } catch {}
    await fs.rm(base, { recursive: true, force: true });
  });
  return {
    base,
    config: {
      root: path.join(base, rootName), instanceId: ID,
      host: '127.0.0.1', port: 39101, databasePort: 39102,
      nodePath: process.execPath,
      bootstrapCli: path.join(base, 'official', 'dist', 'index.js'),
      persistentService: false,
    },
  };
}

test('rejects a Paperclip version or commit, default identity, and nonliteral loopback before creating a root', async (t) => {
  const { config } = await sandbox(t);
  const { prepareHost } = await loadHost();
  // The host config has no field for the Paperclip version: the installer takes the latest stable one.
  for (const patch of [{ version: '2026.1012.0' }, { commit: 'b'.repeat(40) }]) {
    await assert.rejects(prepareHost({ ...config, ...patch }), /Unsupported host configuration field: (version|commit)\./);
  }
  for (const patch of [
    { instanceId: 'default' }, { instanceId: '../old' }, { host: 'localhost' },
    { host: '0.0.0.0' }, { port: '3104' }, { port: 0 }, { databasePort: 39101 },
    { root: '/' }, { root: 'relative' }, { env: { OPENAI_API_KEY: 'must-not-inherit' } },
  ]) await assert.rejects(prepareHost({ ...config, ...patch }));
  await assert.rejects(fs.access(config.root), { code: 'ENOENT' });
});

test('refuses an occupied destination without adopting or rewriting its files', async (t) => {
  const { config } = await sandbox(t);
  await fs.mkdir(config.root);
  await fs.writeFile(path.join(config.root, 'existing-data'), 'keep');
  const { prepareHost } = await loadHost();
  await assert.rejects(prepareHost(config), /occupied|unowned/i);
  assert.equal(await fs.readFile(path.join(config.root, 'existing-data'), 'utf8'), 'keep');
  assert.deepEqual(await fs.readdir(config.root), ['existing-data']);
});

test('refuses a symlinked root without writing to the linked destination', async (t) => {
  const { base, config } = await sandbox(t);
  const other = path.join(base, 'other');
  await fs.mkdir(other);
  await fs.symlink(other, config.root, 'dir');
  const { prepareHost } = await loadHost();
  await assert.rejects(prepareHost(config), /symlink|unsafe/i);
  assert.deepEqual(await fs.readdir(other), []);
});

test('refuses an occupied HTTP or database port before creating the target', async (t) => {
  const { config } = await sandbox(t);
  const listener = net.createServer();
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  const port = listener.address().port;
  const { prepareHost } = await loadHost();
  await assert.rejects(prepareHost({ ...config, port }), /occupied|in use/i);
  await assert.rejects(prepareHost({ ...config, databasePort: port }), /occupied|in use/i);
  await assert.rejects(fs.access(config.root), { code: 'ENOENT' });
});

test('prepares the native managed store and config in a clean environment and repeats without reinstalling', async (t) => {
  const { config } = await sandbox(t);
  await officialFixture(config);
  const { prepareHost, inspectHost } = await loadHost();
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'ambient-key-must-not-reach-child';
  t.after(() => before === undefined ? delete process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY = before);
  const receipt = await prepareHost(config);
  assert.equal(receipt.state, 'prepared');
  assert.equal(receipt.installed, true);
  assert.equal(receipt.configured, true);
  assert.equal(receipt.apiOrigin, 'http://127.0.0.1:39101');
  assert.equal(receipt.paths.instanceRoot, path.join(config.root, `data/instances/${ID}`));
  assert.equal(receipt.paths.runtimeInfoPath, path.join(receipt.paths.instanceRoot, 'runtime-info.json'));
  assert.equal(receipt.health.ok, false);
  const callFile = path.join(config.root, 'native-calls.jsonl');
  const calls = (await fs.readFile(callFile, 'utf8')).trim().split('\n').map(JSON.parse);
  // Paperclip's installer is asked for no version, so it takes the latest stable release.
  assert.deepEqual(calls[0].args, ['install', '--yes']);
  assert.equal(calls[0].env.HOME, path.join(config.root, 'home'));
  assert.equal(calls[0].env.CODEX_HOME, undefined);
  assert.equal(calls[0].env.PAPERCLIP_HOME, path.join(config.root, 'data'));
  assert.equal(calls[0].env.PAPERCLIP_INSTANCE_ID, ID);
  assert.equal(calls[0].env.PAPERCLIP_CODEX_AUTH_CACHE, '0');
  assert.equal(calls[0].env.OPENAI_API_KEY, undefined);
  assert.equal(calls[0].env.ANTHROPIC_API_KEY, undefined);
  assert.equal(calls[0].env.NODE_OPTIONS, undefined);
  assert.deepEqual((await fs.readdir(config.root)).sort(), ['data', 'home', 'native-calls.jsonl', 'onboard-options.json', 'paper-kit-host.json']);
  // Neither Paper Kit's record of the host nor its status holds the Paperclip version.
  const recorded = JSON.parse(await fs.readFile(path.join(config.root, 'paper-kit-host.json'), 'utf8')).target;
  for (const held of [recorded, receipt, receipt.health]) for (const name of ['version', 'commit']) assert.equal(name in held, false);
  const nativeConfig = JSON.parse(await fs.readFile(receipt.paths.configPath, 'utf8'));
  assert.equal(nativeConfig.database.embeddedPostgresPort, 39102);
  assert.equal(nativeConfig.server.port, 39101);
  assert.equal(nativeConfig.server.deploymentMode, 'local_trusted');
  // The daily upkeep backs the database up, so Paperclip's own timer is off.
  assert.deepEqual(nativeConfig.database.backup, { enabled: false, dir: path.join(receipt.paths.instanceRoot, 'data/backups') });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(config.root, 'onboard-options.json'), 'utf8')), { config: receipt.paths.configPath });
  assert.deepEqual(calls.find((call) => call.args[0] === 'onboard').args, [
    'onboard', '--config', receipt.paths.configPath, '--data-dir', path.join(config.root, 'data'), '--no-install-service',
  ]);
  const configBytes = await fs.readFile(receipt.paths.configPath);
  const repeated = await prepareHost(config);
  assert.equal(repeated.state, 'prepared');
  assert.deepEqual(await fs.readFile(receipt.paths.configPath), configBytes);
  assert.equal((await fs.readFile(callFile, 'utf8')).match(/"install"/g).length, 1);
  assert.equal((await inspectHost(config)).configured, true);
  assert.equal(JSON.stringify(receipt).includes('ambient-key'), false);
});

test('inside WSL the instance starts with a sign-in, because a browser on Windows is not this computer to it', async (t) => {
  const { base, config } = await sandbox(t);
  [config.port, config.databasePort] = await unusedPorts(2);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user'); config.runtimeDir = '/run/user/1000';
  await fs.mkdir(config.userHomeDir);
  await officialFixture(config);
  const { prepareHost, inspectHost } = await loadHost(undefined, undefined, '6.6.87.2-microsoft-standard-WSL2');
  const receipt = await prepareHost(config);
  assert.equal(receipt.health.deploymentMode, 'authenticated');
  assert.equal(JSON.parse(await fs.readFile(receipt.paths.configPath, 'utf8')).server.deploymentMode, 'authenticated');
  assert.equal((await inspectHost(config)).state, 'running');
});

test('refuses a changed target and modified native configuration on replay', async (t) => {
  const { config } = await sandbox(t);
  await officialFixture(config);
  const { prepareHost } = await loadHost();
  const receipt = await prepareHost(config);
  await assert.rejects(prepareHost({ ...config, instanceId: 'other' }), /paper-kit-host\.json was written for a different config: instanceId differs\./);
  await assert.rejects(prepareHost({ ...config, port: 39103 }), /paper-kit-host\.json was written for a different config: port differs\./);
  const nativeConfig = JSON.parse(await fs.readFile(receipt.paths.configPath, 'utf8'));
  nativeConfig.database.embeddedPostgresDataDir = '/old/company/db';
  await fs.writeFile(receipt.paths.configPath, JSON.stringify(nativeConfig));
  await assert.rejects(prepareHost(config), /config.*mismatch|unsafe.*config/i);
  assert.equal(JSON.parse(await fs.readFile(receipt.paths.configPath, 'utf8')).database.embeddedPostgresDataDir, '/old/company/db');
});

test('refuses an unrelated persistent unit before installation and preserves the default unit', async (t) => {
  const { base, config } = await sandbox(t);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user');
  config.runtimeDir = '/run/user/1000';
  const units = path.join(config.userHomeDir, '.config/systemd/user');
  await fs.mkdir(units, { recursive: true });
  await fs.writeFile(path.join(units, 'paperclipai.service'), 'default-must-remain');
  await fs.writeFile(path.join(units, `paperclipai-${ID}.service`), 'unrelated');
  await officialFixture(config);
  const { prepareHost, inspectHost } = await loadHost();
  await assert.rejects(prepareHost(config), /existing.*service|unrelated.*unit/i);
  await assert.rejects(inspectHost(config), /A service unit for this instance exists, but Paper Kit did not write it\. Remove it or choose another instanceId, then run host-prepare again\./);
  assert.equal(await fs.readFile(path.join(units, 'paperclipai.service'), 'utf8'), 'default-must-remain');
  assert.equal(await fs.readFile(path.join(units, `paperclipai-${ID}.service`), 'utf8'), 'unrelated');
  await assert.rejects(fs.access(config.root), { code: 'ENOENT' });
});

test('uses the native unique service with a clean launcher and inspects the exact live instance on repeat', async (t) => {
  const { base, config } = await sandbox(t);
  [config.port, config.databasePort] = await unusedPorts(2);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user'); config.runtimeDir = '/run/user/1000';
  await fs.mkdir(config.userHomeDir);
  await officialFixture(config);
  let pid;
  t.after(() => { if (pid) { try { process.kill(pid, 'SIGTERM'); } catch {} } });
  const { prepareHost, inspectHost } = await loadHost();
  const receipt = await prepareHost(config);
  pid = receipt.service?.pid;
  assert.equal(receipt.state, 'running');
  assert.equal(receipt.health.ok, true);
  assert.equal(receipt.health.secret, undefined);
  assert.equal(receipt.service.serviceName, `paperclipai-${ID}.service`);
  assert.equal(receipt.service.active, true);
  const unit = await fs.readFile(receipt.paths.serviceDefinitionPath, 'utf8');
  assert.ok(unit.includes('ExecStart="' + path.join(config.root, 'launch-paperclip') + `" run --instance "${ID}"`));
  assert.ok(unit.includes('Restart=always'));
  const calls = (await fs.readFile(path.join(config.root, 'native-calls.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(calls.find((call) => call.args[0] === 'service' && call.args[1] === 'install').args,
    ['service', 'install', '--instance', ID, '--no-start-now', '--json']);
  const runCall = calls.find((call) => call.args[0] === 'run');
  assert.equal(runCall.env.HOME, path.join(config.root, 'home'));
  assert.equal(runCall.env.CODEX_HOME, undefined);
  assert.equal(runCall.env.OPENAI_API_KEY, undefined);
  assert.equal(runCall.env.XDG_RUNTIME_DIR, undefined);
  assert.equal(runCall.env.PAPERCLIP_CONFIG, receipt.paths.configPath);
  assert.equal((await prepareHost(config)).service.pid, pid);
  assert.equal((await inspectHost(config)).state, 'running');
  const afterCalls = await fs.readFile(path.join(config.root, 'native-calls.jsonl'), 'utf8');
  assert.equal(afterCalls.match(/"install"/g).length, 2); // One payload install, one native service install.
  assert.equal(afterCalls.match(/"start"/g).length, 1);
  // A hand edit that systemd has not loaded: host-status stops, host-prepare reloads and restores the unit.
  await fs.appendFile(receipt.paths.serviceDefinitionPath, '\nExecStartPost=/unrelated\n');
  await assert.rejects(inspectHost(config), /reload pending/i);
  assert.equal((await prepareHost(config)).service.pid, pid);
  assert.equal(await fs.readFile(receipt.paths.serviceDefinitionPath, 'utf8'), unit);
});

const execFileAsync = promisify(execFile);
const nativeCalls = async (config) => (await fs.readFile(path.join(config.root, 'native-calls.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);

test('writes one management command that runs the native CLI in the instance environment', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const command = path.join(config.root, 'paperclip');
  assert.equal(first.paths.managerPath, command);
  assert.equal((await fs.stat(command)).mode & 0o777, 0o700);
  const ambient = { env: { ...process.env, OPENAI_API_KEY: 'ambient-key-must-not-reach-child' } };
  const status = JSON.parse((await execFileAsync(command, ['service', 'status', '--instance', ID, '--json'], ambient)).stdout);
  assert.equal(status.pid, first.service.pid);
  assert.match((await execFileAsync(command, ['--version'], ambient)).stdout, /^2026\.1012\.0 /);
  const calls = await nativeCalls(config);
  const service = calls.at(-2), version = calls.at(-1);
  assert.deepEqual(service.args, ['service', 'status', '--instance', ID, '--json']);
  assert.equal(service.env.HOME, config.userHomeDir);
  assert.equal(service.env.PAPERCLIP_SHIM_PATH, first.paths.launcherPath);
  assert.equal(service.env.XDG_RUNTIME_DIR, config.runtimeDir);
  assert.equal(version.env.HOME, first.paths.home);
  assert.equal(version.env.PAPERCLIP_HOME, path.join(config.root, 'data'));
  assert.equal(version.env.XDG_RUNTIME_DIR, undefined);
  // A browser keeps the sign-ins of localhost and 127.0.0.1 apart, so the links name the address the Board is used at.
  assert.equal(version.env.PAPERCLIP_API_URL, `http://127.0.0.1:${config.port}`);
  for (const call of [service, version]) assert.equal(call.env.OPENAI_API_KEY, undefined);
  // The service runs the instance: starting it another way, or removing the install it runs, never reaches the native CLI.
  for (const [verb, hint] of [['run', /service start/], ['onboard', /service start/], ['uninstall', /service stop/]]) {
    await assert.rejects(execFileAsync(command, [verb, '--instance', ID], ambient),
      (error) => error.code === 64 && hint.test(error.stderr));
  }
  // Removing the registered service is not a state host-prepare can restore.
  await assert.rejects(execFileAsync(command, ['service', 'uninstall', '--instance', ID], ambient),
    (error) => error.code === 64 && /host-prepare/.test(error.stderr));
  assert.equal((await nativeCalls(config)).length, calls.length);
});

test('a drop-in keeps the service on the launcher when a native call rewrites the unit, and host-prepare restores the unit', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const unit = await fs.readFile(first.paths.serviceDefinitionPath, 'utf8');
  const dropIn = await fs.readFile(first.paths.serviceDropInPath, 'utf8');
  assert.equal(first.paths.serviceDropInPath, first.paths.serviceDefinitionPath + '.d/paper-kit.conf');
  assert.ok(dropIn.includes('[Service]\nExecStart=\nExecStart="' + first.paths.launcherPath + `" run --instance "${ID}"\n`));
  const receipt = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
  assert.equal(receipt.service.dropInSha256, createHash('sha256').update(dropIn).digest('hex'));
  assert.ok(reloads.includes('--user daemon-reload'));
  // An operator's own shell: the real home, the instance's data directory, no launcher setting.
  await execFileAsync(first.paths.shimPath, ['service', 'restart', '--instance', ID], { env: {
    HOME: config.userHomeDir, PATH: process.env.PATH, PAPERCLIP_HOME: path.join(config.root, 'data'),
    PAPERCLIP_INSTANCE_ID: ID, PAPERCLIP_CONFIG: first.paths.configPath } });
  const rewritten = await fs.readFile(first.paths.serviceDefinitionPath, 'utf8');
  assert.ok(rewritten.includes('ExecStart="' + path.join(config.userHomeDir, '.local/bin/paperclipai') + '"'));
  const run = (await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1);
  assert.equal(run.env.HOME, first.paths.home);
  assert.equal(run.env.OPENAI_API_KEY, undefined);
  await assert.rejects(inspectHost(config), (error) => /unit was rewritten/i.test(error.message)
    && error.message.includes(path.join(config.userHomeDir, '.local/bin/paperclipai')) && /host-prepare/.test(error.message));
  const restored = await prepareHost(config);
  assert.equal(restored.state, 'running');
  assert.equal(await fs.readFile(first.paths.serviceDefinitionPath, 'utf8'), unit);
  assert.equal((await inspectHost(config)).service.pid, restored.service.pid);
});

test('a host whose service launcher is out of date and has no management command is told how to stop with a command it has, then host-prepare moves it to the current launcher, command and drop-in, and restores a changed drop-in', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const launcher = await fs.readFile(first.paths.launcherPath, 'utf8'), command = await fs.readFile(first.paths.managerPath, 'utf8');
  const dropIn = await fs.readFile(first.paths.serviceDropInPath, 'utf8');
  // Such a host has a launcher that sets CODEX_HOME, no <root>/paperclip, no drop-in, and no drop-in in its receipt.
  const codexSource = path.join(config.root, 'codex-source');
  const earlier = launcher.replaceAll(`'PAPERCLIP_HOME=`, `'CODEX_HOME=${codexSource}' 'PAPERCLIP_HOME=`);
  assert.notEqual(earlier, launcher);
  await fs.writeFile(first.paths.launcherPath, earlier);
  await fs.rm(first.paths.managerPath); await fs.rm(first.paths.serviceDropInPath);
  await fs.mkdir(codexSource);
  const receipt = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
  delete receipt.service.dropInSha256;
  receipt.service.launcherSha256 = createHash('sha256').update(earlier).digest('hex');
  await fs.writeFile(first.paths.receiptPath, JSON.stringify(receipt));
  // Its service manager has loaded the unit alone, and the service runs on the earlier launcher.
  const env = { HOME: config.userHomeDir, PAPERCLIP_HOME: path.join(config.root, 'data'), PAPERCLIP_INSTANCE_ID: ID };
  await execFileAsync(process.execPath, [fakeCli(env), '__systemd', '--user', 'daemon-reload'], { env });
  await execFileAsync(process.execPath, [fakeCli(env), 'service', 'restart', '--instance', ID, '--json'],
    { env: { ...env, PAPERCLIP_SHIM_PATH: first.paths.launcherPath } });
  assert.equal((await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1).env.CODEX_HOME, codexSource);
  const stop = `${first.paths.managerPath} service stop --instance ${ID}`;
  // host-status writes nothing and says that host-prepare writes the command.
  await assert.rejects(inspectHost(config), (error) => /service launcher is out of date/.test(error.message)
    && error.message.includes(`has no ${first.paths.managerPath} yet`) && /host-prepare/.test(error.message) && error.message.includes(stop));
  await assert.rejects(fs.access(first.paths.managerPath), { code: 'ENOENT' });
  // host-prepare writes it before it asks for the stop, so the command it names is there to run.
  await assert.rejects(prepareHost(config), (error) => /service launcher is out of date/.test(error.message) && error.message.includes(stop));
  assert.equal(await fs.readFile(first.paths.managerPath, 'utf8'), command);
  assert.equal((await fs.stat(first.paths.managerPath)).mode & 0o777, 0o700);
  await assert.rejects(inspectHost(config), (error) => /service launcher is out of date/.test(error.message) && error.message.includes(stop));
  const running = Number(await fs.readFile(path.join(config.userHomeDir, 'service-pid'), 'utf8'));
  await execFileAsync(first.paths.managerPath, ['service', 'stop', '--instance', ID, '--json']);
  assert.throws(() => process.kill(running, 0), { code: 'ESRCH' });
  reloads.length = 0;
  const restored = await prepareHost(config);
  assert.equal(restored.state, 'running');
  assert.equal(await fs.readFile(first.paths.launcherPath, 'utf8'), launcher);
  assert.equal(await fs.readFile(first.paths.serviceDropInPath, 'utf8'), dropIn);
  assert.deepEqual(reloads, ['--user daemon-reload']);
  assert.equal(JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8')).service.dropInSha256, createHash('sha256').update(dropIn).digest('hex'));
  assert.equal((await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1).env.CODEX_HOME, undefined);
  assert.equal((await inspectHost(config)).service.pid, restored.service.pid);
  // The earlier folder is left as it is: a login made there is the user's to move or remove.
  assert.deepEqual(await fs.readdir(codexSource), []);
  await fs.appendFile(first.paths.serviceDropInPath, 'ExecStartPost=/unrelated\n');
  await assert.rejects(inspectHost(config), /drop-in.*host-prepare/i);
  await prepareHost(config);
  assert.equal(await fs.readFile(first.paths.serviceDropInPath, 'utf8'), dropIn);
  assert.equal((await inspectHost(config)).service.pid, restored.service.pid);
  await fs.rm(first.paths.managerPath);
  await assert.rejects(inspectHost(config), /management command.*host-prepare/i);
  await prepareHost(config);
  // With the drop-in gone a rewritten unit is no longer covered, so the drop-in is reported first.
  await fs.rm(first.paths.serviceDropInPath);
  await fs.appendFile(first.paths.serviceDefinitionPath, '\nExecStartPost=/unrelated\n');
  await assert.rejects(inspectHost(config), /drop-in missing or changed/i);
});

test('host-status refuses a changed management command, and host-prepare rewrites it', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const current = await fs.readFile(first.paths.managerPath, 'utf8');
  await fs.writeFile(first.paths.managerPath, current.replace('service stop', 'service halt'));
  assert.notEqual(await fs.readFile(first.paths.managerPath, 'utf8'), current);
  await assert.rejects(inspectHost(config), /management command missing or changed/i);
  await prepareHost(config);
  assert.equal(await fs.readFile(first.paths.managerPath, 'utf8'), current);
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
});

test('host-status checks what systemd would start, beyond the files Paper Kit wrote', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const other = path.join(path.dirname(first.paths.serviceDropInPath), 'zz-other.conf');
  const env = { HOME: config.userHomeDir, PAPERCLIP_HOME: path.join(config.root, 'data'), PAPERCLIP_INSTANCE_ID: ID };
  const reload = () => execFileAsync(process.execPath, [fakeCli(env), '__systemd', '--user', 'daemon-reload'], { env });
  // A change systemd has not loaded yet: host-status says so and host-prepare reloads.
  await fs.writeFile(other, '# nothing yet\n');
  await assert.rejects(inspectHost(config), /reload/i);
  assert.equal((await prepareHost(config)).service.pid, first.service.pid);
  // A later drop-in that takes ExecStart away from the launcher is not Paper Kit's to remove.
  await fs.writeFile(other, '[Service]\nExecStart=\nExecStart="/bin/false"\n');
  await reload();
  await assert.rejects(inspectHost(config), /would start .bin.false/);
  await assert.rejects(prepareHost(config), /would start .bin.false/);
  await fs.rm(other);
  await reload();
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
});

async function runningServiceHost(t, platform, { untyped = [], rootName } = {}) {
  const { base, config } = await sandbox(t, rootName);
  [config.port, config.databasePort] = await unusedPorts(2);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user');
  if (platform !== 'darwin') config.runtimeDir = path.join(config.userHomeDir, 'run');
  await fs.mkdir(config.userHomeDir);
  await officialFixture(config, platform);
  // A config may leave out the fields that have one value for setup.
  for (const name of untyped) delete config[name];
  const { prepareHost } = await loadHost(platform);
  return { config, first: await prepareHost(config) };
}

test('host and persistentService may be left out: they default to 127.0.0.1 and true, the same host as a config that gives them', async (t) => {
  // A host prepared from a config without them is a persistent service on the loopback address.
  const { config, first } = await runningServiceHost(t, undefined, { untyped: ['host', 'persistentService'] });
  assert.equal(config.host, undefined);
  assert.equal(config.persistentService, undefined);
  assert.equal(first.state, 'running');
  assert.equal(first.apiOrigin, `http://127.0.0.1:${config.port}`);
  const recorded = await receiptTarget(first);
  assert.deepEqual([recorded.host, recorded.persistentService], ['127.0.0.1', true]);
  // A config that still names them is the same host, so hosts prepared with them keep working.
  const { prepareHost, inspectHost } = await loadHost();
  const named = { ...config, host: '127.0.0.1', persistentService: true };
  assert.equal((await inspectHost(named)).service.pid, first.service.pid);
  assert.equal((await prepareHost(named)).service.pid, first.service.pid);
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
  // Any other host is still refused.
  await assert.rejects(inspectHost({ ...config, host: 'localhost' }), /127\.0\.0\.1/);
});

test('macOS (simulated): prepares a host under launchd with its own home, launcher and management command', async (t) => {
  const { config, first } = await runningServiceHost(t, 'darwin');
  const { inspectHost } = await loadHost('darwin');
  assert.equal(first.state, 'running');
  assert.equal(first.service.platform, 'launchd');
  assert.equal(first.service.serviceName, `ing.paperclip.paperclipai.${ID}`);
  assert.equal(first.paths.serviceDefinitionPath, path.join(config.userHomeDir, `Library/LaunchAgents/ing.paperclip.paperclipai.${ID}.plist`));
  assert.equal(first.paths.serviceDropInPath, undefined);
  assert.ok((await fs.readFile(first.paths.serviceDefinitionPath, 'utf8')).includes('<string>' + first.paths.launcherPath + '</string>'));
  assert.equal((await fs.stat(first.paths.managerPath)).mode & 0o777, 0o700);
  const calls = await nativeCalls(config);
  const install = calls.find((call) => call.args[0] === 'service' && call.args[1] === 'install');
  assert.equal(install.env.HOME, config.userHomeDir);
  assert.equal(install.env.PAPERCLIP_SHIM_PATH, first.paths.launcherPath);
  assert.equal(install.env.XDG_RUNTIME_DIR, undefined);
  const run = calls.filter((call) => call.args[0] === 'run').at(-1);
  assert.equal(run.env.HOME, first.paths.home);
  assert.equal(run.env.OPENAI_API_KEY, undefined);
  assert.ok(run.env.PATH.split(':').includes('/opt/homebrew/bin'));
  assert.equal(run.env.LANG, 'en_US.UTF-8');
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
  const status = JSON.parse((await execFileAsync(first.paths.managerPath, ['service', 'status', '--instance', ID, '--json'])).stdout);
  assert.equal(status.pid, first.service.pid);
  // Without a drop-in the management command is what keeps service calls on the launcher: it must be there.
  const command = await fs.readFile(first.paths.managerPath, 'utf8');
  await fs.rm(first.paths.managerPath);
  await assert.rejects(inspectHost(config), /Management command missing or changed/);
  assert.equal((await (await loadHost('darwin')).prepareHost(config)).service.pid, first.service.pid);
  assert.equal(await fs.readFile(first.paths.managerPath, 'utf8'), command);
  await assert.rejects(inspectHost({ ...config, runtimeDir: 'run' }), /runtimeDir/);
  // Any other platform is refused before anything is created.
  const fresh = await sandbox(t);
  await assert.rejects((await loadHost('win32')).prepareHost(fresh.config), /Linux.*macOS/);
  await assert.rejects(fs.access(fresh.config.root), { code: 'ENOENT' });
});

test('macOS (simulated): a rewritten definition is reported and host-prepare restores it by restarting the service', async (t) => {
  const { config, first } = await runningServiceHost(t, 'darwin');
  const { prepareHost, inspectHost } = await loadHost('darwin');
  const definition = await fs.readFile(first.paths.serviceDefinitionPath, 'utf8');
  // From here on launchd answers before an unloaded job's process has gone, and that process gives up
  // its HTTP port before its database port. The restart below starts such a process.
  await fs.writeFile(path.join(config.userHomeDir, 'launchd-slow-exit'), '');
  // An operator's own shell again: the real home, no launcher setting. launchd has no drop-in, so the
  // rewritten file is what the job loads next time; the running job keeps what it loaded.
  await execFileAsync(first.paths.shimPath, ['service', 'restart', '--instance', ID], { env: {
    HOME: config.userHomeDir, PATH: process.env.PATH, PAPERCLIP_HOME: path.join(config.root, 'data'),
    PAPERCLIP_INSTANCE_ID: ID, PAPERCLIP_CONFIG: first.paths.configPath } });
  assert.ok((await fs.readFile(first.paths.serviceDefinitionPath, 'utf8')).includes('<string>' + path.join(config.userHomeDir, '.local/bin/paperclipai') + '</string>'));
  await assert.rejects(inspectHost(config), (error) => /definition was rewritten/i.test(error.message)
    && error.message.includes(path.join(config.userHomeDir, '.local/bin/paperclipai')) && /once launchd loads/.test(error.message) && /host-prepare/.test(error.message));
  // launchd also reports the pid of a job it starts only once that job has spawned.
  await fs.writeFile(path.join(config.userHomeDir, 'launchd-late-pid'), '');
  const restored = await prepareHost(config);
  for (const marker of ['launchd-slow-exit', 'launchd-late-pid']) await fs.rm(path.join(config.userHomeDir, marker));
  assert.equal(restored.state, 'running');
  assert.equal(await fs.readFile(first.paths.serviceDefinitionPath, 'utf8'), definition);
  const run = (await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1);
  assert.equal(run.env.HOME, first.paths.home);
});

test('macOS (simulated): identifies the service when the instance path contains spaces', async (t) => {
  const { config, first } = await runningServiceHost(t, 'darwin', { rootName: 'Paper Kit instance' });
  assert.equal(first.state, 'running');
  assert.equal((await (await loadHost('darwin')).inspectHost(config)).health.pid, first.service.pid);
});

test('macOS (simulated): a missing graphical login leaves the installation untouched', async (t) => {
  const { base, config } = await sandbox(t);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user');
  await fs.mkdir(config.userHomeDir);
  await officialFixture(config, 'darwin');
  const noGui = async (file, args) => {
    if (file === '/bin/launchctl') throw new Error('Could not find domain');
    return systemTools(file, args);
  };
  const { prepareHost } = await loadHost('darwin', noGui);
  await assert.rejects(prepareHost(config), /graphical login/);
  await assert.rejects(fs.access(config.root), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(config.userHomeDir), []);
});

test('macOS (simulated): host-status refuses a process that ps or lsof does not show as this server', async (t) => {
  const { config, first } = await runningServiceHost(t, 'darwin');
  // Another program at the recorded pid.
  const otherProgram = async (file, args) => file.endsWith('/ps') ? '/usr/bin/python3 server.py run' : systemTools(file, args);
  await assert.rejects((await loadHost('darwin', otherProgram)).inspectHost(config), /Runtime process identity mismatch/);
  // The recorded pid does not hold the listener on the instance port.
  const noListener = async (file, args) => file.endsWith('/lsof') ? `p${first.service.pid}` : systemTools(file, args);
  await assert.rejects((await loadHost('darwin', noListener)).inspectHost(config), /Runtime process identity mismatch/);
  assert.equal((await (await loadHost('darwin')).inspectHost(config)).service.pid, first.service.pid);
});

test('Paperclip\'s own updater, run through the management command, moves the host to another version, and the host commands accept it', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const unit = await fs.readFile(first.paths.serviceDefinitionPath, 'utf8');
  const ambient = { env: { ...process.env, OPENAI_API_KEY: 'ambient-key-must-not-reach-child' } };
  const served = async () => (await (await fetch(`${first.apiOrigin}/api/health`)).json()).serverVersion;
  let pid = first.service.pid;
  // The updater as Paperclip's guide runs it, with no version, and then with one named.
  for (const [verb, options, version] of [['update', [], '2026.1106.0'], ['upgrade', ['--version', '2026.1107.0', '--yes'], '2026.1107.0']]) {
    await execFileAsync(first.paths.managerPath, [verb, ...options], ambient);
    // The updater restarts the service, so it reaches the user's service manager, from the instance home and with the launcher.
    const call = (await nativeCalls(config)).filter((entry) => entry.args[0] === verb).at(-1);
    assert.deepEqual(call.args, [verb, ...options]);
    assert.equal(call.env.HOME, first.paths.home);
    assert.equal(call.env.PAPERCLIP_SHIM_PATH, first.paths.launcherPath);
    assert.equal(call.env.XDG_RUNTIME_DIR, config.runtimeDir);
    assert.equal(call.env.DBUS_SESSION_BUS_ADDRESS, `unix:path=${config.runtimeDir}/bus`);
    assert.equal(call.env.OPENAI_API_KEY, undefined);
    assert.equal(await served(), version);
    const status = await inspectHost(config);
    assert.equal(status.state, 'running');
    assert.notEqual(status.service.pid, pid);
    pid = status.service.pid;
  }
  assert.equal(await fs.readFile(first.paths.serviceDefinitionPath, 'utf8'), unit);
  const run = (await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1);
  assert.equal(run.env.HOME, first.paths.home);
  assert.equal(run.env.OPENAI_API_KEY, undefined);
  // host-prepare starts the stopped service on what is installed: bootstrapCli is not run again.
  await stopped(pid);
  const restored = await prepareHost(config);
  assert.equal(restored.state, 'running');
  assert.equal(await served(), '2026.1107.0');
  assert.equal((await nativeCalls(config)).filter((call) => call.args[0] === 'install').length, 1);
});

test('paper-kit-host.json may hold fields Paper Kit does not write: only its own are compared', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const receipt = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
  Object.assign(receipt.target, { version: '2026.1011.0', commit: 'a'.repeat(40) });
  await fs.writeFile(first.paths.receiptPath, JSON.stringify(receipt));
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
  assert.equal((await prepareHost(config)).service.pid, first.service.pid);
  await assert.rejects(inspectHost({ ...config, port: config.port + 1 }), /paper-kit-host\.json was written for a different config: port differs\./);
});

test('refuses an instance home that links its settings or logins outside the instance root', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const home = first.paths.home, outside = path.join(config.userHomeDir, '.config');
  await fs.mkdir(path.join(outside, 'gh'), { recursive: true });
  await fs.writeFile(path.join(outside, 'gh/hosts.yml'), 'login');
  await fs.writeFile(path.join(config.userHomeDir, '.gitconfig'), '[user]');
  // The instance's own files, and links that stay inside the root, keep the home isolated.
  await fs.mkdir(path.join(config.root, 'settings'));
  await fs.symlink('../settings', path.join(home, '.config'), 'dir');
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
  // Tools read HOME/.config/gh through that link, so what it holds is checked the same way.
  await fs.symlink(path.join(outside, 'gh'), path.join(config.root, 'settings/gh'), 'dir');
  await assert.rejects(inspectHost(config), (error) => error.message.includes(`.config/gh links to ${path.join(outside, 'gh')}`));
  await fs.rm(path.join(config.root, 'settings/gh'));
  await fs.rm(path.join(home, '.config'));
  // A history file pointed at /dev/null shares nothing.
  await fs.symlink('/dev/null', path.join(home, '.bash_history'), 'file');
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
  const refused = async (entry, destination, type) => {
    await fs.symlink(destination, path.join(home, entry), type);
    for (const run of [() => inspectHost(config), () => prepareHost(config)]) {
      await assert.rejects(run(), (error) => error.message.includes(`${entry} links to ${destination}`) && /outside the instance root/.test(error.message));
    }
    await fs.rm(path.join(home, entry));
  };
  // The user's whole .config, one login directory inside the instance's own .config, and a dotfile.
  await refused('.config', outside, 'dir');
  await fs.mkdir(path.join(home, '.config'));
  await refused('.config/gh', path.join(outside, 'gh'), 'dir');
  await refused('.gitconfig', path.join(config.userHomeDir, '.gitconfig'), 'file');
  // A link whose destination does not exist cannot be shown to stay inside.
  await fs.symlink('/nonexistent/settings', path.join(home, '.npmrc'), 'file');
  await assert.rejects(inspectHost(config), /[.]npmrc links to .nonexistent.settings, which does not exist/);
  await fs.rm(path.join(home, '.npmrc'));
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
});

test('host-status names the directories its link check read and that nothing in them links outside the instance root', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { inspectHost } = await loadHost();
  const home = first.paths.home;
  assert.deepEqual(first.isolatedHome, { checked: [home], linksOutsideRoot: [] });
  // A .config of the instance's own is read too; a link that stays inside the root is not reported.
  await fs.mkdir(path.join(home, '.config'));
  await fs.mkdir(path.join(config.root, 'settings'));
  await fs.symlink(path.join(config.root, 'settings'), path.join(home, '.config/gh'), 'dir');
  assert.deepEqual((await inspectHost(config)).isolatedHome, { checked: [home, path.join(home, '.config')], linksOutsideRoot: [] });
  // A host with nothing prepared has no instance home to check.
  const { config: untouched } = await sandbox(t);
  assert.equal((await inspectHost(untouched)).isolatedHome, null);
});

test('does not trust healthy loopback HTTP without this instance runtime identity', async (t) => {
  const { config } = await sandbox(t);
  [config.port, config.databasePort] = await unusedPorts(2);
  await officialFixture(config);
  const { prepareHost, inspectHost } = await loadHost();
  await prepareHost(config);
  const listener = net.createServer();
  await new Promise((resolve) => listener.listen(config.port, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  await assert.rejects(inspectHost(config), /runtime.*identity|occupied/i);
  await assert.rejects(prepareHost(config), /runtime.*identity|occupied/i);
});

test('native Type=notify readiness reaches the Unix socket through the clean launcher', async (t) => {
  const { base, config } = await sandbox(t);
  [config.port, config.databasePort] = await unusedPorts(2);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user'); config.runtimeDir = '/run/user/1000';
  await fs.mkdir(config.userHomeDir);
  const socketPath = path.join(base, 'notify.sock'), outputPath = path.join(base, 'notify-message');
  await fs.writeFile(path.join(config.userHomeDir, 'notify-path'), socketPath);
  const collector = spawn('/usr/bin/python3', ['-c', 'import socket,sys,pathlib; s=socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM); s.settimeout(5); s.bind(sys.argv[1]); print("ready",flush=True); pathlib.Path(sys.argv[2]).write_bytes(s.recv(4096))', socketPath, outputPath]);
  t.after(() => collector.kill());
  const completed = new Promise(resolve => collector.once('exit', code => resolve(code)));
  await new Promise((resolve, reject) => { collector.stdout.once('data', resolve); collector.once('error', reject); });
  await officialFixture(config);
  const { prepareHost, inspectHost } = await loadHost();
  const receipt = await prepareHost(config);
  assert.equal(await completed, 0);
  assert.equal(await fs.readFile(outputPath, 'utf8'), 'READY=1');
  assert.equal(receipt.health.ok, true);
  assert.equal((await inspectHost(config)).health.ok, true);
  const calls = (await fs.readFile(path.join(config.root, 'native-calls.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  const run = calls.find(call => call.args[0] === 'run');
  assert.equal(run.env.NOTIFY_SOCKET, socketPath);
  assert.equal(run.env.OPENAI_API_KEY, undefined);
  assert.equal(run.env.CODEX_HOME, undefined);
});

test('an inactive owned legacy launcher is upgraded only while both recorded hashes still match', async (t) => {
  const { base, config } = await sandbox(t);
  [config.port, config.databasePort] = await unusedPorts(2);
  config.persistentService = true;
  config.userHomeDir = path.join(base, 'actual-user'); config.runtimeDir = '/run/user/1000';
  await fs.mkdir(config.userHomeDir);
  await officialFixture(config);
  const { prepareHost } = await loadHost();
  const first = await prepareHost(config);
  process.kill(first.service.pid, 'SIGTERM');
  await new Promise(resolve => setTimeout(resolve, 100));
  const current = await fs.readFile(first.paths.launcherPath, 'utf8');
  const legacy = `#!/bin/sh\nset -eu\ncd '${first.paths.home}'\n${current.split('\n').find(line => line.startsWith('exec /usr/bin/env -i'))}\n`;
  await fs.writeFile(first.paths.launcherPath, legacy);
  const receipt = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
  receipt.state = 'service-installed';
  receipt.service.launcherSha256 = createHash('sha256').update(legacy).digest('hex');
  await fs.writeFile(first.paths.receiptPath, JSON.stringify(receipt));
  const resumed = await prepareHost(config);
  assert.equal(resumed.health.ok, true);
  assert.equal(await fs.readFile(first.paths.launcherPath, 'utf8'), current);
  const updated = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
  assert.equal(updated.service.launcherSha256, createHash('sha256').update(current).digest('hex'));
  await fs.appendFile(first.paths.launcherPath, '\n# unknown manual edit\n');
  // A refusal comes before anything is written.
  await fs.rm(first.paths.managerPath);
  await assert.rejects(prepareHost(config), /launcher.*mismatch|launcher.*changed/i);
  await assert.rejects(fs.access(first.paths.managerPath), { code: 'ENOENT' });
});

test('rejects a changed native package, shim, or provider environment before replaying native commands', async (t) => {
  const { config } = await sandbox(t);
  await officialFixture(config);
  const { prepareHost, inspectHost } = await loadHost();
  const receipt = await prepareHost(config);
  const packagePath = path.join(receipt.paths.payloadPath, 'node_modules/paperclipai/package.json');
  const packageBytes = await fs.readFile(packagePath);
  await fs.writeFile(packagePath, JSON.stringify({ name: 'another-cli', version: '2026.1012.0' }));
  await assert.rejects(inspectHost(config), /installed package mismatch/i);
  await fs.writeFile(packagePath, packageBytes);
  const shimBytes = await fs.readFile(receipt.paths.shimPath);
  await fs.appendFile(receipt.paths.shimPath, '\nexec /old/paperclip\n');
  await assert.rejects(prepareHost(config), /shim mismatch/i);
  await fs.writeFile(receipt.paths.shimPath, shimBytes);
  await fs.writeFile(path.join(receipt.paths.instanceRoot, '.env'), 'OPENAI_API_KEY=unsafe-test-value\n');
  await assert.rejects(prepareHost(config), /unexpected environment/i);
});

const receiptTarget = async (first) => JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8')).target;
const stopped = async (pid) => {
  process.kill(pid, 'SIGTERM');
  for (;;) { try { process.kill(pid, 0); await new Promise((resolve) => setTimeout(resolve, 20)); } catch { break; } }
};

test('refuses a bootstrapCli that is not paperclipai before creating anything', async (t) => {
  const { config } = await sandbox(t);
  await officialFixture(config);
  await fs.writeFile(path.join(path.dirname(path.dirname(config.bootstrapCli)), 'package.json'), JSON.stringify({ name: 'another-cli', version: '1.0.0' }));
  await assert.rejects((await loadHost()).prepareHost(config), /bootstrapCli is not the paperclipai CLI/);
  await assert.rejects(fs.access(config.root), { code: 'ENOENT' });
});

test('reproduces the .config bypass: a linked instance .config shares the user\'s logins and lets a native update overwrite the registered unit, and every host command refuses it', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const home = first.paths.home, userConfig = path.join(config.userHomeDir, '.config');
  await fs.mkdir(path.join(userConfig, 'gh'), { recursive: true });
  await fs.writeFile(path.join(userConfig, 'gh/hosts.yml'), 'github.com: {user: someone}\n');
  const registered = await fs.readFile(first.paths.serviceDefinitionPath, 'utf8');
  // As on the instance where it was found: the instance home's .config linked to the user's own.
  await fs.symlink(userConfig, path.join(home, '.config'), 'dir');
  // Every company on the instance reads the user's GitHub CLI login, and the unit copy that native
  // writes under its HOME is the registered unit itself.
  assert.equal(await fs.readFile(path.join(home, '.config/gh/hosts.yml'), 'utf8'), 'github.com: {user: someone}\n');
  assert.equal(await fs.realpath(path.join(home, '.config/systemd/user', path.basename(first.paths.serviceDefinitionPath))),
    first.paths.serviceDefinitionPath);
  // Paper Kit refuses before it runs anything native.
  const before = (await nativeCalls(config)).length;
  for (const run of [() => inspectHost(config), () => prepareHost(config)]) {
    await assert.rejects(run(), (error) => error.message.includes(`.config links to ${userConfig}`) && /outside the instance root/.test(error.message));
  }
  assert.equal((await nativeCalls(config)).length, before);
  assert.equal(await fs.readFile(first.paths.serviceDefinitionPath, 'utf8'), registered);
  // Without that refusal: the native updater, run with the instance home as HOME, writes its unit copy
  // through the link over the registered unit, which then names the instance's shim, not the launcher.
  await execFileAsync(first.paths.shimPath, ['update', '--version', '2026.1106.0', '--yes'], { env: {
    HOME: home, PATH: process.env.PATH, PAPERCLIP_HOME: path.join(config.root, 'data'),
    PAPERCLIP_INSTANCE_ID: ID, XDG_RUNTIME_DIR: config.runtimeDir } });
  const overwritten = await fs.readFile(first.paths.serviceDefinitionPath, 'utf8');
  assert.notEqual(overwritten, registered);
  assert.ok(overwritten.includes('ExecStart="' + first.paths.shimPath + '"'));
});

test('Linux: the agent CLIs\' default login locations fall inside the instance home, and no override reaches them', async (t) => {
  // An operator shell that points the login locations elsewhere.
  const overrides = { CODEX_HOME: '/elsewhere/codex', CLAUDE_CONFIG_DIR: '/elsewhere/claude', XDG_CONFIG_HOME: '/elsewhere/config' };
  const saved = Object.fromEntries(Object.keys(overrides).map((name) => [name, process.env[name]]));
  Object.assign(process.env, overrides);
  t.after(() => { for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const { config, first } = await runningServiceHost(t);
  const { inspectHost } = await loadHost();
  // The server the agents run under, and a command run through <root>/paperclip from that shell.
  await execFileAsync(first.paths.managerPath, ['--version']);
  const calls = await nativeCalls(config);
  const server = calls.filter((call) => call.args[0] === 'run').at(-1), cli = calls.at(-1);
  assert.deepEqual(cli.args, ['--version']);
  const inside = (place) => place.startsWith(`${config.root}${path.sep}`);
  for (const env of [server.env, cli.env]) {
    assert.equal(env.HOME, first.paths.home);
    for (const name of [...Object.keys(overrides), 'XDG_DATA_HOME', 'XDG_STATE_HOME']) assert.equal(env[name], undefined, name);
    // Each CLI keeps its login under HOME unless its variable moves it: Codex in ~/.codex, and
    // Claude Code on Linux in ~/.claude with ~/.claude.json beside it. Both are inside the instance.
    for (const location of ['.codex', '.claude', '.claude.json', '.config']) assert.ok(inside(path.join(env.HOME, location)), location);
  }
  // A login directory linked to another home is refused, so a link cannot move it out either.
  for (const name of ['.codex', '.claude']) {
    await fs.mkdir(path.join(config.userHomeDir, name));
    await fs.symlink(path.join(config.userHomeDir, name), path.join(first.paths.home, name), 'dir');
    await assert.rejects(inspectHost(config), (error) => error.message.includes(`${name} links to ${path.join(config.userHomeDir, name)}`));
    await fs.rm(path.join(first.paths.home, name));
  }
  assert.equal((await inspectHost(config)).service.pid, first.service.pid);
});

test('a host whose service launcher is out of date and sets CODEX_HOME is told to stop, and host-prepare then moves it to the current launcher', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const codexSource = path.join(config.root, 'codex-source');
  const earlier = (text) => text.replaceAll(`'PAPERCLIP_HOME=`, `'CODEX_HOME=${codexSource}' 'PAPERCLIP_HOME=`);
  const launcher = await fs.readFile(first.paths.launcherPath, 'utf8'), command = await fs.readFile(first.paths.managerPath, 'utf8');
  assert.notEqual(earlier(launcher), launcher);
  assert.notEqual(earlier(command), command);
  await fs.writeFile(first.paths.launcherPath, earlier(launcher));
  await fs.writeFile(first.paths.managerPath, earlier(command));
  await fs.mkdir(codexSource);
  const receipt = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
  receipt.service.launcherSha256 = createHash('sha256').update(earlier(launcher)).digest('hex');
  await fs.writeFile(first.paths.receiptPath, JSON.stringify(receipt));
  await execFileAsync(first.paths.managerPath, ['service', 'restart', '--instance', ID]);
  assert.equal((await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1).env.CODEX_HOME, codexSource);
  const stop = `${first.paths.managerPath} service stop --instance ${ID}`;
  for (const run of [() => inspectHost(config), () => prepareHost(config)]) {
    await assert.rejects(run(), (error) => /service launcher is out of date/.test(error.message) && error.message.includes(stop));
  }
  const running = Number(await fs.readFile(path.join(config.userHomeDir, 'service-pid'), 'utf8'));
  await execFileAsync(first.paths.managerPath, ['service', 'stop', '--instance', ID, '--json']);
  assert.throws(() => process.kill(running, 0), { code: 'ESRCH' });
  const restored = await prepareHost(config);
  assert.equal(restored.state, 'running');
  assert.equal(await fs.readFile(first.paths.launcherPath, 'utf8'), launcher);
  assert.equal(await fs.readFile(first.paths.managerPath, 'utf8'), command);
  assert.equal((await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1).env.CODEX_HOME, undefined);
  // The earlier folder is left as it is: a login made there is the user's to move or remove.
  assert.deepEqual(await fs.readdir(codexSource), []);
});

test('the launcher and the management command give the instance <root>/tmp as its temp directory in all five lists, and make it before they start anything', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const temp = path.join(config.root, 'tmp');
  assert.equal(first.paths.tmpDir, temp);
  const launcher = await fs.readFile(first.paths.launcherPath, 'utf8'), command = await fs.readFile(first.paths.managerPath, 'utf8');
  // The launcher: with and without a notify socket. The management command: the updater, the service commands, and the rest.
  for (const [text, count] of [[launcher, 2], [command, 3]]) {
    const lists = text.split('\n').filter((line) => line.includes('exec /usr/bin/env -i'));
    assert.equal(lists.length, count);
    for (const line of lists) assert.ok(line.includes(` 'TMPDIR=${temp}' `), line);
  }
  // The launcher empties it when the server starts and otherwise only makes it, by the path it was
  // written with; the management command only makes it.
  const make = `[ -d '${temp}' ] || mkdir -m 700 '${temp}'`;
  const open = `find '${temp}' -type d ! -perm -700 -exec chmod u+rwx {} \\; 2>/dev/null || :`;
  const steps = ['case "${1-}" in', `  run) ${open}; rm -rf -- '${temp}'; mkdir -m 700 '${temp}' ;;`, `  *) ${make} ;;`, 'esac'];
  let last = -1;
  for (const line of steps) {
    const at = launcher.indexOf(`\n${line}\n`);
    assert.ok(at > last, line);
    last = at;
  }
  assert.ok(last < launcher.indexOf('exec /usr/bin/env -i'));
  assert.ok(command.includes(`\n${make}\n`));
  assert.ok(command.indexOf(make) < command.indexOf('exec /usr/bin/env -i'));
  for (const text of [launcher, command]) {
    assert.ok(!text.includes(`/tmp/paper-kit-${ID}-`));
    assert.doesNotMatch(text, /exit 73|refusing/);
  }
  // The server the service started has it, and so has every command run through <root>/paperclip.
  const directory = await fs.lstat(temp);
  assert.ok(directory.isDirectory());
  assert.equal(directory.mode & 0o777, 0o700);
  await execFileAsync(first.paths.managerPath, ['service', 'status', '--instance', ID, '--json']);
  await execFileAsync(first.paths.managerPath, ['--version']);
  const calls = await nativeCalls(config);
  const server = calls.filter((call) => call.args[0] === 'run').at(-1);
  for (const env of [server.env, calls.at(-2).env, calls.at(-1).env]) assert.equal(env.TMPDIR, temp);
  // host-prepare's own native calls leave TMPDIR alone.
  assert.equal(calls.find((call) => call.args[0] === 'install').env.TMPDIR, undefined);
});

/** A copy of a script host-prepare wrote, with a stub in place of paperclipai that prints its environment. */
async function withStub(first, script) {
  const base = path.dirname(first.paths.root);
  const stub = path.join(base, 'print-environment');
  await fs.writeFile(stub, '#!/bin/sh\nexec /usr/bin/env\n', { mode: 0o700 });
  const copy = path.join(base, `${path.basename(script)}-with-stub`);
  await fs.writeFile(copy, (await fs.readFile(script, 'utf8')).replaceAll(`'${first.paths.shimPath}'`, `'${stub}'`), { mode: 0o700 });
  assert.ok(!(await fs.readFile(copy, 'utf8')).includes(first.paths.shimPath));
  return copy;
}

// dash is Linux's /bin/sh; macOS's sh is bash in POSIX mode.
const shells = [['/usr/bin/dash'], ['/bin/bash', '--posix']];
const environmentOf = (stdout) => Object.fromEntries(stdout.trim().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));

test('the launcher, run for real, empties and remakes <root>/tmp with mode 0700 when the server starts, only makes it otherwise, and passes it as TMPDIR', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const temp = path.join(config.root, 'tmp');
  const copy = await withStub(first, first.paths.launcherPath);
  for (const shell of shells) await fs.access(shell[0]);
  // A TMPDIR in the caller's environment is neither passed on nor emptied.
  const ambientTemp = path.join(path.dirname(config.root), 'ambient-temp');
  await fs.mkdir(ambientTemp, { recursive: true });
  await fs.writeFile(path.join(ambientTemp, 'kept'), '');
  const ambient = { PATH: process.env.PATH, TMPDIR: ambientTemp };
  const launch = (shell, args, env = ambient) => execFileAsync(shell[0], [...shell.slice(1), copy, ...args], { env });
  const left = path.join(temp, 'paperclip-skill-git-left');
  // A read-only directory outside, reached from inside through a link, is not followed.
  const outside = path.join(path.dirname(config.root), 'outside-read-only');
  await fs.mkdir(outside, { recursive: true });
  await fs.writeFile(path.join(outside, 'kept'), '');
  await fs.chmod(outside, 0o555);
  try {
    for (const shell of shells) {
      // The server starts: what an earlier run left is gone, read-only and closed directories with
      // something in them included, and the directory is made again closed to others.
      await fs.mkdir(path.join(left, 'read-only', 'inner'), { recursive: true });
      await fs.writeFile(path.join(left, 'read-only', 'inner', 'file'), '');
      await fs.chmod(path.join(left, 'read-only', 'inner'), 0o555);
      await fs.chmod(path.join(left, 'read-only'), 0o555);
      await fs.mkdir(path.join(left, 'closed', 'inner'), { recursive: true });
      await fs.writeFile(path.join(left, 'closed', 'inner', 'file'), '');
      await fs.chmod(path.join(left, 'closed', 'inner'), 0o000);
      await fs.chmod(path.join(left, 'closed'), 0o000);
      await fs.symlink(outside, path.join(temp, 'link-outside'));
      await fs.chmod(temp, 0o755);
      const env = environmentOf((await launch(shell, ['run', '--instance', ID])).stdout);
      assert.equal(env.TMPDIR, temp, shell[0]);
      assert.equal(env.HOME, first.paths.home);
      assert.deepEqual(await fs.readdir(temp), []);
      assert.equal((await fs.lstat(temp)).mode & 0o777, 0o700);
      assert.equal((await fs.lstat(outside)).mode & 0o777, 0o555);
      assert.deepEqual(await fs.readdir(outside), ['kept']);
      // The other list, with the service manager's notification socket.
      await fs.mkdir(left);
      const notified = environmentOf((await launch(shell, ['run', '--instance', ID], { ...ambient, NOTIFY_SOCKET: '/run/user/1000/systemd/notify' })).stdout);
      assert.equal(notified.TMPDIR, temp);
      assert.equal(notified.NOTIFY_SOCKET, '/run/user/1000/systemd/notify');
      assert.deepEqual(await fs.readdir(temp), []);
      // Any other first argument leaves what is there.
      await fs.mkdir(left);
      assert.equal(environmentOf((await launch(shell, ['--version'])).stdout).TMPDIR, temp);
      assert.deepEqual(await fs.readdir(temp), [path.basename(left)]);
      // and makes the directory when it is missing.
      await fs.rm(temp, { recursive: true });
      assert.equal(environmentOf((await launch(shell, ['--version'])).stdout).TMPDIR, temp);
      assert.equal((await fs.lstat(temp)).mode & 0o777, 0o700);
      assert.deepEqual(await fs.readdir(ambientTemp), ['kept']);
    }
  } finally {
    await fs.chmod(outside, 0o755);
  }
});

test('the management command, run for real, makes a missing <root>/tmp with mode 0700, leaves an existing one as it is, and passes it as TMPDIR', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const temp = path.join(config.root, 'tmp');
  const copy = await withStub(first, first.paths.managerPath);
  for (const shell of shells) await fs.access(shell[0]);
  const run = (shell, args) => execFileAsync(shell[0], [...shell.slice(1), copy, ...args], { env: { PATH: process.env.PATH, TMPDIR: '/elsewhere' } });
  for (const shell of shells) {
    for (const args of [['service', 'status', '--instance', ID], ['--version']]) {
      await fs.rm(temp, { recursive: true, force: true });
      assert.equal(environmentOf((await run(shell, args)).stdout).TMPDIR, temp, `${shell[0]} ${args[0]}`);
      assert.equal((await fs.lstat(temp)).mode & 0o777, 0o700);
      await fs.writeFile(path.join(temp, 'left'), '');
      await fs.chmod(temp, 0o750);
      assert.equal(environmentOf((await run(shell, args)).stdout).TMPDIR, temp);
      assert.deepEqual(await fs.readdir(temp), ['left']);
      assert.equal((await fs.lstat(temp)).mode & 0o777, 0o750);
    }
  }
});

test('Paperclip is installed and updated with files that only their owner can change, whatever the umask: it refuses others', async (t) => {
  const { config } = await sandbox(t);
  await officialFixture(config);
  const file = path.join(path.dirname(config.root), 'host.json');
  await fs.writeFile(file, JSON.stringify(config));
  const shared = (command, args) => execFileAsync('/bin/sh', ['-c', 'umask 0002; exec "$0" "$@"', command, ...args]);
  await shared(process.execPath, [fileURLToPath(new URL('../scripts/host.mjs', import.meta.url)), 'host-prepare', '--config', file]);
  assert.equal((await fs.stat(path.join(config.root, 'data/cli/install.json'))).mode & 0o777, 0o644);

  const { first } = await runningServiceHost(t);
  const copy = await withStub(first, first.paths.managerPath);
  await fs.writeFile(path.join(path.dirname(first.paths.root), 'print-environment'), '#!/bin/sh\numask\n');
  assert.equal((await shared(copy, ['update'])).stdout.trim(), '0022');
});

test('a host whose launcher names a temp directory under /tmp, or none, is reported by host-status, and host-prepare moves it to <root>/tmp', async (t) => {
  const { config, first } = await runningServiceHost(t);
  const { prepareHost, inspectHost } = await loadHost();
  const temp = path.join(config.root, 'tmp');
  const launcher = await fs.readFile(first.paths.launcherPath, 'utf8'), command = await fs.readFile(first.paths.managerPath, 'utf8');
  const withoutMaking = (text) => text.replace(/^case "\$\{1-\}" in\n {2}run\) .*\n.*\nesac\n/m, '').replace(/^\[ -d .*\n/m, '');
  const earlier = {
    // A launcher and command that pass a temp directory under /tmp, which the system cleans.
    '/tmp': (text) => withoutMaking(text).replaceAll(`'TMPDIR=${temp}'`, `'TMPDIR=/tmp/paper-kit-${ID}-${process.getuid()}'`),
    // A launcher and command from before they passed any.
    none: (text) => withoutMaking(text).replaceAll(` 'TMPDIR=${temp}'`, ''),
  };
  for (const [name, written] of Object.entries(earlier)) {
    assert.notEqual(written(launcher), launcher, name);
    assert.notEqual(written(command), command, name);
    assert.ok(!written(launcher).includes(`'${temp}'`) && !written(command).includes(`'${temp}'`), name);
    await fs.writeFile(first.paths.launcherPath, written(launcher));
    await fs.writeFile(first.paths.managerPath, written(command));
    const receipt = JSON.parse(await fs.readFile(first.paths.receiptPath, 'utf8'));
    receipt.service.launcherSha256 = createHash('sha256').update(written(launcher)).digest('hex');
    await fs.writeFile(first.paths.receiptPath, JSON.stringify(receipt));
    await execFileAsync(first.paths.managerPath, ['service', 'restart', '--instance', ID]);
    assert.notEqual((await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1).env.TMPDIR, temp, name);
    const stop = `${first.paths.managerPath} service stop --instance ${ID}`;
    for (const check of [() => inspectHost(config), () => prepareHost(config)]) {
      await assert.rejects(check(), (error) => /service launcher is out of date/.test(error.message) && error.message.includes(stop), name);
    }
    await execFileAsync(first.paths.managerPath, ['service', 'stop', '--instance', ID, '--json']);
    await fs.rm(temp, { recursive: true, force: true });
    const restored = await prepareHost(config);
    assert.equal(restored.state, 'running', name);
    assert.equal(await fs.readFile(first.paths.launcherPath, 'utf8'), launcher);
    assert.equal(await fs.readFile(first.paths.managerPath, 'utf8'), command);
    assert.equal((await nativeCalls(config)).filter((call) => call.args[0] === 'run').at(-1).env.TMPDIR, temp);
    assert.equal((await fs.lstat(temp)).mode & 0o777, 0o700);
    assert.equal((await inspectHost(config)).service.pid, restored.service.pid);
  }
});

// The command line runs on every platform: it parses arguments and hands the config to the module.
const hostCli = fileURLToPath(hostModule);
const runCli = (args) => spawnSync(process.execPath, [hostCli, ...args], { encoding: 'utf8' });

nodeTest('the host command line names its two commands and refuses anything else', async (t) => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  for (const name of ['host-prepare', 'host-status']) assert.match(help.stdout, new RegExp(`node scripts/host\\.mjs ${name}`));
  assert.match(help.stdout, /host-prepare installs the latest stable Paperclip/);
  assert.doesNotMatch(help.stdout, /receipt/i);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-host-cli-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const configPath = path.join(directory, 'host.json');
  await fs.writeFile(configPath, '{}');
  for (const args of [[], ['host-status'], ['host-delete', '--config', configPath], ['host-update', '--config', configPath],
    ['host-status', 'host-prepare', '--config', configPath], ['plugin-status', '--config', configPath], ['preview', '--config', configPath]]) {
    const result = runCli(args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, /node scripts\/host\.mjs host-status/);
    assert.equal(result.stdout, '');
  }
});

nodeTest('the host command line passes the config to the host module and reports its refusal', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'paper-kit-host-cli-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const configPath = path.join(directory, 'host.json');
  await fs.writeFile(configPath, JSON.stringify({ unexpected: true }));
  for (const command of ['host-prepare', 'host-status']) {
    const result = runCli([command, '--config', configPath]);
    assert.equal(result.status, 1, command);
    assert.equal(result.stderr, 'Unsupported host configuration field: unexpected. Allowed: root, instanceId, host, port, databasePort, '
      + 'bootstrapCli, nodePath, persistentService, userHomeDir, runtimeDir.\n');
    assert.equal(result.stdout, '');
  }
  await fs.writeFile(configPath, JSON.stringify({ rot: '/x', instanceID: 'y' }));
  assert.match(runCli(['host-status', '--config', configPath]).stderr, /^Unsupported host configuration fields: rot, instanceID\. Allowed: root, /);
  const missing = runCli(['host-status', '--config', path.join(directory, 'absent.json')]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ENOENT/);
});

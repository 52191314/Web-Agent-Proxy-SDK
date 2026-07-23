import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REQUIRED_PORTS = [
  { name: 'Bridge Server', port: 8080, envVar: 'BRIDGE_PORT' },
  { name: 'Dashboard UI', port: 5173, envVar: 'DASHBOARD_PORT' }
];

export const COLOR_CONFIG = {
  bridge: { prefix: '[bridge]', color: '\x1b[36m' },      // Cyan
  simulator: { prefix: '[simulator]', color: '\x1b[35m' }, // Magenta
  dashboard: { prefix: '[dashboard]', color: '\x1b[33m' }, // Yellow
  system: { prefix: '[system]', color: '\x1b[32m' },       // Green
  error: { prefix: '[error]', color: '\x1b[31m' },         // Red
  reset: '\x1b[0m'
};

/**
 * Validates Node.js environment version.
 */
export function checkNodeVersion(minVersion = 18, currentVersion = process.version) {
  const cleanVer = currentVersion.startsWith('v') ? currentVersion.slice(1) : currentVersion;
  const major = parseInt(cleanVer.split('.')[0], 10);
  const valid = !isNaN(major) && major >= minVersion;

  const errorAdvice = valid
    ? undefined
    : `Node.js v${minVersion}.0.0 or higher is required (current: ${currentVersion}). ` +
      `Please upgrade Node.js via nvm, fnm, or directly from https://nodejs.org.`;

  return {
    valid,
    currentVersion,
    minVersion,
    message: valid
      ? `Node.js version check passed: ${currentVersion} (>= v${minVersion})`
      : `Node.js version check failed: ${currentVersion} (< v${minVersion})`,
    errorAdvice
  };
}

/**
 * Checks if a specific network port is available.
 */
export function checkPortAvailability(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once('error', (err) => {
      const code = err.code || 'UNKNOWN';
      const errorAdvice =
        `Port ${port} is currently in use or unavailable (${code}). ` +
        `Actionable advice: Stop any process currently using port ${port} ` +
        `(e.g. check 'netstat -ano' on Windows or 'lsof -i :${port}' on Unix), ` +
        `or update your configuration to use a different port.`;

      resolve({
        port,
        host,
        available: false,
        code,
        errorAdvice
      });
    });

    server.once('listening', () => {
      server.close(() => {
        resolve({
          port,
          host,
          available: true
        });
      });
    });

    server.listen(port, host);
  });
}

/**
 * Checks all required ports.
 */
export async function checkAllPorts(ports = DEFAULT_REQUIRED_PORTS, host = '127.0.0.1') {
  const results = [];
  let allAvailable = true;

  for (const item of ports) {
    const targetPort = typeof item === 'number' ? item : item.port;
    const name = typeof item === 'object' && item.name ? item.name : `Port ${targetPort}`;
    const result = await checkPortAvailability(targetPort, host);
    const itemValid = result.available;

    if (!itemValid) {
      allAvailable = false;
    }

    results.push({
      name,
      ...result
    });
  }

  return {
    valid: allAvailable,
    results
  };
}

/**
 * Validates workspace build dependencies and repository structure.
 */
export function validateWorkspaceDependencies(rootDir = process.cwd()) {
  const requiredWorkspaces = [
    { path: 'packages/bridge-server', name: 'Bridge Server Workspace' },
    { path: 'packages/simulator', name: 'Playwright Simulator Workspace' },
    { path: 'packages/dashboard', name: 'Dashboard Workspace' },
    { path: 'packages/sdk-js', name: 'SDK JS Workspace' }
  ];

  const checks = [];
  let allValid = true;

  const rootNodeModules = path.join(rootDir, 'node_modules');
  const hasNodeModules = fs.existsSync(rootNodeModules);

  checks.push({
    name: 'Root node_modules installed',
    valid: hasNodeModules,
    details: hasNodeModules ? 'node_modules directory found' : 'node_modules directory missing',
    errorAdvice: hasNodeModules
      ? undefined
      : 'Dependencies are missing. Run "npm install" at repository root before starting.'
  });

  if (!hasNodeModules) {
    allValid = false;
  }

  for (const ws of requiredWorkspaces) {
    const wsDir = path.join(rootDir, ws.path);
    const pkgJson = path.join(wsDir, 'package.json');
    const exists = fs.existsSync(wsDir) && fs.existsSync(pkgJson);

    checks.push({
      name: ws.name,
      valid: exists,
      details: exists ? `Found workspace at ${ws.path}` : `Workspace missing at ${ws.path}`,
      errorAdvice: exists
        ? undefined
        : `Required workspace ${ws.name} at ${ws.path} is missing or incomplete.`
    });

    if (!exists) {
      allValid = false;
    }
  }

  return {
    valid: allValid,
    checks
  };
}

/**
 * Creates line-buffered log stream printer with colors and service prefixes.
 */
export function createLogStreamer(serviceName, colorConfig = COLOR_CONFIG[serviceName] || COLOR_CONFIG.system) {
  let lineBuffer = '';

  return function writeChunk(chunk, targetStream = process.stdout) {
    lineBuffer += chunk.toString('utf-8');
    const lines = lineBuffer.split('\n');

    lineBuffer = lines.pop() || '';

    for (const line of lines) {
      if (line.trim().length > 0 || line === '') {
        const prefixed = `${colorConfig.color}${colorConfig.prefix}${COLOR_CONFIG.reset} ${line}\n`;
        targetStream.write(prefixed);
      }
    }
  };
}

/**
 * Manages child process spawning and signal cleanup.
 */
export class DevOrchestrator {
  constructor(options = {}) {
    this.options = options;
    this.processes = new Map();
    this.isTerminating = false;
  }

  launchService(name, command, args, cwd, colorConfig) {
    const streamer = createLogStreamer(name, colorConfig);
    const errStreamer = createLogStreamer(name, colorConfig);

    const child = spawn(command, args, {
      cwd,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '1' }
    });

    this.processes.set(name, child);

    child.stdout?.on('data', (chunk) => streamer(chunk, process.stdout));
    child.stderr?.on('data', (chunk) => errStreamer(chunk, process.stderr));

    child.on('exit', (code, signal) => {
      this.processes.delete(name);
      if (!this.isTerminating) {
        const sysStreamer = createLogStreamer('system');
        sysStreamer(
          `Service [${name}] exited with code ${code ?? 'null'} (signal: ${signal ?? 'none'})`,
          code === 0 ? process.stdout : process.stderr
        );
      }
    });

    return child;
  }

  async stopAll() {
    if (this.isTerminating) return;
    this.isTerminating = true;

    const sysStreamer = createLogStreamer('system');
    sysStreamer('Terminating all services cleanly...', process.stdout);

    for (const [name, child] of this.processes.entries()) {
      if (child && !child.killed && child.pid) {
        try {
          if (process.platform === 'win32') {
            spawnSync('taskkill', ['/pid', child.pid.toString(), '/T', '/F'], { stdio: 'ignore' });
          } else {
            child.kill('SIGTERM');
          }
        } catch {
          // ignore cleanup errors
        }
      }
    }

    this.processes.clear();
  }

  setupSignalHandlers() {
    const handleSignal = async (signal) => {
      const sysStreamer = createLogStreamer('system');
      sysStreamer(`Received ${signal}. Shutting down services...`, process.stdout);
      await this.stopAll();
      process.exit(0);
    };

    process.on('SIGINT', () => handleSignal('SIGINT'));
    process.on('SIGTERM', () => handleSignal('SIGTERM'));
    process.on('SIGHUP', () => handleSignal('SIGHUP'));
  }
}

/**
 * Runs the CLI launcher workflow.
 */
export async function runLauncher(args = process.argv.slice(2), rootDir = process.cwd()) {
  const autoMode = args.includes('--auto') || args.includes('--non-interactive') || !process.stdin.isTTY;
  const checkOnly = args.includes('--check-only');

  console.log('\n--- Web Agent Proxy (WAP) Environment Validation ---\n');

  // 1. Node Version Check
  const nodeCheck = checkNodeVersion();
  if (nodeCheck.valid) {
    console.log(` [PASS] Node Environment: ${nodeCheck.message}`);
  } else {
    console.error(` [FAIL] Node Environment: ${nodeCheck.message}`);
    console.error(`        Advice: ${nodeCheck.errorAdvice}`);
  }

  // 2. Port Availability Check
  const portCheck = await checkAllPorts(DEFAULT_REQUIRED_PORTS);
  for (const p of portCheck.results) {
    if (p.available) {
      console.log(` [PASS] Port Availability: ${p.name} (Port ${p.port}) is free`);
    } else {
      console.error(` [FAIL] Port Availability: ${p.name} (Port ${p.port}) is unavailable`);
      console.error(`        Advice: ${p.errorAdvice}`);
    }
  }

  // 3. Workspace Dependency Validation
  const depCheck = validateWorkspaceDependencies(rootDir);
  for (const check of depCheck.checks) {
    if (check.valid) {
      console.log(` [PASS] Dependency Check: ${check.name} - ${check.details}`);
    } else {
      console.error(` [FAIL] Dependency Check: ${check.name} - ${check.details}`);
      if (check.errorAdvice) {
        console.error(`        Advice: ${check.errorAdvice}`);
      }
    }
  }

  const overallValid = nodeCheck.valid && portCheck.valid && depCheck.valid;

  console.log('\n----------------------------------------------------');
  if (overallValid) {
    console.log(' Overall Status: All environment pre-checks PASSED.\n');
  } else {
    console.error(' Overall Status: Environment pre-checks FAILED. Please resolve issues before running dev services.\n');
  }

  if (checkOnly || !overallValid) {
    if (!overallValid) {
      process.exit(1);
    }
    return overallValid;
  }

  // Prompt if interactive
  if (!autoMode) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((resolve) => {
      rl.question('Start all Web Agent Proxy services now? [Y/n] ', (ans) => {
        rl.close();
        resolve(ans.trim());
      });
    });

    if (answer && answer.toLowerCase().startsWith('n')) {
      console.log('Startup cancelled by user.');
      return true;
    }
  }

  console.log('\n--- Launching Web Agent Proxy Dev Environment ---\n');

  const orchestrator = new DevOrchestrator();
  orchestrator.setupSignalHandlers();

  orchestrator.launchService(
    'bridge',
    'npm',
    ['run', 'dev:server'],
    rootDir,
    COLOR_CONFIG.bridge
  );

  orchestrator.launchService(
    'simulator',
    'npm',
    ['run', 'dev:simulator'],
    rootDir,
    COLOR_CONFIG.simulator
  );

  orchestrator.launchService(
    'dashboard',
    'npm',
    ['run', 'dev:dashboard'],
    rootDir,
    COLOR_CONFIG.dashboard
  );

  return orchestrator;
}

const currentFilePath = fileURLToPath(import.meta.url);
const isDirectExecution = process.argv[1] && (
  path.resolve(process.argv[1]) === path.resolve(currentFilePath) ||
  process.argv[1].endsWith('dev-launcher.js')
);

if (isDirectExecution && !process.env.NODE_ENV?.includes('test')) {
  runLauncher().catch((err) => {
    console.error('Fatal error in dev-launcher:', err);
    process.exit(1);
  });
}

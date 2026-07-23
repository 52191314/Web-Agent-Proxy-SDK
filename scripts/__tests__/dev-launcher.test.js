import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import {
  checkNodeVersion,
  checkPortAvailability,
  checkAllPorts,
  validateWorkspaceDependencies,
  createLogStreamer,
  DevOrchestrator,
  COLOR_CONFIG
} from '../dev-launcher.js';

describe('Developer Setup & Environment Validator Tests', () => {
  describe('checkNodeVersion()', () => {
    it('passes for Node.js versions >= 18', () => {
      const res18 = checkNodeVersion(18, 'v18.0.0');
      assert.equal(res18.valid, true);
      assert.equal(res18.minVersion, 18);
      assert.equal(res18.errorAdvice, undefined);

      const res20 = checkNodeVersion(18, 'v20.11.0');
      assert.equal(res20.valid, true);

      const res22 = checkNodeVersion(18, '22.1.0');
      assert.equal(res22.valid, true);
    });

    it('fails and returns actionable error advice for Node.js versions < 18', () => {
      const res16 = checkNodeVersion(18, 'v16.14.2');
      assert.equal(res16.valid, false);
      assert.equal(res16.minVersion, 18);
      assert.ok(res16.errorAdvice.includes('Node.js v18.0.0 or higher is required'));
      assert.ok(res16.errorAdvice.includes('v16.14.2'));
    });
  });

  describe('checkPortAvailability()', () => {
    it('returns available: true for an unused port', async () => {
      const dummyServer = net.createServer();
      const freePort = await new Promise((resolve) => {
        dummyServer.listen(0, '127.0.0.1', () => {
          const port = dummyServer.address().port;
          dummyServer.close(() => resolve(port));
        });
      });

      const res = await checkPortAvailability(freePort);
      assert.equal(res.available, true);
      assert.equal(res.port, freePort);
      assert.equal(res.errorAdvice, undefined);
    });

    it('returns available: false and actionable advice when port is in use', async () => {
      const dummyServer = net.createServer();
      const busyPort = await new Promise((resolve) => {
        dummyServer.listen(0, '127.0.0.1', () => {
          resolve(dummyServer.address().port);
        });
      });

      try {
        const res = await checkPortAvailability(busyPort);
        assert.equal(res.available, false);
        assert.equal(res.port, busyPort);
        assert.ok(res.errorAdvice.includes(`Port ${busyPort} is currently in use`));
        assert.ok(res.errorAdvice.includes('Actionable advice'));
      } finally {
        await new Promise((resolve) => dummyServer.close(resolve));
      }
    });
  });

  describe('checkAllPorts()', () => {
    it('checks multiple ports and returns structured status', async () => {
      const dummyServer = net.createServer();
      const busyPort = await new Promise((resolve) => {
        dummyServer.listen(0, '127.0.0.1', () => {
          resolve(dummyServer.address().port);
        });
      });

      const freeServer = net.createServer();
      const freePort = await new Promise((resolve) => {
        freeServer.listen(0, '127.0.0.1', () => {
          const p = freeServer.address().port;
          freeServer.close(() => resolve(p));
        });
      });

      try {
        const portCheck = await checkAllPorts([
          { name: 'Free Service', port: freePort },
          { name: 'Busy Service', port: busyPort }
        ]);

        assert.equal(portCheck.valid, false);
        assert.equal(portCheck.results.length, 2);

        const freeRes = portCheck.results.find((r) => r.port === freePort);
        assert.equal(freeRes.available, true);

        const busyRes = portCheck.results.find((r) => r.port === busyPort);
        assert.equal(busyRes.available, false);
      } finally {
        await new Promise((resolve) => dummyServer.close(resolve));
      }
    });
  });

  describe('validateWorkspaceDependencies()', () => {
    it('validates workspace directories and node_modules in repository root', () => {
      const rootDir = process.cwd();
      const res = validateWorkspaceDependencies(rootDir);
      assert.equal(typeof res.valid, 'boolean');
      assert.ok(Array.isArray(res.checks));
      assert.ok(res.checks.some((c) => c.name === 'Root node_modules installed'));
      assert.ok(res.checks.some((c) => c.name.includes('Bridge Server')));
      assert.ok(res.checks.some((c) => c.name.includes('Playwright Simulator')));
      assert.ok(res.checks.some((c) => c.name.includes('Dashboard')));
    });

    it('flags missing root directory gracefully', () => {
      const fakeDir = path.join(process.cwd(), 'non_existent_dir_12345');
      const res = validateWorkspaceDependencies(fakeDir);
      assert.equal(res.valid, false);
      assert.ok(res.checks.some((c) => c.valid === false));
    });
  });

  describe('createLogStreamer()', () => {
    it('formats log lines with prefix and ANSI colors', () => {
      let output = '';
      const mockStream = {
        write: (str) => {
          output += str;
        }
      };

      const streamer = createLogStreamer('bridge', COLOR_CONFIG.bridge);
      streamer(Buffer.from('line 1\nline 2\n'), mockStream);

      assert.ok(output.includes('[bridge]'));
      assert.ok(output.includes('line 1'));
      assert.ok(output.includes('line 2'));
      assert.ok(output.includes(COLOR_CONFIG.bridge.color));
    });
  });

  describe('DevOrchestrator', () => {
    it('manages service lifecycle and terminates processes cleanly', async () => {
      const orchestrator = new DevOrchestrator();
      assert.equal(orchestrator.processes.size, 0);

      await orchestrator.stopAll();
      assert.equal(orchestrator.isTerminating, true);
    });
  });
});

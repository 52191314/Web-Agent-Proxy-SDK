import fs from "fs";
import path from "path";

const rootDir = process.cwd();
const targetVersion = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
const isCheckOnly = process.argv.includes("--check");

const jsonPackagePaths = [
  "package.json",
  "packages/sdk-js/package.json",
  "packages/bridge-server/package.json",
  "packages/simulator/package.json",
  "packages/mcp-server/package.json",
  "packages/dashboard/package.json",
];

const pythonSetupPath = "packages/sdk-python/setup.py";
const pyVersionRegex = /version\s*=\s*["']([^"']+)["']/;

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (err) {
    console.error(`[ERROR] Failed to parse JSON in ${filePath}: ${err.message}`);
    return null;
  }
}

function run() {
  console.log("=== Web Agent Proxy - Release & Version Synchronizer ===");

  if (isCheckOnly) {
    console.log("Mode: Verification (--check)\n");
    let hasMismatch = false;
    let baselineVersion = null;
    let foundAny = false;

    for (const relPath of jsonPackagePaths) {
      const fullPath = path.join(rootDir, relPath);
      if (!fs.existsSync(fullPath)) {
        console.log(`[WARN] ${relPath.padEnd(35, " ")} : file not found (skipped)`);
        continue;
      }
      const pkg = readJsonSafe(fullPath);
      if (!pkg) {
        hasMismatch = true;
        continue;
      }
      foundAny = true;
      const ver = pkg.version;
      if (!baselineVersion) baselineVersion = ver;
      const match = ver === baselineVersion ? "[OK]" : "[MISMATCH]";
      if (ver !== baselineVersion) hasMismatch = true;
      console.log(`${match} ${relPath.padEnd(35, " ")} : v${ver}`);
    }

    // Check Python setup.py
    const fullPyPath = path.join(rootDir, pythonSetupPath);
    if (fs.existsSync(fullPyPath)) {
      const pyContent = fs.readFileSync(fullPyPath, "utf-8");
      const match = pyContent.match(pyVersionRegex);
      if (match) {
        foundAny = true;
        const pyVer = match[1];
        const okStr = pyVer === baselineVersion ? "[OK]" : "[MISMATCH]";
        if (pyVer !== baselineVersion) hasMismatch = true;
        console.log(`${okStr} ${pythonSetupPath.padEnd(35, " ")} : v${pyVer}`);
      } else {
        console.log(`[WARN] ${pythonSetupPath.padEnd(35, " ")} : no version= line found`);
      }
    }

    if (!foundAny || !baselineVersion) {
      console.error("\n[FAIL] No package versions found. Are you running from the repository root?");
      process.exit(1);
    }

    if (hasMismatch) {
      console.error("\n[FAIL] Package version mismatch detected. Run 'npm run version:sync <version>' to sync.");
      process.exit(1);
    } else {
      console.log(`\n[PASS] All package versions are aligned at v${baselineVersion}.\n`);
      process.exit(0);
    }
  }

  if (!targetVersion) {
    console.error("\n[ERROR] Missing target version argument.");
    console.error("Usage: node scripts/prepare-release.js <version>");
    console.error("       node scripts/prepare-release.js --check\n");
    process.exit(1);
  }

  // Basic semver format validation
  if (!/^\d+\.\d+\.\d+/.test(targetVersion)) {
    console.error(`\n[ERROR] Invalid version format: "${targetVersion}". Expected semver (e.g. 1.2.0).\n`);
    process.exit(1);
  }

  console.log(`Updating all packages to version v${targetVersion}...\n`);

  // Update JSON package versions
  for (const relPath of jsonPackagePaths) {
    const fullPath = path.join(rootDir, relPath);
    if (!fs.existsSync(fullPath)) {
      console.log(`[WARN] ${relPath} not found, skipping.`);
      continue;
    }
    const pkg = readJsonSafe(fullPath);
    if (!pkg) continue;
    pkg.version = targetVersion;
    fs.writeFileSync(fullPath, JSON.stringify(pkg, null, 2) + "\n", "utf-8");
    console.log(`[UPDATED] ${relPath} -> v${targetVersion}`);
  }

  // Update Python setup.py
  const fullPyPath = path.join(rootDir, pythonSetupPath);
  if (fs.existsSync(fullPyPath)) {
    let pyContent = fs.readFileSync(fullPyPath, "utf-8");
    if (pyVersionRegex.test(pyContent)) {
      pyContent = pyContent.replace(pyVersionRegex, `version="${targetVersion}"`);
      fs.writeFileSync(fullPyPath, pyContent, "utf-8");
      console.log(`[UPDATED] ${pythonSetupPath} -> v${targetVersion}`);
    } else {
      console.log(`[WARN] ${pythonSetupPath}: no version= line found, skipping.`);
    }
  }

  console.log(`\n[SUCCESS] All monorepo package versions updated to v${targetVersion}.\n`);
}

run();

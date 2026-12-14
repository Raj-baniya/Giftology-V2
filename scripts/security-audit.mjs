import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_ASSETS_DIR = path.join(DIST_DIR, 'assets');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const FORBIDDEN_SECRET_IDENTIFIERS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'SHIPROCKET_EMAIL',
  'SHIPROCKET_PASSWORD',
  'SHIPROCKET_WEBHOOK_SECRET',
  'WHATSAPP_API_TOKEN',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_WEBHOOK_SECRET',
  'AI_LLM_API_KEY',
  'AI_IMAGE_STUDIO_API_KEY',
];

const FORBIDDEN_STOREFRONT_ADMIN_MARKERS = [
  'AdminOrdersPage',
  'AdminSupportInboxPage',
  'AdminAutomationsPage',
  'AdminAutoListPage',
  'AdminSettingsPage',
  'process-razorpay-refund',
  'adminSupportService',
  'adminIntakeService',
  'Admin Control Center',
];

const STOREFRONT_BOUNDARY_DIRS = ['features', 'app', 'design-system', 'lib'];

const DIST_SCAN_EXTENSIONS = new Set(['.js', '.css', '.html', '.webmanifest']);

const FORBIDDEN_DIST_FILE_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa(?:\.pub)?$/i,
  /service[-_]?account.*\.json$/i,
  /secrets?.*\.json$/i,
];

function walkFiles(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }

  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function toRelPath(absPath) {
  return path.relative(ROOT_DIR, absPath).split(path.sep).join('/');
}

function hasEmbeddedServiceRoleJwt(content) {
  const jwtPattern = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
  const matches = content.match(jwtPattern) ?? [];

  for (const token of matches) {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) {
      continue;
    }
    try {
      const decoded = Buffer.from(parts[1], 'base64url').toString('utf8');
      if (/"role"\s*:\s*"service_role"/i.test(decoded)) {
        return true;
      }
      const parsed = JSON.parse(decoded);
      if (parsed && parsed.role === 'service_role') {
        return true;
      }
    } catch {
      // Not a valid JSON JWT payload; ignore
    }
  }

  // Also flag base64url fragment of `"role":"service_role"` or literal service_role role claim
  if (/"role"\s*:\s*"service_role"/.test(content) || content.includes('c2VydmljZV9yb2xl')) {
    return true;
  }

  return false;
}

function checkGate1DistSecrets() {
  const failures = [];

  if (!fs.existsSync(DIST_DIR)) {
    failures.push('dist/ directory does not exist. Run `npm run build` before running security audit.');
    return { name: 'Gate 1: Zero leaked secrets/service_role in dist/', passed: false, details: failures };
  }

  const distFiles = walkFiles(DIST_DIR);
  let scannedCount = 0;

  for (const filePath of distFiles) {
    const fileName = path.basename(filePath);
    for (const forbiddenFilePattern of FORBIDDEN_DIST_FILE_PATTERNS) {
      if (forbiddenFilePattern.test(fileName)) {
        failures.push(`Forbidden secret-like file found in build output: ${toRelPath(filePath)}`);
      }
    }

    const ext = path.extname(fileName).toLowerCase();
    if (!DIST_SCAN_EXTENSIONS.has(ext)) {
      continue;
    }

    scannedCount += 1;
    const content = fs.readFileSync(filePath, 'utf8');

    for (const secretName of FORBIDDEN_SECRET_IDENTIFIERS) {
      if (content.includes(secretName)) {
        failures.push(`Forbidden secret identifier "${secretName}" found in ${toRelPath(filePath)}`);
      }
    }

    if (hasEmbeddedServiceRoleJwt(content)) {
      failures.push(`Embedded service_role JWT or claim found in ${toRelPath(filePath)}`);
    }
  }

  return {
    name: `Gate 1: Zero leaked secrets/service_role across ${scannedCount} dist/ files`,
    passed: failures.length === 0,
    details: failures,
  };
}

function checkGate2RawSupabaseOutsideServices() {
  const failures = [];
  const rawSupabaseCallRegex = /\bsupabase[A-Za-z0-9_]*\s*\.\s*(from|rpc)\s*\(/g;
  let scannedCount = 0;

  for (const dirName of STOREFRONT_BOUNDARY_DIRS) {
    const targetDir = path.join(SRC_DIR, dirName);
    const files = walkFiles(targetDir).filter((f) => /\.(ts|tsx|js|jsx|mjs)$/.test(f));

    for (const filePath of files) {
      scannedCount += 1;
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/);

      lines.forEach((line, index) => {
        rawSupabaseCallRegex.lastIndex = 0;
        const match = rawSupabaseCallRegex.exec(line);
        if (match) {
          failures.push(`${toRelPath(filePath)}:${index + 1} contains "${match[0]}"`);
        }
      });
    }
  }

  return {
    name: `Gate 2: Zero raw supabase*.from/rpc calls outside src/services/ (${scannedCount} files)`,
    passed: failures.length === 0,
    details: failures,
  };
}

function checkGate3ServicesIndexClean() {
  const failures = [];
  const servicesIndexPath = path.join(SRC_DIR, 'services', 'index.ts');

  if (!fs.existsSync(servicesIndexPath)) {
    failures.push('src/services/index.ts not found.');
    return { name: 'Gate 3: src/services/index.ts excludes admin* services', passed: false, details: failures };
  }

  const content = fs.readFileSync(servicesIndexPath, 'utf8');
  const lines = content.split(/\r?\n/);

  lines.forEach((line, index) => {
    if (/\badmin[A-Za-z0-9_]*\b/i.test(line) || /['"]\.\/admin(?:\/|['"])/i.test(line)) {
      failures.push(`src/services/index.ts:${index + 1} references admin module/symbol: ${line.trim()}`);
    }
  });

  return {
    name: 'Gate 3: src/services/index.ts does not import or export any admin* service',
    passed: failures.length === 0,
    details: failures,
  };
}

function findStorefrontChunksToAudit() {
  if (!fs.existsSync(DIST_ASSETS_DIR)) {
    return { entryChunks: [], storefrontFeatureChunks: [], missing: true };
  }

  const assetFiles = fs.readdirSync(DIST_ASSETS_DIR);
  const indexChunks = assetFiles
    .filter((file) => /^index-.*\.js$/i.test(file))
    .map((file) => {
      const fullPath = path.join(DIST_ASSETS_DIR, file);
      return { file, fullPath, size: fs.statSync(fullPath).size };
    })
    .sort((a, b) => b.size - a.size);

  const selectedEntryPaths = new Set();

  // Check dist/index.html module entry script & modulepreload vendor chunks
  const distIndexHtmlPath = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(distIndexHtmlPath)) {
    const html = fs.readFileSync(distIndexHtmlPath, 'utf8');
    const scriptMatches = html.matchAll(/(?:src|href)=["']\/?assets\/([^"']+\.js)["']/g);
    for (const match of scriptMatches) {
      if (match[1]) {
        const candidate = path.join(DIST_ASSETS_DIR, match[1]);
        if (fs.existsSync(candidate)) {
          selectedEntryPaths.add(candidate);
        }
      }
    }
  }

  // Fallback to largest index-*.js chunk only if dist/index.html didn't list one
  if (selectedEntryPaths.size === 0 && indexChunks[0]) {
    selectedEntryPaths.add(indexChunks[0].fullPath);
  }

  // Also audit primary non-admin storefront route/drawer chunks
  const storefrontPrefixes = [
    'home-',
    'catalog-',
    'cart-checkout-',
    'CartDrawer-',
    'SupportDrawer-',
    'gift-finder-',
    'hampers-',
    'unwrap-',
    'claims-',
    'account-',
    'play-',
  ];

  const storefrontFeatureChunks = assetFiles
    .filter(
      (file) =>
        file.endsWith('.js') &&
        storefrontPrefixes.some((prefix) => file.startsWith(prefix))
    )
    .map((file) => path.join(DIST_ASSETS_DIR, file));

  return {
    entryChunks: Array.from(selectedEntryPaths),
    storefrontFeatureChunks,
    missing: false,
  };
}

function checkGate4StorefrontBundleIsolation() {
  const failures = [];

  if (!fs.existsSync(DIST_ASSETS_DIR)) {
    failures.push('dist/assets/ does not exist. Run `npm run build` before running security audit.');
    return { name: 'Gate 4: Zero admin/studio leakage in storefront bundle', passed: false, details: failures };
  }

  // Verify dist/assets/ has no accidental .env or secret files
  const allAssetFiles = walkFiles(DIST_ASSETS_DIR);
  for (const assetPath of allAssetFiles) {
    const baseName = path.basename(assetPath);
    for (const pattern of FORBIDDEN_DIST_FILE_PATTERNS) {
      if (pattern.test(baseName)) {
        failures.push(`Forbidden file found in dist/assets/: ${toRelPath(assetPath)}`);
      }
    }
  }

  const { entryChunks, storefrontFeatureChunks } = findStorefrontChunksToAudit();
  if (entryChunks.length === 0) {
    failures.push('No storefront entry bundle (dist/assets/index-*.js) found.');
    return { name: 'Gate 4: Zero admin/studio leakage in storefront bundle', passed: false, details: failures };
  }

  const chunksToScan = Array.from(new Set([...entryChunks, ...storefrontFeatureChunks]));
  for (const chunkPath of chunksToScan) {
    const content = fs.readFileSync(chunkPath, 'utf8');
    for (const marker of FORBIDDEN_STOREFRONT_ADMIN_MARKERS) {
      if (content.includes(marker)) {
        failures.push(`Admin/Studio marker "${marker}" leaked into storefront chunk ${toRelPath(chunkPath)}`);
      }
    }
  }

  return {
    name: `Gate 4: Zero admin/studio leakage across ${chunksToScan.length} storefront bundle chunk(s)`,
    passed: failures.length === 0,
    details: failures,
  };
}

function main() {
  const results = [
    checkGate1DistSecrets(),
    checkGate2RawSupabaseOutsideServices(),
    checkGate3ServicesIndexClean(),
    checkGate4StorefrontBundleIsolation(),
  ];

  console.log('\n=== Giftology 2.0 Security Audit ===');
  let allPassed = true;

  for (const result of results) {
    const badge = result.passed ? 'PASS' : 'FAIL';
    console.log(`[${badge}] ${result.name}`);
    if (!result.passed) {
      allPassed = false;
      for (const detail of result.details) {
        console.error(`       - ${detail}`);
      }
    }
  }

  console.log(`\nOverall: ${allPassed ? 'PASSED' : 'FAILED'}\n`);
  process.exit(allPassed ? 0 : 1);
}

main();

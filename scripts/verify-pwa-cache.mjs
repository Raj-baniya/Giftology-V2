import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const MANIFEST_PATH = path.join(DIST_DIR, 'manifest.webmanifest');
const SW_PATH = path.join(DIST_DIR, 'sw.js');

const MANDATORY_NETWORK_ONLY_BOUNDARIES = [
  {
    token: '/auth/',
    sampleUrls: ['https://example.supabase.co/auth/v1/token'],
  },
  {
    token: 'orders',
    sampleUrls: ['https://example.supabase.co/rest/v1/orders?select=*'],
  },
  {
    token: 'carts',
    sampleUrls: ['https://example.supabase.co/rest/v1/carts?select=*'],
  },
  {
    token: 'profiles',
    sampleUrls: ['https://example.supabase.co/rest/v1/profiles?select=*'],
  },
  {
    token: 'gift_personalizations',
    sampleUrls: ['https://example.supabase.co/rest/v1/gift_personalizations?select=*'],
  },
  {
    token: 'support_',
    sampleUrls: ['https://example.supabase.co/rest/v1/support_tickets?select=*'],
  },
  {
    token: '/functions/v1/',
    sampleUrls: ['https://example.supabase.co/functions/v1/create-razorpay-order'],
  },
  {
    token: 'razorpay',
    sampleUrls: [
      'https://checkout.razorpay.com/v1/checkout.js',
      'https://api.razorpay.com/v1/orders',
    ],
  },
  {
    token: '/admin/',
    sampleUrls: ['https://giftology.store/admin/', 'https://giftology.store/admin/orders'],
  },
];

function checkManifest() {
  const failures = [];

  if (!fs.existsSync(MANIFEST_PATH)) {
    failures.push('dist/manifest.webmanifest is missing. Ensure vite-plugin-pwa is configured and run `npm run build`.');
    return { name: 'PWA Gate 1: Manifest & Maskable Icons', passed: false, details: failures };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch (err) {
    failures.push(`Failed to parse dist/manifest.webmanifest as JSON: ${err instanceof Error ? err.message : String(err)}`);
    return { name: 'PWA Gate 1: Manifest & Maskable Icons', passed: false, details: failures };
  }

  if (manifest.background_color !== '#FAF8F5') {
    failures.push(`Expected background_color === '#FAF8F5', got '${String(manifest.background_color)}'`);
  }

  if (manifest.theme_color !== '#B45B3E') {
    failures.push(`Expected theme_color === '#B45B3E', got '${String(manifest.theme_color)}'`);
  }

  if (manifest.display !== 'standalone') {
    failures.push(`Expected display === 'standalone', got '${String(manifest.display)}'`);
  }

  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  for (const requiredSize of ['192x192', '512x512']) {
    const matchingIcon = icons.find((icon) => {
      if (!icon || typeof icon !== 'object') {
        return false;
      }
      const sizes = typeof icon.sizes === 'string' ? icon.sizes.split(/\s+/) : [];
      const purposes = typeof icon.purpose === 'string' ? icon.purpose.split(/\s+/) : [];
      const src = typeof icon.src === 'string' ? icon.src : '';
      const isPng = icon.type === 'image/png' || src.toLowerCase().endsWith('.png');
      return sizes.includes(requiredSize) && purposes.includes('maskable') && isPng;
    });

    if (!matchingIcon) {
      failures.push(`Manifest missing ${requiredSize} PNG icon with purpose 'maskable'.`);
      continue;
    }

    const relativeSrc = String(matchingIcon.src).replace(/^\/+/, '');
    const resolvedIconPath = path.resolve(DIST_DIR, relativeSrc);
    const expectedIconsRoot = path.resolve(DIST_DIR, 'icons') + path.sep;

    if (!resolvedIconPath.startsWith(expectedIconsRoot)) {
      failures.push(`Icon '${matchingIcon.src}' for ${requiredSize} is not located under dist/icons/.`);
      continue;
    }

    if (!fs.existsSync(resolvedIconPath)) {
      failures.push(`Icon file missing on disk: dist/${relativeSrc}`);
      continue;
    }

    const stat = fs.statSync(resolvedIconPath);
    if (stat.size === 0) {
      failures.push(`Icon file is empty (0 bytes): dist/${relativeSrc}`);
    }
  }

  return {
    name: 'PWA Gate 1: dist/manifest.webmanifest tokens & 192x192/512x512 maskable PNG icons',
    passed: failures.length === 0,
    details: failures,
  };
}

/**
 * Extracts top-level arguments of every `registerRoute(...)` invocation in sw.js,
 * respecting strings, template literals, and regex literals.
 */
function extractRegisterRouteCalls(source) {
  const calls = [];
  const token = 'registerRoute(';
  let searchFrom = 0;

  while (searchFrom < source.length) {
    const startIdx = source.indexOf(token, searchFrom);
    if (startIdx === -1) {
      break;
    }

    let i = startIdx + token.length;
    let depth = 1;
    let inQuote = null;
    let inRegex = false;
    let escaped = false;
    const args = [];
    let currentArgStart = i;

    for (; i < source.length && depth > 0; i += 1) {
      const ch = source[i];
      const prevNonSpace = (() => {
        for (let k = i - 1; k >= 0; k -= 1) {
          if (!/\s/.test(source[k])) {
            return source[k];
          }
        }
        return '';
      })();

      if (escaped) {
        escaped = false;
        continue;
      }

      if (inQuote) {
        if (ch === '\\') {
          escaped = true;
        } else if (ch === inQuote) {
          inQuote = null;
        }
        continue;
      }

      if (inRegex) {
        if (ch === '\\') {
          escaped = true;
        } else if (ch === '/') {
          inRegex = false;
        }
        continue;
      }

      if (ch === '\'' || ch === '"' || ch === '`') {
        inQuote = ch;
        continue;
      }

      if (ch === '/' && '(=,:[!&|?{};\n'.includes(prevNonSpace)) {
        inRegex = true;
        continue;
      }

      if (ch === '(' || ch === '[' || ch === '{') {
        depth += 1;
      } else if (ch === ')' || ch === ']' || ch === '}') {
        depth -= 1;
        if (depth === 0) {
          args.push(source.slice(currentArgStart, i).trim());
        }
      } else if (ch === ',' && depth === 1) {
        args.push(source.slice(currentArgStart, i).trim());
        currentArgStart = i + 1;
      }
    }

    if (args.length >= 2) {
      calls.push({
        matcher: args[0],
        strategy: args[1],
      });
    }

    searchFrom = i;
  }

  return calls;
}

function normalizeMatcher(matcherText) {
  return matcherText.replace(/\\\//g, '/');
}

function tryCompileMatcherRegex(matcherText) {
  const trimmed = matcherText.trim();

  // Regex literal: /pattern/flags
  const literalMatch = /^\/((?:\\.|[^/])+)\/([gimsuy]*)$/.exec(trimmed);
  if (literalMatch && literalMatch[1]) {
    try {
      return new RegExp(literalMatch[1], literalMatch[2] ?? '');
    } catch {
      return null;
    }
  }

  // new RegExp("pattern", "flags")
  const ctorMatch = /^new\s+RegExp\(\s*(['"`])((?:\\.|(?!\1).)*)\1(?:\s*,\s*(['"`])([gimsuy]*)\3)?\s*\)$/.exec(trimmed);
  if (ctorMatch && ctorMatch[2]) {
    try {
      const unescaped = ctorMatch[2].replace(/\\\\/g, '\\');
      return new RegExp(unescaped, ctorMatch[4] ?? '');
    } catch {
      return null;
    }
  }

  return null;
}

function matcherCoversBoundary(route, boundary) {
  const normalized = normalizeMatcher(route.matcher);
  if (normalized.includes(boundary.token)) {
    return true;
  }

  const compiled = tryCompileMatcherRegex(route.matcher);
  if (!compiled) {
    return false;
  }

  return boundary.sampleUrls.some((sampleUrl) => compiled.test(sampleUrl));
}

function classifyStrategy(strategyText) {
  if (/\bNetworkOnly\b/.test(strategyText)) return 'NetworkOnly';
  if (/\bCacheFirst\b/.test(strategyText)) return 'CacheFirst';
  if (/\bStaleWhileRevalidate\b/.test(strategyText)) return 'StaleWhileRevalidate';
  if (/\bNetworkFirst\b/.test(strategyText)) return 'NetworkFirst';
  return 'Unknown';
}

function checkServiceWorkerCacheBoundaries() {
  const failures = [];

  if (!fs.existsSync(SW_PATH)) {
    failures.push('dist/sw.js is missing. Ensure vite-plugin-pwa is configured and run `npm run build`.');
    return { name: 'PWA Gate 2: Service Worker NetworkOnly & Zero Forbidden Caching', passed: false, details: failures };
  }

  const swContent = fs.readFileSync(SW_PATH, 'utf8');
  const routes = extractRegisterRouteCalls(swContent);

  if (routes.length === 0) {
    failures.push('No Workbox registerRoute(...) registrations detected in dist/sw.js.');
    return { name: 'PWA Gate 2: Service Worker NetworkOnly & Zero Forbidden Caching', passed: false, details: failures };
  }

  const networkOnlyRoutes = routes.filter(
    (r) => classifyStrategy(r.strategy) === 'NetworkOnly'
  );

  for (const boundary of MANDATORY_NETWORK_ONLY_BOUNDARIES) {
    const isCoveredByNetworkOnly = networkOnlyRoutes.some((route) =>
      matcherCoversBoundary(route, boundary)
    );
    if (!isCoveredByNetworkOnly) {
      failures.push(`Mandatory NetworkOnly boundary missing from dist/sw.js: "${boundary.token}"`);
    }
  }

  const forbiddenCacheRoutes = routes.filter((r) => {
    const kind = classifyStrategy(r.strategy);
    return kind === 'CacheFirst' || kind === 'StaleWhileRevalidate';
  });

  for (const route of forbiddenCacheRoutes) {
    const kind = classifyStrategy(route.strategy);
    for (const boundary of MANDATORY_NETWORK_ONLY_BOUNDARIES) {
      if (matcherCoversBoundary(route, boundary)) {
        failures.push(
          `Forbidden boundary "${boundary.token}" registered under ${kind} in dist/sw.js (matcher: ${route.matcher})`
        );
      }
    }
  }

  return {
    name: `PWA Gate 2: dist/sw.js NetworkOnly coverage (${routes.length} routes inspected)`,
    passed: failures.length === 0,
    details: failures,
  };
}

function main() {
  const results = [
    checkManifest(),
    checkServiceWorkerCacheBoundaries(),
  ];

  console.log('\n=== Giftology 2.0 PWA & Cache Boundary Verification ===');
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

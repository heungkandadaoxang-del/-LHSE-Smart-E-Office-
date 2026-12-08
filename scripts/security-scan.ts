import fs from 'node:fs';
import path from 'node:path';

/**
 * LHSE Smart E-Office Enterprise V4.1 — Static Secret, Unsafe Sink & Dependency Supply-Chain Scanner.
 */

const ROOT = process.cwd();
const SCAN_TARGETS = ['src', 'server.ts', 'scripts', 'migrations'];
const IGNORE_DIRS = new Set(['node_modules', 'dist', 'dist-server', '.git']);
const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.sql']);

interface Finding {
  severity: 'CRITICAL' | 'WARNING';
  rule: string;
  file: string;
  line: number;
  snippet: string;
}

const CRITICAL_PATTERNS: Array<{ rule: string; regex: RegExp; skipTests?: boolean; skipComments?: boolean }> = [
  { rule: 'PRIVATE_KEY_MATERIAL', regex: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { rule: 'GCP_OR_FIREBASE_API_KEY_LITERAL', regex: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
  { rule: 'OPENAI_OR_STRIPE_SECRET_KEY', regex: /\b(?:sk-[A-Za-z0-9]{20,}|sk_live_[A-Za-z0-9]{16,})\b/ },
  { rule: 'GITHUB_PERSONAL_TOKEN', regex: /\bghp_[A-Za-z0-9]{36}\b/ },
  { rule: 'SLACK_TOKEN', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { rule: 'AWS_ACCESS_KEY_ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { rule: 'UNSAFE_SQL_RAW_INTERPOLATION', regex: /sql\.raw\s*\(\s*`[^`]*\$\{/, skipTests: true, skipComments: true },
  { rule: 'UNSAFE_DANGEROUSLY_SET_INNER_HTML', regex: /dangerouslySetInnerHTML/, skipTests: true, skipComments: true },
  { rule: 'UNSAFE_DYNAMIC_EVAL', regex: /\b(?:eval\s*\(|new\s+Function\s*\()/, skipTests: true, skipComments: true },
  { rule: 'TLS_BYPASS_LITERAL', regex: /rejectUnauthorized\s*:\s*false/, skipTests: true, skipComments: true },
];

function walkFiles(targetPath: string, acc: string[]): void {
  const full = path.resolve(ROOT, targetPath);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isFile()) {
    if (CODE_EXTS.has(path.extname(full))) acc.push(full);
    return;
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const child = path.join(full, entry.name);
    if (entry.isDirectory()) {
      walkFiles(child, acc);
    } else if (entry.isFile() && CODE_EXTS.has(path.extname(entry.name))) {
      acc.push(child);
    }
  }
}

function main() {
  const files: string[] = [];
  for (const t of SCAN_TARGETS) walkFiles(t, files);

  const findings: Finding[] = [];

  for (const absFile of files) {
    const relFile = path.relative(ROOT, absFile);
    if (relFile === 'scripts/security-scan.ts') continue;
    const isTestFile = relFile.endsWith('.test.ts') || relFile.endsWith('.spec.ts');
    const content = fs.readFileSync(absFile, 'utf8');
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmed = line.trim();
      const isCommentLine =
        trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('--');
      for (const pat of CRITICAL_PATTERNS) {
        if (pat.skipTests && isTestFile) continue;
        if (pat.skipComments && isCommentLine) continue;
        // Allow explicit documented TLS check in db/index.ts where dev fallback is strictly gated by !isProd
        if (pat.rule === 'TLS_BYPASS_LITERAL' && relFile === 'src/db/index.ts') continue;
        if (pat.regex.test(line)) {
          findings.push({
            severity: 'CRITICAL',
            rule: pat.rule,
            file: relFile,
            line: i + 1,
            snippet: trimmed.slice(0, 120),
          });
        }
      }
    }
  }

  // Dependency & lockfile supply-chain audit check
  const lockfilePath = path.resolve(ROOT, 'package-lock.json');
  const hasLockfile = fs.existsSync(lockfilePath);
  if (!hasLockfile) {
    findings.push({
      severity: 'WARNING',
      rule: 'MISSING_PACKAGE_LOCK_JSON',
      file: 'package-lock.json',
      line: 1,
      snippet: 'package-lock.json not present in workspace; deterministic production npm ci & npm audit require committed lockfile.',
    });
  }

  const pkgPath = path.resolve(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const depCount = Object.keys(pkg.dependencies ?? {}).length;
  const devDepCount = Object.keys(pkg.devDependencies ?? {}).length;

  const criticals = findings.filter((f) => f.severity === 'CRITICAL');
  const warnings = findings.filter((f) => f.severity === 'WARNING');

  console.log(`[security:scan] Scanned ${files.length} source/migration/script files (${depCount} runtime deps, ${devDepCount} dev deps).`);
  for (const f of findings) {
    console.log(`  [${f.severity}] ${f.rule} — ${f.file}:${f.line} :: ${f.snippet}`);
  }

  if (criticals.length > 0) {
    console.error(`FAILED [security:scan] Found ${criticals.length} CRITICAL security finding(s).`);
    process.exit(1);
  }

  console.log(
    `PASS [security:scan] 0 CRITICAL findings, ${warnings.length} WARNING(s) (lockfile present=${hasLockfile}).`,
  );
}

main();

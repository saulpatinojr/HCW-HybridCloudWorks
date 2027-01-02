/**
 * Generate curated Agent Pack catalog and per-pack preview JSON files from
 * the local Proj-Agent_Packs checkout (or AGENT_PACKS_DIR).
 *
 * Each full pack contains 70-90+ files (including tests, compatibility tables,
 * and icon catalogs). To keep the browser file explorer focused and fast, this
 * script curates ~6-10 high-signal files per pack:
 *   - INSTALL-PROMPT.md (generated quick-start install guide)
 *   - apm.yml (package manifest)
 *   - .apm/agents/*.agent.md (up to 3)
 *   - .apm/instructions/*.instructions.md (up to 2)
 *   - .apm/skills/<name>/SKILL.md (up to 4 core skills)
 *   - .apm/prompts/*.prompt.md (up to 1 featured prompt)
 *
 * Usage:
 *   node scripts/build-agent-packs.mjs
 *   AGENT_PACKS_DIR=/path/to/Proj-Agent_Packs node scripts/build-agent-packs.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = fileURLToPath(new URL('.', import.meta.url));
const FRONTEND_DIR = resolve(SCRIPT_DIR, '..');
const SOURCE_DIR =
  process.env.AGENT_PACKS_DIR || 'C:\\Users\\Public\\Documents\\Workspace\\Proj-Agent_Packs';
const OUT_DIR = join(FRONTEND_DIR, 'src', 'data', 'agent-packs');
const PACKS_OUT_DIR = join(OUT_DIR, 'packs');

const GITHUB_REPO = 'hybridcloudworks/Proj-AgentPacks';
const GITHUB_BASE_URL = `https://github.com/${GITHUB_REPO}`;

/** Shared diagram skills shipped across several cloud packs; deprioritized on non-designer packs. */
const SHARED_DIAGRAM_SKILLS = new Set([
  'drawio-core-generation',
  'drawio-layout-and-composition',
  'drawio-render-export-and-review',
  'drawio-visual-quality-and-preservation',
  'drawio-xml-authoring',
  'diagram-validation-and-evidence',
]);

/** Pack category definitions in display order. */
export const CATEGORIES = [
  {
    id: 'cloud-architecture',
    label: 'Cloud architecture and design',
    description: 'Architecture, landing zones, Well-Architected reviews and cloud diagrams.',
  },
  {
    id: 'infrastructure-platform',
    label: 'Infrastructure and platform',
    description: 'Terraform, Ansible, Docker, GitHub Actions and edge infrastructure.',
  },
  {
    id: 'security-review-finops',
    label: 'Security, review and FinOps',
    description: 'Security posture, pull-request review, pre-deployment checks and cloud cost.',
  },
  {
    id: 'software-engineering',
    label: 'Software engineering',
    description: 'Python, TypeScript, Apple platforms and AI-assisted delivery workflows.',
  },
  {
    id: 'knowledge-and-content',
    label: 'Docs, training and content',
    description: 'Technical documentation, courseware, knowledge bases and publishing.',
  },
];

const PACK_META = {
  'azure-cloud-architect-pack': { category: 'cloud-architecture', provider: 'azure' },
  'azure-expert-designer-pack': { category: 'cloud-architecture', provider: 'azure' },
  'aws-cloud-architect-pack': { category: 'cloud-architecture', provider: 'aws' },
  'aws-expert-designer-pack': { category: 'cloud-architecture', provider: 'aws' },
  'google-cloud-architect-pack': { category: 'cloud-architecture', provider: 'gcp' },
  'google-cloud-expert-designer-pack': { category: 'cloud-architecture', provider: 'gcp' },
  'architecture-drift-guardian-pack': { category: 'cloud-architecture', provider: null },

  'terraform-expert-engineer-pack': { category: 'infrastructure-platform', provider: 'terraform' },
  'ansible-expert-engineer-pack': { category: 'infrastructure-platform', provider: 'ansible' },
  'docker-senior-engineer-pack': { category: 'infrastructure-platform', provider: 'docker' },
  'github-expert-engineer-pack': { category: 'infrastructure-platform', provider: 'github' },
  'cloudflare-subject-matter-expert-pack': { category: 'infrastructure-platform', provider: null },

  'cloud-cybersecurity-engineer-pack': { category: 'security-review-finops', provider: null },
  'infrastructure-pr-reviewer-pack': { category: 'security-review-finops', provider: null },
  'cloud-prepress-reviewer-pack': { category: 'security-review-finops', provider: null },
  'finops-professional-practitioner-pack': { category: 'security-review-finops', provider: 'finops' },

  'python-distinguished-engineer-pack': { category: 'software-engineering', provider: null },
  'typescript-distinguished-engineer-pack': { category: 'software-engineering', provider: null },
  'apple-code-reviewer-pack': { category: 'software-engineering', provider: null },
  'hypervelocity-engineer-pack': { category: 'software-engineering', provider: 'github' },

  'cloud-documentation-archivist-pack': { category: 'knowledge-and-content', provider: null },
  'technical-content-producer-pack': { category: 'knowledge-and-content', provider: null },
  'microsoft-certified-trainer-pack': { category: 'knowledge-and-content', provider: 'azure' },
  'notion-subject-matter-expert-pack': { category: 'knowledge-and-content', provider: null },
  'icm-knowledge-architect-pack': { category: 'knowledge-and-content', provider: null },
};

const TITLE_ACRONYMS = new Map([
  ['aws', 'AWS'],
  ['gcp', 'GCP'],
  ['pr', 'PR'],
  ['icm', 'IcM'],
  ['finops', 'FinOps'],
  ['github', 'GitHub'],
  ['cloudflare', 'Cloudflare'],
  ['typescript', 'TypeScript'],
]);

function humanizeSlug(slug) {
  return slug
    .replace(/-pack$/, '')
    .split('-')
    .map((word) => TITLE_ACRONYMS.get(word) || word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function parseSimpleYaml(text) {
  const result = { targets: [], keywords: [] };
  const lines = text.split(/\r?\n/);
  let currentList = null;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;

    if (currentList && /^\s+-\s+(.+)$/.test(line)) {
      const value = line.replace(/^\s+-\s+/, '').trim().replace(/^['"]|['"]$/g, '');
      result[currentList].push(value);
      continue;
    }

    currentList = null;
    const match = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    const [, key, rawVal] = match;
    const val = rawVal.trim();

    if (val === '') {
      if (key === 'targets' || key === 'keywords') {
        currentList = key;
      }
      continue;
    }

    if (val.startsWith('[') && val.endsWith(']')) {
      result[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      result[key] = val.replace(/^['"]|['"]$/g, '');
    }
  }
  return result;
}

function parseRootReleaseTags(rootApmPath) {
  const tags = new Map();
  if (!existsSync(rootApmPath)) return tags;
  const text = readFileSync(rootApmPath, 'utf8');
  for (const match of text.matchAll(/Proj-AgentPacks\/([a-z0-9-]+-pack)#([a-z0-9.-]+)/gi)) {
    tags.set(match[1], match[2]);
  }
  return tags;
}

function isDir(fullPath) {
  try {
    return statSync(fullPath).isDirectory();
  } catch {
    return false;
  }
}

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (isDir(full)) {
      if (name === 'dist' || name === '__pycache__' || name === 'node_modules') {
        continue;
      }
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function extractFrontmatterDescription(markdown) {
  const fm = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fm) {
    const descMatch = fm[1].match(/^description:\s*["']?(.+?)["']?\s*$/m);
    if (descMatch) return descMatch[1].trim();
  }
  const headingOrPara = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('|'));
  return headingOrPara ? headingOrPara.slice(0, 140) : '';
}

function formatSizeKb(bytes) {
  if (bytes < 1024) return '1 KB';
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function detectLanguage(relPath) {
  if (relPath.endsWith('.md')) return 'markdown';
  if (relPath.endsWith('.yml') || relPath.endsWith('.yaml')) return 'yaml';
  if (relPath.endsWith('.py')) return 'python';
  if (relPath.endsWith('.json')) return 'json';
  if (relPath.endsWith('.sh')) return 'bash';
  return 'text';
}

function makeFileEntry(relPath, content, summary, folder) {
  const normalized = content.replace(/\r\n/g, '\n');
  const bytes = Buffer.byteLength(normalized, 'utf8');
  const lines = normalized.split('\n').length;
  return {
    path: relPath,
    name: basename(relPath),
    folder,
    language: detectLanguage(relPath),
    sizeBytes: bytes,
    sizeLabel: formatSizeKb(bytes),
    lines,
    summary,
    content: normalized,
  };
}

function buildInstallPrompt({ title, slug, version, tag, description, targets, counts, githubUrl }) {
  const installCmd = `apm install ${GITHUB_REPO}/${slug}#${tag}`;
  const globalCmd = `apm install -g ${GITHUB_REPO}/${slug}#${tag}`;
  const targetList = targets.length > 0 ? targets.join(', ') : 'copilot, claude, codex, gemini';

  return [
    `# Install ${title}`,
    '',
    description,
    '',
    '## Quick install with APM',
    '',
    'Install this pack into the current repository:',
    '',
    '```bash',
    installCmd,
    '```',
    '',
    'Or install it into your user profile so it is available across every repository:',
    '',
    '```bash',
    globalCmd,
    '```',
    '',
    '## What is in this pack',
    '',
    `- **Version:** \`${version}\` (release tag \`${tag}\`)`,
    `- **Agents:** ${counts.agents}`,
    `- **Skills:** ${counts.skills}`,
    `- **Instructions:** ${counts.instructions}`,
    `- **Prompts:** ${counts.prompts}`,
    `- **Supported targets:** ${targetList}`,
    '',
    '## Source and full release',
    '',
    `This preview shows a curated subset of the ${counts.totalFiles} files in the complete pack (omitting internal test suites, compatibility matrices and helper catalogs).`,
    '',
    `- Full pack source: ${githubUrl}`,
    `- Release archive: ${GITHUB_BASE_URL}/releases/tag/${tag}`,
    '',
  ].join('\n');
}

function buildPack(packDirName, releaseTags) {
  const packRoot = join(SOURCE_DIR, packDirName);
  const apmPath = join(packRoot, 'apm.yml');
  if (!existsSync(apmPath)) return null;

  const apmRaw = readFileSync(apmPath, 'utf8');
  const apm = parseSimpleYaml(apmRaw);
  const allFiles = walkFiles(packRoot);
  const relFiles = allFiles.map((f) => relative(packRoot, f).replace(/\\/g, '/')).sort();

  const agentFiles = relFiles.filter((f) => f.startsWith('.apm/agents/') && f.endsWith('.agent.md'));
  const instructionFiles = relFiles.filter(
    (f) => f.startsWith('.apm/instructions/') && f.endsWith('.instructions.md')
  );
  const promptFiles = relFiles.filter(
    (f) => f.startsWith('.apm/prompts/') && f.endsWith('.prompt.md')
  );
  const skillFiles = relFiles.filter((f) => /^\.apm\/skills\/[^/]+\/SKILL\.md$/.test(f));

  const isDesignerPack =
    packDirName.includes('designer') || packDirName.includes('drift-guardian');

  const prioritizedSkills = [
    ...skillFiles.filter((f) => {
      const skillName = f.split('/')[2];
      return isDesignerPack || !SHARED_DIAGRAM_SKILLS.has(skillName);
    }),
    ...skillFiles.filter((f) => {
      const skillName = f.split('/')[2];
      return !isDesignerPack && SHARED_DIAGRAM_SKILLS.has(skillName);
    }),
  ];

  const version = apm.version || '1.0.0';
  const baseName = apm.name || packDirName.replace(/-pack$/, '');
  const tag = releaseTags.get(packDirName) || `${baseName}-v${version}`;
  const title = humanizeSlug(packDirName);
  const description = apm.description || `${title} specialist agent pack.`;
  const meta = PACK_META[packDirName] || { category: 'software-engineering', provider: null };
  const githubUrl = `${GITHUB_BASE_URL}/tree/main/${packDirName}`;
  const releaseUrl = `${GITHUB_BASE_URL}/releases/tag/${tag}`;
  const apmInstall = `apm install ${GITHUB_REPO}/${packDirName}#${tag}`;

  const counts = {
    totalFiles: relFiles.length,
    agents: agentFiles.length,
    skills: skillFiles.length,
    instructions: instructionFiles.length,
    prompts: promptFiles.length,
  };

  const curatedFiles = [];

  // 1. Generated Quick Start / Install prompt
  const installMd = buildInstallPrompt({
    title,
    slug: packDirName,
    version,
    tag,
    description,
    targets: apm.targets || [],
    counts,
    githubUrl,
  });
  curatedFiles.push(
    makeFileEntry(
      'INSTALL.md',
      installMd,
      'Quick-start guide with the APM install command and pack overview.',
      ''
    )
  );

  // 2. Real apm.yml manifest
  curatedFiles.push(
    makeFileEntry('apm.yml', apmRaw, 'Package metadata, version, and supported AI targets.', '')
  );

  // 3. Up to 3 agents
  for (const relPath of agentFiles.slice(0, 3)) {
    const content = readFileSync(join(packRoot, relPath), 'utf8');
    const summary =
      extractFrontmatterDescription(content) || 'Specialist agent role definition and workflow.';
    curatedFiles.push(makeFileEntry(relPath.replace(/^\.apm\//, ''), content, summary, 'agents'));
  }

  // 4. Up to 2 instructions
  for (const relPath of instructionFiles.slice(0, 2)) {
    const content = readFileSync(join(packRoot, relPath), 'utf8');
    const summary =
      extractFrontmatterDescription(content) || 'Operating contract and guardrails for the pack.';
    curatedFiles.push(
      makeFileEntry(relPath.replace(/^\.apm\//, ''), content, summary, 'instructions')
    );
  }

  // 5. Up to 4 core skills
  for (const relPath of prioritizedSkills.slice(0, 4)) {
    const content = readFileSync(join(packRoot, relPath), 'utf8');
    const summary =
      extractFrontmatterDescription(content) || 'Focused domain skill loaded on demand.';
    curatedFiles.push(makeFileEntry(relPath.replace(/^\.apm\//, ''), content, summary, 'skills'));
  }

  // 6. Up to 1 featured prompt
  for (const relPath of promptFiles.slice(0, 1)) {
    const content = readFileSync(join(packRoot, relPath), 'utf8');
    const summary = extractFrontmatterDescription(content) || 'Reusable starter prompt.';
    curatedFiles.push(makeFileEntry(relPath.replace(/^\.apm\//, ''), content, summary, 'prompts'));
  }

  const realShownCount = curatedFiles.length - 1; // exclude generated INSTALL.md
  const omittedFiles = Math.max(0, relFiles.length - realShownCount);

  const summary = {
    id: packDirName,
    slug: packDirName,
    name: baseName,
    title,
    version,
    tag,
    description,
    category: meta.category,
    provider: meta.provider,
    targets: apm.targets || [],
    keywords: apm.keywords || [],
    counts,
    curatedFileCount: curatedFiles.length,
    omittedFiles,
    apmInstall,
    githubUrl,
    releaseUrl,
    installPath: `~/.apm/packs/${packDirName}`,
  };

  return {
    summary,
    detail: {
      ...summary,
      allSkillNames: skillFiles.map((f) => f.split('/')[2]),
      files: curatedFiles,
    },
  };
}

function main() {
  if (!existsSync(SOURCE_DIR)) {
    console.error(`Agent packs source directory not found: ${SOURCE_DIR}`);
    process.exit(1);
  }

  mkdirSync(PACKS_OUT_DIR, { recursive: true });
  const releaseTags = parseRootReleaseTags(join(SOURCE_DIR, 'apm.yml'));

  const packDirs = readdirSync(SOURCE_DIR)
    .filter((name) => name.endsWith('-pack') && isDir(join(SOURCE_DIR, name)))
    .sort();

  const summaries = [];
  for (const dirName of packDirs) {
    const built = buildPack(dirName, releaseTags);
    if (!built) continue;
    summaries.push(built.summary);
    writeFileSync(
      join(PACKS_OUT_DIR, `${built.summary.slug}.json`),
      `${JSON.stringify(built.detail, null, 2)}\n`,
      'utf8'
    );
  }

  const catalog = {
    repository: GITHUB_REPO,
    repositoryUrl: GITHUB_BASE_URL,
    packCount: summaries.length,
    categories: CATEGORIES,
    packs: summaries,
  };

  writeFileSync(join(OUT_DIR, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`Generated ${summaries.length} agent packs in ${OUT_DIR}`);
}

main();

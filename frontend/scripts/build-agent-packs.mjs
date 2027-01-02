/**
 * Generate curated Agent Pack catalog and per-pack preview JSON files from
 * the local Proj-Agent_Packs checkout (or AGENT_PACKS_DIR).
 *
 * Each full pack contains 70-90+ files (including tests, compatibility tables,
 * and icon catalogs). To keep the browser file explorer focused and fast, this
 * script curates ~6-10 high-signal files per pack:
 *   - INSTALL.md (generated quick-start install guide)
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
import { basename, extname, join, relative, resolve } from 'node:path';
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

const EXT_TO_LANGUAGE = {
  '.md': 'markdown',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.py': 'python',
  '.json': 'json',
  '.sh': 'bash',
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

/** Pack category definitions in display order. */
export const CATEGORIES = [
  {
    id: 'cloud-architecture',
    label: 'Cloud architecture and design',
    description: 'Architecture, landing zones, Well-Architected reviews and cloud diagrams.',
    packs: [
      ['azure-cloud-architect-pack', 'azure'],
      ['azure-expert-designer-pack', 'azure'],
      ['aws-cloud-architect-pack', 'aws'],
      ['aws-expert-designer-pack', 'aws'],
      ['google-cloud-architect-pack', 'gcp'],
      ['google-cloud-expert-designer-pack', 'gcp'],
      ['architecture-drift-guardian-pack', null],
    ],
  },
  {
    id: 'infrastructure-platform',
    label: 'Infrastructure and platform',
    description: 'Terraform, Ansible, Docker, GitHub Actions and edge infrastructure.',
    packs: [
      ['terraform-expert-engineer-pack', 'terraform'],
      ['ansible-expert-engineer-pack', 'ansible'],
      ['docker-senior-engineer-pack', 'docker'],
      ['github-expert-engineer-pack', 'github'],
      ['cloudflare-subject-matter-expert-pack', null],
    ],
  },
  {
    id: 'security-review-finops',
    label: 'Security, review and FinOps',
    description: 'Security posture, pull-request review, pre-deployment checks and cloud cost.',
    packs: [
      ['cloud-cybersecurity-engineer-pack', null],
      ['infrastructure-pr-reviewer-pack', null],
      ['cloud-prepress-reviewer-pack', null],
      ['finops-professional-practitioner-pack', 'finops'],
    ],
  },
  {
    id: 'software-engineering',
    label: 'Software engineering',
    description: 'Python, TypeScript, Apple platforms and AI-assisted delivery workflows.',
    packs: [
      ['python-distinguished-engineer-pack', null],
      ['typescript-distinguished-engineer-pack', null],
      ['apple-code-reviewer-pack', null],
      ['hypervelocity-engineer-pack', 'github'],
    ],
  },
  {
    id: 'knowledge-and-content',
    label: 'Docs, training and content',
    description: 'Technical documentation, courseware, knowledge bases and publishing.',
    packs: [
      ['cloud-documentation-archivist-pack', null],
      ['technical-content-producer-pack', null],
      ['microsoft-certified-trainer-pack', 'azure'],
      ['notion-subject-matter-expert-pack', null],
      ['icm-knowledge-architect-pack', null],
    ],
  },
];

const PACK_META_INDEX = new Map(
  CATEGORIES.flatMap(({ id, packs }) =>
    packs.map(([slug, provider]) => [slug, { category: id, provider }])
  )
);

const stripQuotes = (value) => value.trim().replace(/^['"]|['"]$/g, '');

function humanizeSlug(slug) {
  return slug
    .replace(/-pack$/, '')
    .split('-')
    .map((word) => TITLE_ACRONYMS.get(word) || word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function parseInlineValue(val) {
  if (val.startsWith('[') && val.endsWith(']')) {
    return val.slice(1, -1).split(',').map(stripQuotes).filter(Boolean);
  }
  return stripQuotes(val);
}

function parseSimpleYaml(text) {
  const result = { targets: [], keywords: [] };
  let activeList = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (activeList && /^\s+-\s+/.test(rawLine)) {
      result[activeList].push(stripQuotes(rawLine.replace(/^\s+-\s+/, '')));
      continue;
    }

    const match = rawLine.trimEnd().match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    activeList = null;
    if (!match) continue;

    const [, key, rawVal] = match;
    const val = rawVal.trim();
    if (val === '') {
      activeList = key === 'targets' || key === 'keywords' ? key : null;
    } else {
      result[key] = parseInlineValue(val);
    }
  }
  return result;
}

function parseRootReleaseTags(rootApmPath) {
  const tags = new Map();
  if (!existsSync(rootApmPath)) return tags;
  const text = readFileSync(rootApmPath, 'utf8');
  for (const [, slug, tag] of text.matchAll(/Proj-AgentPacks\/([a-z0-9-]+-pack)#([a-z0-9.-]+)/gi)) {
    tags.set(slug, tag);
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
    if (!isDir(full)) {
      results.push(full);
    } else if (name !== 'dist' && name !== '__pycache__' && name !== 'node_modules') {
      results.push(...walkFiles(full));
    }
  }
  return results;
}

function extractSummary(markdown, fallback) {
  const fm = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fmDesc = fm?.[1].match(/^description:\s*["']?(.+?)["']?\s*$/m)?.[1]?.trim();
  if (fmDesc) return fmDesc;

  const line = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('|'));
  return line ? line.slice(0, 140) : fallback;
}

function makeFileEntry(relPath, content, summary, folder) {
  const normalized = content.replace(/\r\n/g, '\n');
  const bytes = Buffer.byteLength(normalized, 'utf8');
  return {
    path: relPath,
    name: basename(relPath),
    folder,
    language: EXT_TO_LANGUAGE[extname(relPath)] ?? 'text',
    sizeBytes: bytes,
    sizeLabel: `${Math.max(1, Math.round(bytes / 1024))} KB`,
    lines: normalized.split('\n').length,
    summary,
    content: normalized,
  };
}

function readCuratedSlice(packRoot, relPaths, limit, folder, fallback) {
  return relPaths.slice(0, limit).map((relPath) => {
    const content = readFileSync(join(packRoot, relPath), 'utf8');
    return makeFileEntry(
      relPath.replace(/^\.apm\//, ''),
      content,
      extractSummary(content, fallback),
      folder
    );
  });
}

function skillNameFromPath(relPath) {
  const [, , skillName] = relPath.split('/');
  return skillName;
}

function buildInstallPrompt({ title, slug, version, tag, description, targets, counts, githubUrl }) {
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
    `apm install ${GITHUB_REPO}/${slug}#${tag}`,
    '```',
    '',
    'Or install it into your user profile so it is available across every repository:',
    '',
    '```bash',
    `apm install -g ${GITHUB_REPO}/${slug}#${tag}`,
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
  const relFiles = walkFiles(packRoot)
    .map((f) => relative(packRoot, f).replace(/\\/g, '/'))
    .sort();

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
    ...skillFiles.filter((f) => isDesignerPack || !SHARED_DIAGRAM_SKILLS.has(skillNameFromPath(f))),
    ...skillFiles.filter((f) => !isDesignerPack && SHARED_DIAGRAM_SKILLS.has(skillNameFromPath(f))),
  ];

  const version = apm.version || '1.0.0';
  const baseName = apm.name || packDirName.replace(/-pack$/, '');
  const tag = releaseTags.get(packDirName) || `${baseName}-v${version}`;
  const title = humanizeSlug(packDirName);
  const description = apm.description || `${title} specialist agent pack.`;
  const meta = PACK_META_INDEX.get(packDirName) || {
    category: 'software-engineering',
    provider: null,
  };
  const githubUrl = `${GITHUB_BASE_URL}/tree/main/${packDirName}`;
  const counts = {
    totalFiles: relFiles.length,
    agents: agentFiles.length,
    skills: skillFiles.length,
    instructions: instructionFiles.length,
    prompts: promptFiles.length,
  };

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

  const curatedFiles = [
    makeFileEntry('INSTALL.md', installMd, 'Quick-start guide with the APM install command.', ''),
    makeFileEntry('apm.yml', apmRaw, 'Package metadata, version, and supported AI targets.', ''),
    ...readCuratedSlice(packRoot, agentFiles, 3, 'agents', 'Specialist agent role definition.'),
    ...readCuratedSlice(packRoot, instructionFiles, 2, 'instructions', 'Operating contract.'),
    ...readCuratedSlice(packRoot, prioritizedSkills, 4, 'skills', 'Focused domain skill.'),
    ...readCuratedSlice(packRoot, promptFiles, 1, 'prompts', 'Reusable starter prompt.'),
  ];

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
    omittedFiles: Math.max(0, relFiles.length - (curatedFiles.length - 1)),
    apmInstall: `apm install ${GITHUB_REPO}/${packDirName}#${tag}`,
    githubUrl,
    releaseUrl: `${GITHUB_BASE_URL}/releases/tag/${tag}`,
    installPath: `~/.apm/packs/${packDirName}`,
  };

  return {
    summary,
    detail: {
      ...summary,
      allSkillNames: skillFiles.map(skillNameFromPath),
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
    categories: CATEGORIES.map(({ id, label, description }) => ({ id, label, description })),
    packs: summaries,
  };

  writeFileSync(join(OUT_DIR, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`Generated ${summaries.length} agent packs in ${OUT_DIR}`);
}

main();

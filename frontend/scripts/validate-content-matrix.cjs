const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_FILE = path.join(ROOT, 'src', 'App.jsx');
const PAGES_DIR = path.join(ROOT, 'src', 'pages');

const PROVIDER_MATRIX = {
  aws: [
    'LandingPage.jsx',
    'BlogPage.jsx',
    'RssPage.jsx',
    'ArchitecturePage.jsx',
    'FrameworksPage.jsx',
  ],
  azure: [
    'LandingPage.jsx',
    'BlogPage.jsx',
    'RssPage.jsx',
    'ArchitecturePage.jsx',
    'FrameworksPage.jsx',
  ],
  gcp: [
    'LandingPage.jsx',
    'BlogPage.jsx',
    'RssPage.jsx',
    'ArchitecturePage.jsx',
    'FrameworksPage.jsx',
  ],
  finops: ['LandingPage.jsx', 'BlogPage.jsx', 'RssPage.jsx', 'ArchitecturePage.jsx'],
  github: ['LandingPage.jsx', 'BlogPage.jsx', 'RssPage.jsx', 'CodePage.jsx'],
  terraform: ['LandingPage.jsx', 'BlogPage.jsx', 'RssPage.jsx', 'CodePage.jsx'],
};

const APP_EXPECTATIONS = [
  { label: 'Provider blog route', pattern: /path="blog"/ },
  { label: 'Provider blog detail route', pattern: /path="blog\/:slug"/ },
  { label: 'Provider news detail route', pattern: /path="news\/:slug"/ },
  { label: 'Provider architecture route', pattern: /path="architecture-designs"/ },
  { label: 'Provider frameworks route', pattern: /path="frameworks"/ },
  { label: 'Provider code route', pattern: /path="code"/ },
  { label: 'Provider code detail route', pattern: /path="code\/:slug"/ },
  { label: 'Provider RSS route', pattern: /path="rss"/ },
  // The code pages are reached through one dispatcher, `ProviderCodeDispatcher`,
  // which picks the list page from the `CODE_PAGES` map and shows a single
  // piece with `section="code"`. These rules used to look for
  // `provider="github" section="code"`, written out once per provider; that
  // spelling went when the dispatcher was made generic, and the rules failed
  // on correct code (#1952). So they now check the map, the dispatcher, and
  // that the dispatcher reads that map: the old spelling sat inside the
  // dispatcher, so it tied each provider to it, and without the last rule a
  // dispatcher reading some other map would pass while /github/code was gone.
  {
    label: 'GitHub code page in CODE_PAGES',
    within: 'CODE_PAGES',
    pattern: /\bgithub:\s*<GitHubCodePage\b/,
  },
  {
    label: 'Terraform code page in CODE_PAGES',
    within: 'CODE_PAGES',
    pattern: /\bterraform:\s*<TerraformCodePage\b/,
  },
  {
    label: 'Code detail dispatcher',
    within: 'ProviderCodeDispatcher',
    pattern: /<BlogDetailTemplate\s+provider=\{provider\}\s+section="code"/,
  },
  {
    label: 'Code dispatcher reads CODE_PAGES',
    within: 'ProviderCodeDispatcher',
    pattern: /\bpageFor\(\s*CODE_PAGES,\s*provider\s*\)/,
  },
];

// The part of App.jsx a rule with `within` is held to: the `CODE_PAGES` map
// or the `ProviderCodeDispatcher` function, up to the first line that is a
// lone closing brace. Without it, a `github:` key in some other map would pass.
const BLOCKS = {
  CODE_PAGES: /const CODE_PAGES = \{[\s\S]*?\n\};/,
  ProviderCodeDispatcher: /function ProviderCodeDispatcher\(\)[\s\S]*?\n\}/,
};

function asRel(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

function checkProviderFiles() {
  const errors = [];

  for (const [provider, requiredFiles] of Object.entries(PROVIDER_MATRIX)) {
    const providerDir = path.join(PAGES_DIR, provider);

    if (!fs.existsSync(providerDir)) {
      errors.push(`Missing provider directory: src/pages/${provider}`);
      continue;
    }

    for (const fileName of requiredFiles) {
      const fullPath = path.join(providerDir, fileName);
      if (!fs.existsSync(fullPath)) {
        errors.push(`Missing required page for ${provider}: ${asRel(fullPath)}`);
      }
    }
  }

  return errors;
}

function readApp() {
  return fs.existsSync(APP_FILE) ? fs.readFileSync(APP_FILE, 'utf8') : null;
}

function checkAppRoutes(appContent = readApp()) {
  const errors = [];

  if (appContent === null) {
    return ['Missing src/App.jsx'];
  }

  for (const rule of APP_EXPECTATIONS) {
    const block = rule.within ? appContent.match(BLOCKS[rule.within]) : [appContent];
    if (!block) {
      errors.push(`Missing App route/dispatch contract: ${rule.label} (${rule.within} not found)`);
      continue;
    }
    if (!rule.pattern.test(block[0])) {
      errors.push(`Missing App route/dispatch contract: ${rule.label}`);
    }
  }

  return errors;
}

function main() {
  const errors = [...checkProviderFiles(), ...checkAppRoutes()];

  if (errors.length > 0) {
    console.error('ERROR: Provider/content matrix validation failed.');
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exit(1);
  }

  console.log('OK: Provider/content matrix validation passed.');
}

// Run as a script (`npm run validate:content-matrix`); when a test loads the
// file it gets the checks instead, so CI runs them with the unit suite.
if (require.main === module) {
  main();
}

module.exports = { checkProviderFiles, checkAppRoutes };

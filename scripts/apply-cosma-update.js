// One-off content update (Dec 2026): add the Cosma featured project, reorder the
// cards, hide Bike Sales and add the Cosma sentence to the About section.
//
// Only touches what it adds or moves; all other text (including edits made via
// the admin panel) is left exactly as it is. Safe to run more than once.
//
// Usage:  node scripts/apply-cosma-update.js [dataDir]   (default: ./data)
const fs = require('fs');
const path = require('path');

const dataDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data'));
const projectsPath = path.join(dataDir, 'projects.json');
const homePath = path.join(dataDir, 'home-data.json');

const COSMA = {
    id: 'proj-cosma',
    title: 'Cosma',
    metric: '350+',
    metricLabel: 'AUTOMATED TEST FILES',
    description: 'A live web app for saving videos from YouTube, TikTok, Vimeo and other platforms into shareable playlists. I founded the company and launched the product as part of a two-person team, using AI-assisted development. I led testing against written specs, managed the PostgreSQL database and ran data checks.',
    description2: '',
    tags: ['PostgreSQL', 'QA', 'Data validation', 'Stripe'],
    github: 'https://cosmavideo.com',
    linkLabel: 'Visit cosmavideo.com',
    image: '/client/images/projects/cosma.webp',
    imageAlt: 'Cosma landing page: the headline “One library for every video” next to a mock-up of a video library with playlists such as Watch later and Favorites'
};
// Visible order after the update; any other projects keep their relative order after these
const ORDER = ['proj-cosma', 'proj-2', 'proj-1', 'proj-3'];
const HIDE = ['proj-4']; // Bike Sales

const ABOUT_ANCHOR = 'Google Advanced Data Analytics Certificate';
const ABOUT_SENTENCE = 'In 2026 I also founded Cosma and helped take it from spec to launch, which taught me how much a product depends on data being right.';

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Backups go next to data/, not inside it, because data/ is served publicly
const backupDir = path.join(dataDir, '..', 'data-backups');

function writeJson(file, data) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.mkdirSync(backupDir, { recursive: true });
    fs.copyFileSync(file, path.join(backupDir, `${path.basename(file)}.${stamp}`));
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

// Projects
const projectsData = readJson(projectsPath);
const projectsBefore = JSON.stringify(projectsData);
const projects = projectsData.projects;
if (!Array.isArray(projects)) throw new Error('projects.json has no "projects" array');

if (!projects.some(p => p.id === COSMA.id)) {
    projects.unshift(COSMA);
    console.log('Added Cosma project');
}
for (const id of HIDE) {
    const p = projects.find(p => p.id === id);
    if (p && !p.hidden) { p.hidden = true; console.log(`Hid ${p.title}`); }
}
const rank = id => { const i = ORDER.indexOf(id); return i === -1 ? ORDER.length : i; };
projectsData.projects = projects
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p.id) - rank(b.p.id) || a.i - b.i)
    .map(x => x.p);
console.log('Order:', projectsData.projects.map(p => `${p.title}${p.hidden ? ' (hidden)' : ''}`).join(' | '));
if (JSON.stringify(projectsData) !== projectsBefore) writeJson(projectsPath, projectsData);

// About section
const homeData = readJson(homePath);
const body = homeData.about && homeData.about.body;
if (!Array.isArray(body)) throw new Error('home-data.json has no about.body array');
if (body.includes(ABOUT_SENTENCE)) {
    console.log('About sentence already present');
} else {
    const idx = body.findIndex(p => p.includes(ABOUT_ANCHOR));
    if (idx === -1) throw new Error(`No About paragraph mentions "${ABOUT_ANCHOR}"; not inserting`);
    body.splice(idx + 1, 0, ABOUT_SENTENCE);
    writeJson(homePath, homeData);
    console.log(`Added About paragraph after paragraph ${idx + 1}`);
}

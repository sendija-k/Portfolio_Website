require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const express = require('express');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs').promises;
const session = require('express-session');

const app = express();
const PORT = process.env.PORT || 2000;

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    console.error('ERROR: ADMIN_USERNAME and ADMIN_PASSWORD must be set in .env');
    process.exit(1);
}

const SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) {
    console.error('ERROR: SESSION_SECRET must be set in .env');
    process.exit(1);
}

// Behind Cloudflare: trust X-Forwarded-Proto so the session cookie can be marked Secure on HTTPS
app.set('trust proxy', 1);

// Session configuration
app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24, // 24 hours
        httpOnly: true,
        sameSite: 'strict',
        secure: 'auto' // Secure over HTTPS (live site), plain over http://localhost
    }
}));

// Middleware to parse JSON bodies
app.use(express.json());

// Serve only the public parts of the project — never the project root, which
// holds server code, notes and other private files.
// Use no-cache so browsers (and Cloudflare) revalidate via ETag and pick up
// deploys immediately — the site has no asset-versioning build step, so a long
// cache would otherwise serve stale JS/CSS for hours after a change.
const ROOT = path.join(__dirname, '..');
const staticOptions = {
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-cache');
    }
};
// Data behind the hidden blog and course planner is login-only
const PRIVATE_DATA_FILES = ['blog-data.json', 'courses.json', 'course-plan.json'];
app.use('/data', (req, res, next) => {
    // Compare the decoded, normalized filename so encoded or doubled-slash URLs can't slip past
    let file;
    try {
        file = path.posix.basename(path.posix.normalize(decodeURIComponent(req.path))).toLowerCase();
    } catch {
        return res.status(400).end();
    }
    if (PRIVATE_DATA_FILES.includes(file)) return requireAuth(req, res, next);
    next();
});

app.use('/client', express.static(path.join(ROOT, 'client'), staticOptions));
app.use('/data', express.static(path.join(ROOT, 'data'), staticOptions));
app.get('/styles.css', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(ROOT, 'styles.css'));
});

// Authentication middleware
function requireAuth(req, res, next) {
    if (req.session && req.session.authenticated) {
        return next();
    }
    return res.status(401).json({ success: false, error: 'Unauthorized' });
}

// API endpoint to fetch markdown from GitHub
app.get('/api/markdown', async (req, res) => {
    const url = req.query.url;

    if (!url) {
        return res.json({ success: false, error: 'URL parameter is required' });
    }

    // Only proxy GitHub README files, so the server can't be used to fetch arbitrary URLs
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return res.status(400).json({ success: false, error: 'Invalid URL' });
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'raw.githubusercontent.com') {
        return res.status(400).json({ success: false, error: 'Only raw.githubusercontent.com URLs are allowed' });
    }

    https.get(url, (response) => {
        let data = '';

        response.on('data', (chunk) => {
            data += chunk;
        });

        response.on('end', () => {
            if (response.statusCode === 200) {
                res.json({ success: true, content: data });
            } else {
                res.json({ success: false, error: 'Failed to fetch markdown: ${response.statusCode}' });
            }
        });
    }).on('error', (error) => {
        res.json({ success: false, error: error.message });
    });
});

// Compare via SHA-256 digests so the check takes the same time whatever the input
function safeEqual(a, b) {
    const hash = v => crypto.createHash('sha256').update(String(v)).digest();
    return crypto.timingSafeEqual(hash(a), hash(b));
}

// Login throttling: failed attempts are counted per client IP and site-wide over a
// rolling window. The site-wide cap still holds if an attacker spoofs or rotates IPs.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_IP = 5;
const MAX_FAILS_TOTAL = 30;
const loginFailures = new Map(); // key -> timestamps of recent failures

function recentFailures(key, now) {
    const recent = (loginFailures.get(key) || []).filter(t => now - t < LOGIN_WINDOW_MS);
    if (recent.length) loginFailures.set(key, recent);
    else loginFailures.delete(key);
    return recent;
}

function clientIp(req) {
    return req.get('CF-Connecting-IP') || req.ip;
}

// Login endpoint
app.post('/api/login', (req, res) => {
    const { username, password } = req.body || {};
    const now = Date.now();
    const ipKey = 'ip:' + clientIp(req);

    if (recentFailures(ipKey, now).length >= MAX_FAILS_PER_IP ||
        recentFailures('all', now).length >= MAX_FAILS_TOTAL) {
        return res.status(429).json({ success: false, error: 'Too many failed attempts. Try again in 15 minutes.' });
    }

    // Check both so a wrong username takes as long as a wrong password
    const userOk = safeEqual(username || '', ADMIN_USERNAME);
    const passOk = safeEqual(password || '', ADMIN_PASSWORD);
    if (!(userOk && passOk)) {
        for (const key of [ipKey, 'all']) loginFailures.set(key, [...recentFailures(key, now), now]);
        return res.status(401).json({ success: false, error: 'Invalid username or password' });
    }

    loginFailures.delete(ipKey);
    // New session ID on login so an ID planted before login can't be reused
    req.session.regenerate((err) => {
        if (err) return res.status(500).json({ success: false, error: 'Login failed' });
        req.session.authenticated = true;
        req.session.username = username;
        res.json({ success: true, message: 'Login successful' });
    });
});

// Logout endpoint
app.post('/api/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).json({ success: false, error: 'Logout failed' });
        }
        res.json({ success: true, message: 'Logged out successfully' });
    });
});

// Check authentication status
app.get('/api/auth/status', (req, res) => {
    if (req.session && req.session.authenticated) {
        res.json({ authenticated: true, username: req.session.username });
    } else {
        res.json({ authenticated: false });
    }
});

// API endpoint to save projects data (protected)
app.post('/api/projects', requireAuth, async (req, res) => {
    try {
        const projectsData = req.body;
        // Refuse malformed bodies so a bad request can't wipe the file
        if (!projectsData || !Array.isArray(projectsData.projects)) {
            return res.status(400).json({ success: false, error: 'Expected { projects: [...] }' });
        }
        const filePath = path.join(__dirname, '..', 'data', 'projects.json');

        // Write to file with pretty formatting
        await fs.writeFile(filePath, JSON.stringify(projectsData, null, 2), 'utf8');

        res.json({ success: true, message: 'Projects saved successfully' });
    } catch (error) {
        console.error('Error saving projects:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API endpoint to save home data (protected)
app.post('/api/home', requireAuth, async (req, res) => {
    try {
        const homeData = req.body;
        if (!homeData || typeof homeData !== 'object' || !homeData.hero || !homeData.about) {
            return res.status(400).json({ success: false, error: 'Expected home data with hero and about sections' });
        }
        const filePath = path.join(__dirname, '..', 'data', 'home-data.json');

        // Write to file with pretty formatting
        await fs.writeFile(filePath, JSON.stringify(homeData, null, 2), 'utf8');

        res.json({ success: true, message: 'Home data saved successfully' });
    } catch (error) {
        console.error('Error saving home data:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API endpoint to save blog data (protected)
app.post('/api/blog', requireAuth, async (req, res) => {
    try {
        const blogData = req.body;
        const filePath = path.join(__dirname, '..', 'data', 'blog-data.json');

        // Write to file with pretty formatting
        await fs.writeFile(filePath, JSON.stringify(blogData, null, 2), 'utf8');

        res.json({ success: true, message: 'Blog data saved successfully' });
    } catch (error) {
        console.error('Error saving blog data:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API endpoint to save the course plan (protected)
app.post('/api/course-plan', requireAuth, async (req, res) => {
    try {
        const coursePlanData = req.body;
        const filePath = path.join(__dirname, '..', 'data', 'course-plan.json');

        await fs.writeFile(filePath, JSON.stringify(coursePlanData, null, 2), 'utf8');

        res.json({ success: true, message: 'Course plan saved successfully' });
    } catch (error) {
        console.error('Error saving course plan:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API endpoint to save the course catalog (protected)
app.post('/api/course-catalog', requireAuth, async (req, res) => {
    try {
        const courseCatalogData = req.body;
        const filePath = path.join(__dirname, '..', 'data', 'courses.json');

        await fs.writeFile(filePath, JSON.stringify(courseCatalogData, null, 2), 'utf8');

        res.json({ success: true, message: 'Course catalog saved successfully' });
    } catch (error) {
        console.error('Error saving course catalog:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Cloudflare overrides our no-cache header on .js/.css with a 4-hour browser cache,
// so stamp those URLs with a version that changes on every restart (i.e. every deploy).
// Browsers then fetch new code right after a deploy instead of running a stale copy.
const ASSET_VERSION = Date.now().toString(36);
const INDEX_HTML = require('fs').readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    .replace(/(src="client\/js\/[^"?]+\.js)"/g, `$1?v=${ASSET_VERSION}"`)
    .replace(/(href="styles\.css)"/g, `$1?v=${ASSET_VERSION}"`);

function sendIndex(req, res) {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(INDEX_HTML);
}

// The main page and the hidden pages all serve the same index.html; routing is client-side
app.get('/', sendIndex);
app.get('/blog', sendIndex);                // hidden blog, logged in only
app.get('/sk-login', sendIndex);            // private login address (see main.js)
app.get('/course', sendIndex);              // hidden course planner, logged in only

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
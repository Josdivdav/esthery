'use strict';

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const ADMIN_KEY = String(process.env.ADMIN_KEY || (IS_PRODUCTION ? '' : 'local-admin-key')).trim();
const ROOT_DIR = __dirname;
const DB_PATH = path.join(ROOT_DIR, 'data', 'poems.json');
const PUBLIC_FILES = new Map([
    ['/', 'index.html'],
    ['/index.html', 'index.html'],
    ['/admin', 'admin.html'],
    ['/admin.html', 'admin.html'],
    ['/main.js', 'main.js'],
    ['/admin.js', 'admin.js'],
    ['/style.css', 'style.css']
]);
const AVATAR_COLORS = ['#0f766e', '#7c3aed', '#b45309', '#2563eb', '#e11d48', '#059669', '#4f46e5'];
const DEFAULT_GRADIENT = 'linear-gradient(135deg, #ccfbf1 0%, #e0f2fe 60%, #e2e8f0 100%)';

const app = express();

// Basic Express application setup
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// Serve only the public frontend files without exposing server code or data/
app.get(Array.from(PUBLIC_FILES.keys()), (req, res) => {
    res.sendFile(path.join(ROOT_DIR, PUBLIC_FILES.get(req.path)));
});

// Serialize read-modify-write operations so concurrent requests do not clobber poems.json
let dbQueue = Promise.resolve();

function withDbLock(task) {
    const run = dbQueue.then(task, task);
    dbQueue = run.catch(() => {});
    return run;
}

async function ensureDbFile() {
    await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
    try {
        await fs.access(DB_PATH);
    } catch {
        await fs.writeFile(DB_PATH, JSON.stringify({ poems: [] }, null, 2), 'utf8');
    }
}

async function readDb() {
    await ensureDbFile();
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.poems)) {
        return { poems: [] };
    }
    return parsed;
}

async function writeDb(data) {
    await ensureDbFile();
    const tempPath = `${DB_PATH}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tempPath, DB_PATH);
}

function getInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'AR';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarColor(name) {
    const str = String(name || '');
    let hash = 0;
    for (let i = 0; i < str.length; i += 1) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function slugify(text) {
    return String(text || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

function makeUniqueSlug(poems, baseText) {
    const base = slugify(baseText) || `poem-${Date.now()}`;
    const existing = new Set(poems.map((p) => p.id));
    if (!existing.has(base)) return base;

    let suffix = 2;
    while (existing.has(`${base}-${suffix}`)) {
        suffix += 1;
    }
    return `${base}-${suffix}`;
}

function normalizeStanzas(stanzas, body) {
    if (Array.isArray(stanzas)) {
        return stanzas.map((s) => String(s).trim()).filter(Boolean);
    }
    if (typeof body === 'string') {
        return body
            .split(/\n\s*\n/)
            .map((s) => s.trim())
            .filter(Boolean);
    }
    return [];
}

function estimateReadTime(stanzas) {
    const words = stanzas.join(' ').trim().split(/\s+/).filter(Boolean).length;
    const minutes = Math.max(1, Math.ceil(words / 130));
    return `${minutes} min read`;
}

function requireAdmin(req, res, next) {
    if (!ADMIN_KEY) {
        return res.status(503).json({ error: 'Admin access is not configured' });
    }

    const expected = Buffer.from(ADMIN_KEY);
    const supplied = Buffer.from(String(req.get('x-admin-key') || ''));
    const valid = expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
    if (!valid) return res.status(401).json({ error: 'Valid admin key required' });
    return next();
}

// Health check
app.get('/api/health', async (_req, res) => {
    await ensureDbFile();
    res.json({ ok: true, database: 'data/poems.json' });
});

// Get all poems
app.get('/api/poems', async (_req, res) => {
    const data = await readDb();
    res.json({ poems: data.poems });
});

// Get a single shared poem by ID/slug
app.get('/api/poems/:id', async (req, res) => {
    const data = await readDb();
    const poem = data.poems.find((p) => p.id === req.params.id);
    if (!poem) {
        return res.status(404).json({ error: 'Poem not found' });
    }
    return res.json({ poem });
});

// Like or unlike a poem (no auth required)
app.post('/api/poems/:id/like', async (req, res) => {
    const result = await withDbLock(async () => {
        const data = await readDb();
        const poem = data.poems.find((p) => p.id === req.params.id);
        if (!poem) return null;

        const liked = req.body?.liked !== false;
        poem.likes = Math.max(0, (Number(poem.likes) || 0) + (liked ? 1 : -1));
        await writeDb(data);
        return poem;
    });

    if (!result) {
        return res.status(404).json({ error: 'Poem not found' });
    }
    return res.json({ poem: result, likes: result.likes });
});

// Increment share count for a poem
app.post('/api/poems/:id/share', async (req, res) => {
    const result = await withDbLock(async () => {
        const data = await readDb();
        const poem = data.poems.find((p) => p.id === req.params.id);
        if (!poem) return null;

        poem.shares = (Number(poem.shares) || 0) + 1;
        await writeDb(data);
        return poem;
    });

    if (!result) {
        return res.status(404).json({ error: 'Poem not found' });
    }
    return res.json({ poem: result, shares: result.shares });
});

// Add a comment to a poem (no auth required)
app.post('/api/poems/:id/comments', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
        return res.status(400).json({ error: 'Comment text is required' });
    }
    if (text.length > 2000) {
        return res.status(400).json({ error: 'Comment text must be 2000 characters or fewer' });
    }

    const rawAuthor = typeof req.body?.authorName === 'string' ? req.body.authorName.trim() : '';
    const displayName = (rawAuthor || 'Anonymous Reader').slice(0, 60);

    const result = await withDbLock(async () => {
        const data = await readDb();
        const poem = data.poems.find((p) => p.id === req.params.id);
        if (!poem) return null;

        if (!Array.isArray(poem.comments)) {
            poem.comments = [];
        }

        const newComment = {
            id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            authorName: displayName,
            initials: getInitials(displayName),
            avatarColor: getAvatarColor(displayName),
            text,
            createdAt: new Date().toISOString(),
            likes: 0
        };

        poem.comments.unshift(newComment);
        await writeDb(data);
        return { comment: newComment, totalComments: poem.comments.length };
    });

    if (!result) {
        return res.status(404).json({ error: 'Poem not found' });
    }
    return res.status(201).json(result);
});

// Like or unlike a comment (supports both flat and nested comment routes)
async function handleCommentLike(req, res) {
    const { poemId, commentId } = req.params;

    const result = await withDbLock(async () => {
        const data = await readDb();
        const targetPoems = poemId
            ? data.poems.filter((p) => p.id === poemId)
            : data.poems;

        for (const poem of targetPoems) {
            const comment = (poem.comments || []).find((c) => c.id === commentId);
            if (comment) {
                const liked = req.body?.liked !== false;
                comment.likes = Math.max(0, (Number(comment.likes) || 0) + (liked ? 1 : -1));
                await writeDb(data);
                return comment;
            }
        }
        return null;
    });

    if (!result) {
        return res.status(404).json({ error: 'Comment not found' });
    }
    return res.json({ comment: result, likes: result.likes });
}

app.post('/api/comments/:commentId/like', handleCommentLike);
app.post('/api/poems/:poemId/comments/:commentId/like', handleCommentLike);

// Admin: list all poems
app.get('/api/admin/poems', requireAdmin, async (_req, res) => {
    const data = await readDb();
    res.json({ poems: data.poems });
});

// Admin: create/publish a new poem
app.post('/api/admin/poems', requireAdmin, async (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const stanzas = normalizeStanzas(req.body?.stanzas, req.body?.body);

    if (!title) {
        return res.status(400).json({ error: 'Poem title is required' });
    }
    if (!stanzas.length) {
        return res.status(400).json({ error: 'Poem stanzas or body text is required' });
    }

    const authorInput = req.body?.author && typeof req.body.author === 'object' ? req.body.author : {};
    const authorName = String(req.body?.authorName || authorInput.name || 'Esther Daniel').trim().slice(0, 60) || 'Esther Daniel';
    const authorRole = String(req.body?.authorRole || authorInput.role || 'Poet · Admin').trim().slice(0, 40) || 'Poet · Admin';
    const collection = String(req.body?.collection || 'Verse').trim().slice(0, 40) || 'Verse';
    const readTime = String(req.body?.readTime || '').trim().slice(0, 24) || estimateReadTime(stanzas);
    const coverGradient = String(req.body?.coverGradient || '').trim() || DEFAULT_GRADIENT;

    const created = await withDbLock(async () => {
        const data = await readDb();
        const id = makeUniqueSlug(data.poems, req.body?.slug || title);

        const newPoem = {
            id,
            title: title.slice(0, 140),
            collection,
            author: {
                name: authorName,
                role: authorRole,
                initials: getInitials(authorName),
                avatarColor: getAvatarColor(authorName)
            },
            publishedAt: new Date().toISOString(),
            readTime,
            coverGradient,
            stanzas,
            likes: 0,
            shares: 0,
            comments: []
        };

        data.poems.unshift(newPoem);
        await writeDb(data);
        return newPoem;
    });

    return res.status(201).json({ poem: created });
});

// Admin: update an existing poem
app.patch('/api/admin/poems/:id', requireAdmin, async (req, res) => {
    const updated = await withDbLock(async () => {
        const data = await readDb();
        const poem = data.poems.find((p) => p.id === req.params.id);
        if (!poem) return null;

        if (typeof req.body?.title === 'string' && req.body.title.trim()) {
            poem.title = req.body.title.trim().slice(0, 140);
        }
        if (typeof req.body?.collection === 'string' && req.body.collection.trim()) {
            poem.collection = req.body.collection.trim().slice(0, 40);
        }
        if (typeof req.body?.readTime === 'string' && req.body.readTime.trim()) {
            poem.readTime = req.body.readTime.trim().slice(0, 24);
        }
        if (typeof req.body?.coverGradient === 'string' && req.body.coverGradient.trim()) {
            poem.coverGradient = req.body.coverGradient.trim();
        }
        if (Array.isArray(req.body?.stanzas) || typeof req.body?.body === 'string') {
            const nextStanzas = normalizeStanzas(req.body.stanzas, req.body.body);
            if (nextStanzas.length) {
                poem.stanzas = nextStanzas;
            }
        }
        if (typeof req.body?.authorName === 'string' && req.body.authorName.trim()) {
            const name = req.body.authorName.trim().slice(0, 60);
            poem.author = {
                ...poem.author,
                name,
                initials: getInitials(name),
                avatarColor: getAvatarColor(name)
            };
        }
        if (typeof req.body?.authorRole === 'string' && req.body.authorRole.trim()) {
            poem.author = {
                ...poem.author,
                role: req.body.authorRole.trim().slice(0, 40)
            };
        }

        await writeDb(data);
        return poem;
    });

    if (!updated) {
        return res.status(404).json({ error: 'Poem not found' });
    }
    return res.json({ poem: updated });
});

// Admin: delete a poem
app.delete('/api/admin/poems/:id', requireAdmin, async (req, res) => {
    const deleted = await withDbLock(async () => {
        const data = await readDb();
        const index = data.poems.findIndex((p) => p.id === req.params.id);
        if (index === -1) return false;

        data.poems.splice(index, 1);
        await writeDb(data);
        return true;
    });

    if (!deleted) {
        return res.status(404).json({ error: 'Poem not found' });
    }
    return res.json({ deletedId: req.params.id });
});

// Keep API clients from receiving an HTML response for an unknown endpoint.
app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Route not found' });
});

// Catch-all for unknown frontend routes.
app.use((_req, res) => {
    res.status(404).send('Not found');
});

// Error handler
app.use((err, _req, res, _next) => {
    console.error('Server error:', err);
    if (err instanceof SyntaxError && err.status === 400) {
        return res.status(400).json({ error: 'Invalid JSON request body' });
    }
    return res.status(500).json({ error: 'Internal server error' });
});

function startServer() {
    const server = app.listen(PORT, HOST, () => {
        console.log(`Poetrem backend running at http://${HOST}:${PORT}`);
    });

    const shutdown = (signal) => {
        console.log(`${signal} received. Shutting down gracefully...`);
        server.close((error) => {
            if (error) {
                console.error('Error while shutting down:', error);
                process.exitCode = 1;
            }
        });
    };

    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));

    return server;
}

if (require.main === module) {
    startServer();
}

module.exports = { app, DB_PATH };

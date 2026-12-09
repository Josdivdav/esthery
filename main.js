'use strict';

const state = {
    poems: [],
    liked: new Set(),
    active: null
};

const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';

const container = document.getElementById('poem-container');
const linksBar = document.getElementById('demo-links-bar');
const linksList = document.getElementById('demo-links-list');
const copyLinkButton = document.getElementById('copy-link-btn');
const toast = document.getElementById('toast');

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => { toast.hidden = true; }, 2600);
}

async function request(endpoint, options = {}) {
    const response = await fetch(`${API_BASE}${endpoint}`, {
        cache: 'no-store',
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
}

function currentPoem() {
    const id = new URLSearchParams(window.location.search).get('poem');
    return state.poems.find((poem) => poem.id === id) || null;
}

function renderLinks() {
    if (new URLSearchParams(window.location.search).has('poem') || state.poems.length < 2) {
        linksBar.hidden = true;
        return;
    }
    linksBar.hidden = false;
    linksList.innerHTML = state.poems.map((poem) =>
        `<a class="btn btn-ghost btn-sm" href="?poem=${encodeURIComponent(poem.id)}">${escapeHtml(poem.title)}</a>`
    ).join('');
}

function renderPoemMarkup(poem) {
    if (!poem) {
        return '<div class="not-found-state"><h2>No poems published yet</h2><p>Open the admin page to publish the first poem.</p></div>';
    }
    const liked = state.liked.has(poem.id);
    const comments = Array.isArray(poem.comments) ? poem.comments : [];
    return `
        <article class="poem-card" data-poem-id="${escapeHtml(poem.id)}">
            <header class="post-header">
                <div class="author-block">
                    <div class="avatar" style="background:${escapeHtml(poem.author?.avatarColor || '#0f766e')}">${escapeHtml(poem.author?.initials || 'AR')}</div>
                    <div class="author-meta">
                        <div class="author-name-row"><span class="author-name">${escapeHtml(poem.author?.name || 'Anonymous')}</span><span class="author-role">${escapeHtml(poem.author?.role || '')}</span></div>
                        <div class="post-submeta"><span>${escapeHtml(poem.readTime || '1 min read')}</span><span>·</span><span>${escapeHtml(new Date(poem.publishedAt || Date.now()).toLocaleDateString())}</span></div>
                    </div>
                </div>
                <span class="collection-badge">${escapeHtml(poem.collection || 'Verse')}</span>
            </header>
            <div class="poem-cover" style="background:${escapeHtml(poem.coverGradient || '')}">
                <span class="cover-kicker">${escapeHtml(poem.collection || 'Verse')}</span>
                <h1 class="poem-title">${escapeHtml(poem.title)}</h1>
            </div>
            <div class="poem-body">${(poem.stanzas || []).map((stanza) => `<p class="poem-stanza">${escapeHtml(stanza)}</p>`).join('')}</div>
            <div class="engagement-summary">
                <span class="like-summary"><span class="reaction-dot">♥</span><span>${Number(poem.likes) || 0} likes</span></span>
                <span class="counts-right"><button class="link-stat" data-action="focus-comments">${comments.length} comments</button><span>${Number(poem.shares) || 0} shares</span></span>
            </div>
            <div class="post-actions">
                <button class="action-btn ${liked ? 'liked' : ''}" data-action="like">♥ <span>${liked ? 'Liked' : 'Like'}</span></button>
                <button class="action-btn" data-action="focus-comments">▢ <span>Comment</span></button>
                <button class="action-btn" data-action="share">↗ <span>Share</span></button>
            </div>
            <section class="comments-section" id="comments-section">
                <form class="comment-form comment-composer">
                    <div class="guest-name-row"><input class="guest-name-input" name="authorName" maxlength="60" placeholder="Your name (optional)"><span class="guest-hint">Join the conversation</span></div>
                    <div class="composer-row"><div class="composer-box"><textarea class="composer-input" name="text" maxlength="2000" required rows="2" placeholder="Write a comment..."></textarea><button class="send-comment-btn" type="submit">Post</button></div></div>
                </form>
                <div class="comments-list">${comments.map((comment) => `<article class="comment-item"><div class="avatar avatar-sm" style="background:${escapeHtml(comment.avatarColor || '#0f766e')}">${escapeHtml(comment.initials || 'AR')}</div><div class="comment-body-wrap"><div class="comment-bubble"><div class="comment-author">${escapeHtml(comment.authorName)}</div><div class="comment-text">${escapeHtml(comment.text)}</div></div><div class="comment-meta-actions"><span>${escapeHtml(new Date(comment.createdAt || Date.now()).toLocaleDateString())}</span></div></div></article>`).join('') || '<p class="no-comments-note">No comments yet.</p>'}</div>
            </section>
        </article>`;
}

function renderView() {
    const requestedPoem = currentPoem();
    state.active = requestedPoem;
    if (requestedPoem) {
        container.innerHTML = renderPoemMarkup(requestedPoem);
        return;
    }
    container.innerHTML = state.poems.length
        ? state.poems.map(renderPoemMarkup).join('')
        : renderPoemMarkup(null);
}

async function load() {
    try {
        const data = await request('/api/poems');
        state.poems = data.poems || [];
        renderLinks();
        renderView();
    } catch (error) {
        container.innerHTML = `<div class="error-state"><h1>Unable to load poems</h1><p>${escapeHtml(error.message)}</p></div>`;
    }
}

container.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    const card = event.target.closest('[data-poem-id]');
    const poem = state.poems.find((item) => item.id === card?.dataset.poemId);
    if (!action || !poem) return;
    state.active = poem;
    try {
        if (action === 'focus-comments') {
            card.querySelector('.comments-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            card.querySelector('.composer-input')?.focus();
            return;
        }
        if (action === 'like') {
            const liked = !state.liked.has(poem.id);
            const data = await request(`/api/poems/${encodeURIComponent(poem.id)}/like`, { method: 'POST', body: JSON.stringify({ liked }) });
            poem.likes = data.likes;
            liked ? state.liked.add(poem.id) : state.liked.delete(poem.id);
            renderView();
        }
        if (action === 'share') {
            const data = await request(`/api/poems/${encodeURIComponent(poem.id)}/share`, { method: 'POST' });
            poem.shares = data.shares;
            const shareUrl = `${window.location.origin}${window.location.pathname}?poem=${encodeURIComponent(poem.id)}`;
            await navigator.clipboard?.writeText(shareUrl);
            showToast('Share link copied');
            renderView();
        }
    } catch (error) { showToast(error.message); }
});

container.addEventListener('submit', async (event) => {
    const card = event.target.closest('[data-poem-id]');
    const poem = state.poems.find((item) => item.id === card?.dataset.poemId);
    if (!event.target.matches('.comment-form') || !poem) return;
    event.preventDefault();
    const form = new FormData(event.target);
    try {
        const data = await request(`/api/poems/${encodeURIComponent(poem.id)}/comments`, {
            method: 'POST',
            body: JSON.stringify({ authorName: form.get('authorName'), text: form.get('text') })
        });
        poem.comments = [data.comment, ...(poem.comments || [])];
        renderView();
        showToast('Comment posted');
    } catch (error) { showToast(error.message); }
});

copyLinkButton.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(window.location.href);
    showToast('Share link copied');
});

load();

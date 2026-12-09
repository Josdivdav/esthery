'use strict';

// The API is served by the same Express process in local and Render deployments.
const API_BASE = window.location.protocol === 'file:' ? 'http://localhost:3000' : '';
const ADMIN_KEY_STORAGE = 'poetrem_admin_key';

const GRADIENT_PRESETS = [
    {
        label: 'Mist & Sky',
        value: 'linear-gradient(135deg, #ccfbf1 0%, #e0f2fe 60%, #e2e8f0 100%)'
    },
    {
        label: 'Lavender Dawn',
        value: 'linear-gradient(135deg, #ede9fe 0%, #dbeafe 50%, #fef3c7 100%)'
    },
    {
        label: 'Warm Amber',
        value: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 45%, #ffedd5 100%)'
    },
    {
        label: 'Rose Dusk',
        value: 'linear-gradient(135deg, #ffe4e6 0%, #fce7f3 50%, #ede9fe 100%)'
    },
    {
        label: 'Sage Paper',
        value: 'linear-gradient(135deg, #dcfce7 0%, #ecfdf5 55%, #f1f5f9 100%)'
    }
];

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function estimateReadTime(text) {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const minutes = Math.max(1, Math.ceil(words / 130));
    return `${minutes} min read`;
}

function getShareUrl(poemId) {
    const url = new URL('index.html', window.location.href);
    url.search = `?poem=${encodeURIComponent(poemId)}`;
    return url.toString();
}

async function apiRequest(endpoint, options = {}) {
    const headers = { ...(options.headers || {}) };
    const adminKey = localStorage.getItem(ADMIN_KEY_STORAGE) || '';
    if (adminKey) headers['x-admin-key'] = adminKey;
    if (options.body !== undefined && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
        cache: 'no-store',
        ...options,
        headers
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const error = new Error(data?.error || `Request failed (${response.status})`);
        error.status = response.status;
        throw error;
    }
    return data;
}

function ensureAdminKey() {
    const isLocal = window.location.protocol === 'file:'
        || window.location.hostname === 'localhost'
        || window.location.hostname === '127.0.0.1';
    if (isLocal) {
        localStorage.setItem(ADMIN_KEY_STORAGE, 'local-admin-key');
        return;
    }

    let key = localStorage.getItem(ADMIN_KEY_STORAGE) || '';
    if (!key) {
        key = window.prompt('Enter the Render ADMIN_KEY:')?.trim() || '';
        if (key) localStorage.setItem(ADMIN_KEY_STORAGE, key);
    }
}

/**
 * Backend-connected admin service.
 */
const AdminService = {
    async loadPoems() {
        return apiRequest('/api/admin/poems');
    },

    async createPoem(data, payload) {
        const result = await apiRequest('/api/admin/poems', {
            method: 'POST',
            body: JSON.stringify({
                title: payload.title,
                authorName: payload.authorName,
                authorRole: payload.authorRole,
                readTime: payload.readTime,
                coverGradient: payload.coverGradient,
                body: payload.body
            })
        });

        data.poems.unshift(result.poem);
        return result.poem;
    },

    async deletePoem(data, poemId) {
        await apiRequest(`/api/admin/poems/${encodeURIComponent(poemId)}`, {
            method: 'DELETE'
        });
        data.poems = data.poems.filter((p) => p.id !== poemId);
    }
};

const state = {
    data: null,
    loadError: null,
    readTimeEditedManually: false
};

const form = document.getElementById('admin-poem-form');
const titleInput = document.getElementById('poem-title-input');
const authorInput = document.getElementById('poem-author-input');
const roleInput = document.getElementById('poem-role-input');
const readTimeInput = document.getElementById('poem-readtime-input');
const gradientPicker = document.getElementById('gradient-picker');
const gradientInput = document.getElementById('poem-gradient-input');
const stanzasInput = document.getElementById('poem-stanzas-input');
const clearFormBtn = document.getElementById('clear-form-btn');
const publishedList = document.getElementById('published-poems-list');
const toastEl = document.getElementById('toast');

let toastTimer = null;

function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toastEl.hidden = true;
    }, 2600);
}

function renderGradientPicker() {
    gradientPicker.innerHTML = GRADIENT_PRESETS.map((preset, index) => {
        const isSelected = gradientInput.value === preset.value || (index === 0 && !gradientInput.value);
        return `
            <button
                type="button"
                class="gradient-swatch ${isSelected ? 'selected' : ''}"
                style="background:${escapeHtml(preset.value)}"
                data-gradient="${escapeHtml(preset.value)}"
                role="radio"
                aria-checked="${isSelected ? 'true' : 'false'}"
                title="${escapeHtml(preset.label)}"
            >
                <span>${escapeHtml(preset.label)}</span>
            </button>
        `;
    }).join('');
}

function renderPublishedList() {
    if (state.loadError) {
        publishedList.innerHTML = `<p class="no-comments-note">${escapeHtml(state.loadError)}</p>`;
        return;
    }

    const poems = state.data?.poems || [];
    if (!poems.length) {
        publishedList.innerHTML = '<p class="no-comments-note">No poems published yet. Create your first poem on the left.</p>';
        return;
    }

    publishedList.innerHTML = poems
        .map((poem) => {
            const shareHref = `index.html?poem=${encodeURIComponent(poem.id)}`;
            return `
                <article class="published-item" data-poem-id="${escapeHtml(poem.id)}">
                    <div class="published-swatch" style="background:${escapeHtml(poem.coverGradient)}">
                        <span class="published-collection">${escapeHtml(poem.collection)}</span>
                        <h3>${escapeHtml(poem.title)}</h3>
                    </div>
                    <div class="published-meta">
                        <span>${poem.stanzas.length} ${poem.stanzas.length === 1 ? 'stanza' : 'stanzas'}</span>
                        <span>·</span>
                        <span>${poem.likes} likes</span>
                        <span>·</span>
                        <span>${poem.comments.length} comments</span>
                    </div>
                    <div class="published-slug">
                        <code>?poem=${escapeHtml(poem.id)}</code>
                    </div>
                    <div class="published-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-action="copy-link" data-poem-id="${escapeHtml(poem.id)}">
                            Copy Link
                        </button>
                        <a class="btn btn-ghost btn-sm" href="${escapeHtml(shareHref)}" target="_blank" rel="noopener">
                            Open
                        </a>
                        <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-poem" data-poem-id="${escapeHtml(poem.id)}">
                            Delete
                        </button>
                    </div>
                </article>
            `;
        })
        .join('');
}

readTimeInput.addEventListener('input', () => {
    state.readTimeEditedManually = readTimeInput.value.trim().length > 0;
});

stanzasInput.addEventListener('input', () => {
    if (!state.readTimeEditedManually) {
        readTimeInput.value = estimateReadTime(stanzasInput.value);
    }
});

gradientPicker.addEventListener('click', (event) => {
    const swatch = event.target.closest('.gradient-swatch');
    if (!swatch) return;

    gradientInput.value = swatch.dataset.gradient;
    renderGradientPicker();
});

clearFormBtn.addEventListener('click', () => {
    state.readTimeEditedManually = false;
    setTimeout(() => {
        gradientInput.value = GRADIENT_PRESETS[0].value;
        renderGradientPicker();
    }, 0);
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.data) {
        showToast('Backend not connected yet');
        return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
        const created = await AdminService.createPoem(state.data, {
            title: titleInput.value,
            authorName: authorInput.value,
            authorRole: roleInput.value,
            readTime: readTimeInput.value,
            coverGradient: gradientInput.value,
            body: stanzasInput.value
        });

        const shareUrl = getShareUrl(created.id);
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(shareUrl).catch(() => {});
        }

        form.reset();
        authorInput.value = 'Esther Ishaku';
        roleInput.value = 'Poet · Admin';
        readTimeInput.value = '2 min read';
        gradientInput.value = GRADIENT_PRESETS[0].value;
        state.readTimeEditedManually = false;

        renderGradientPicker();
        renderPublishedList();
        showToast(`Published & copied link: ?poem=${created.id}`);
    } catch (err) {
        showToast(err.message || 'Failed to publish poem');
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
});

publishedList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || !state.data) return;

    const { action, poemId } = button.dataset;

    if (action === 'copy-link') {
        const shareUrl = getShareUrl(poemId);
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(shareUrl).catch(() => {});
        }
        showToast(`Copied link: ?poem=${poemId}`);
        return;
    }

    if (action === 'delete-poem') {
        button.disabled = true;
        try {
            await AdminService.deletePoem(state.data, poemId);
            renderPublishedList();
            showToast('Poem removed');
        } catch (err) {
            button.disabled = false;
            showToast(err.message || 'Failed to delete poem');
        }
    }
});

(async function init() {
    renderGradientPicker();
    try {
        ensureAdminKey();
        state.data = await AdminService.loadPoems();
    } catch (err) {
        state.loadError = `Unable to reach the server (run npm start). ${err.message}`;
    }
    renderPublishedList();
})();

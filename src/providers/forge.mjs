// Gitea and Forgejo share the repository API. Only enrich repository roots.
export function forgePage(href, flavor) {
    try {
        const url = new URL(href);
        if (!['http:', 'https:'].includes(url.protocol) || !['gitea', 'forgejo', 'codeberg'].includes(flavor) || url.username || url.password || url.port) {
            return null;
        }

        const parts = url.pathname.replace(/\/+$/, '').slice(1).split('/').map(decodeURIComponent);
        if (
            parts.length !== 2
            || parts.some((part) => !/^[\w.-]+$/.test(part) || ['.', '..', '-'].includes(part))
            || ['api', 'explore', 'user', 'org', 'admin', 'repo', 'assets', 'attachments', 'avatars', 'repo-avatars'].includes(parts[0].toLowerCase())
        ) {
            return null;
        }

        const project = parts.join('/');
        return {
            project,
            origin: url.origin,
            flavor,
            endpoint: `${url.origin}/api/v1/repos/${parts.map(encodeURIComponent).join('/')}`,
        };
    } catch {
        return null;
    }
}

export function forgeAvatar(value, origin) {
    if (typeof value !== 'string' || !value) return null;

    try {
        const url = new URL(value, origin);
        return url.protocol === 'https:' && url.origin === origin && !url.username && !url.password && !url.port
            ? url.href
            : null;
    } catch {
        return null;
    }
}

export function forgeDetails(page, data) {
    if (typeof data.full_name !== 'string' || data.full_name.toLowerCase() !== page.project.toLowerCase() || typeof data.name !== 'string') {
        throw new Error('Invalid forge repository response');
    }

    const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
    const stats = [];

    for (const [value, label, icon] of [[data.stars_count, 'stars', 'stars'], [data.forks_count, 'forks', 'forks']]) {
        if (Number.isSafeInteger(value) && value >= 0) stats.push({ icon, text: `${compact.format(value)} ${label}` });
    }

    if (typeof data.language === 'string' && data.language) stats.push({ icon: 'language', text: data.language });

    return {
        version: 1,
        description: typeof data.description === 'string' ? data.description : '',
        avatarUrl: forgeAvatar(data.avatar_url, page.origin) || forgeAvatar(data.owner?.avatar_url, page.origin),
        date: data.updated_at,
        createdAt: data.created_at,
        stats,
        badges: [
            data.archived ? 'Archived' : '',
            data.fork ? 'Fork' : '',
            data.mirror ? 'Mirror' : '',
            data.template ? 'Template' : '',
        ].filter(Boolean),
        topics: Array.isArray(data.topics) ? data.topics.filter((topic) => typeof topic === 'string') : [],
    };
}

export function instancePage(href, flavor) {
    let host;
    try {
        host = new URL(href).hostname;
    } catch {
        return null;
    }

    // Dedicated providers retain their existing branding and cache entries.
    if (['codeberg.org', 'github.com', 'www.github.com', 'gitlab.com'].includes(host)) return null;
    return forgePage(href, flavor || (host === 'gitea.com' ? 'gitea' : undefined));
}

export function embedFlavor(value) {
    if (value === undefined) return undefined;
    if (!['gitea', 'forgejo', 'gitlab'].includes(value)) {
        throw new Error('embed flavor must be "gitea", "forgejo" or "gitlab".');
    }

    return value;
}

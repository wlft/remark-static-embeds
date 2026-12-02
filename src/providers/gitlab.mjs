// GitLab.com is automatic; custom instances require flavor="gitlab".
// GitLab namespaces can contain multiple subgroup segments.
export function gitlabPage(href, flavor) {
    try {
        const url = new URL(href);
        if (
            !['http:', 'https:'].includes(url.protocol)
            || (url.hostname !== 'gitlab.com' && (flavor !== 'gitlab' || ['github.com', 'www.github.com', 'codeberg.org', 'gitea.com'].includes(url.hostname)))
            || url.username
            || url.password
            || url.port
        ) {
            return null;
        }

        const parts = url.pathname.replace(/\/+$/, '').slice(1).split('/').map(decodeURIComponent);
        if (
            parts.length < 2
            || parts.some((part) => !/^[\w.-]+$/.test(part) || ['.', '..', '-'].includes(part))
            || ['groups', 'users', 'explore', 'help', 'dashboard', 'admin', 'api', 'search', 'projects', 'profile', 'snippets'].includes(parts[0])
        ) {
            return null;
        }

        const project = parts.join('/');
        return {
            project,
            origin: url.origin,
            href: `${url.origin}/${parts.map(encodeURIComponent).join('/')}`,
            endpoint: `${url.origin}/api/v4/projects/${encodeURIComponent(project)}?license=true`,
        };
    } catch {
        return null;
    }
}

export function gitlabAvatar(value, origin = 'https://gitlab.com') {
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

export function gitlabDetails(page, data) {
    if (data.path_with_namespace !== page.project || typeof data.name !== 'string') {
        throw new Error('Invalid GitLab project response');
    }

    const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
    const stats = [];

    for (const [value, label, icon] of [[data.star_count, 'stars', 'stars'], [data.forks_count, 'forks', 'forks']]) {
        if (Number.isSafeInteger(value) && value >= 0) stats.push({ icon, text: `${compact.format(value)} ${label}` });
    }

    if (data.license?.key || data.license?.name) {
        stats.push({ icon: 'license', text: data.license.key?.toUpperCase() || data.license.name });
    }

    return {
        version: 2,
        title: data.name_with_namespace || data.name,
        description: typeof data.description === 'string' ? data.description : '',
        avatarUrl: gitlabAvatar(data.avatar_url, page.origin) || gitlabAvatar(data.namespace?.avatar_url, page.origin),
        avatarType: data.namespace?.kind === 'group' ? 'Organization' : 'User',
        date: data.last_activity_at,
        createdAt: data.created_at,
        stats,
        badges: [data.archived ? 'Archived' : '', data.forked_from_project ? 'Fork' : ''].filter(Boolean),
        topics: Array.isArray(data.topics) ? data.topics.filter((topic) => typeof topic === 'string') : [],
    };
}

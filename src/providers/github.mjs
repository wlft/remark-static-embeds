// Classify only github.com repository URLs. Never guess where a slash-bearing
// branch ends and its file path begins; preserve that entire suffix.
export function githubPage(href) {
    let url;
    try {
        url = new URL(href);
    } catch {
        return null;
    }

    if (!['http:', 'https:'].includes(url.protocol) || !['github.com', 'www.github.com'].includes(url.hostname) || url.username || url.password || url.port) {
        return null;
    }

    let parts;
    try {
        parts = url.pathname.replace(/\/+$/, '').slice(1).split('/').map(decodeURIComponent);
    } catch {
        return null;
    }

    const [owner, repo, route, ...rest] = parts;
    if (!/^[\w-]+$/.test(owner ?? '') || !/^[\w.-]+$/.test(repo ?? '') || ['.', '..'].includes(repo)) return null;

    const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const suffix = rest.join('/');
    let kind;
    let label;
    let detail;
    let endpoint;

    if (!route) {
        kind = 'repository';
        label = 'Repository';
        detail = '';
        endpoint = base;
    } else if (route === 'releases' && rest[0] === 'tag' && rest.length > 1) {
        kind = 'release';
        label = 'Release';
        detail = rest.slice(1).join('/');
        endpoint = `${base}/releases/tags/${encodeURIComponent(detail)}`;
    } else if (route === 'releases' && suffix === 'latest') {
        kind = 'release';
        label = 'Latest release';
        detail = '';
        endpoint = `${base}/releases/latest`;
    } else if (['issues', 'pull', 'discussions'].includes(route) && /^\d+$/.test(rest[0] ?? '')) {
        kind = route === 'pull' ? 'pull' : route === 'issues' ? 'issue' : 'discussion';
        label = { pull: 'Pull request', issue: 'Issue', discussion: 'Discussion' }[kind];
        detail = `#${rest[0]}`;
        if (rest.length === 1 && kind !== 'discussion') {
            endpoint = `${base}/${kind === 'pull' ? 'pulls' : 'issues'}/${rest[0]}`;
        }
    } else if (route === 'commit' && /^[a-f\d]{7,40}$/i.test(suffix)) {
        kind = 'commit';
        label = 'Commit';
        detail = suffix.slice(0, 7);
        endpoint = `${base}/commits/${suffix}`;
    } else if (['blob', 'tree', 'compare'].includes(route) && suffix) {
        kind = route;
        label = { blob: 'File', tree: 'Directory / branch', compare: 'Comparison' }[route];
        detail = suffix;
    } else {
        kind = 'page';
        label = {
            releases: 'Releases',
            issues: 'Issues',
            pull: 'Pull requests',
            pulls: 'Pull requests',
            actions: 'Actions',
            wiki: 'Wiki',
            discussions: 'Discussions',
            tags: 'Tags',
            branches: 'Branches',
        }[route] || 'Repository page';
        detail = [route, ...rest].join('/');
    }

    return { owner, repo, kind, label, detail, endpoint };
}

const excerpt_of = (body) => (
    typeof body === 'string'
        ? body
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
            .replace(/<[^>]*>/g, '')
            .replace(/[#*_`~]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 400)
        : ''
);

const format_count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n.toLocaleString('en-US') : null);
const compact_count = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export function githubAvatar(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname === 'avatars.githubusercontent.com' && !url.username && !url.password && !url.port
            ? url.href
            : null;
    } catch {
        return null;
    }
}

export function githubRepositoryUrl(repo) {
    if (typeof repo !== 'string' || !/^[a-z\d](?:[a-z\d-]*[a-z\d])?\/[a-z\d_.-]+$/i.test(repo) || /\/(?:\.|\.\.)$/.test(repo)) {
        return null;
    }

    return `https://github.com/${repo}`;
}

export function githubRepositoryDetails(data) {
    if (!data?.owner || typeof data.stargazers_count !== 'number') {
        throw new Error('Invalid repository response');
    }

    const stats = [
        ['stars', data.stargazers_count, 'stars'],
        ['forks', data.forks_count, 'forks'],
        ['license', data.license?.spdx_id || 'No license'],
        ['language', data.language],
        ['watchers', data.subscribers_count, 'watching'],
    ].flatMap(([icon, value, label]) => {
        if (label) return Number.isSafeInteger(value) && value >= 0 ? [{ icon, text: `${compact_count.format(value)} ${label}` }] : [];
        return typeof value === 'string' && value ? [{ icon, text: value }] : [];
    });

    const badges = [
        ['archived', 'Archived', data.archived],
        ['forks', 'Fork', data.fork],
        ['template', 'Template', data.is_template],
    ].filter(([, , active]) => active === true).map(([icon, text]) => ({ icon, text }));

    return {
        description: data.description,
        avatarType: data.owner.type,
        avatarUrl: githubAvatar(data.owner.avatar_url),
        stats,
        badges,
        topics: Array.isArray(data.topics) ? data.topics.filter((topic) => typeof topic === 'string') : [],
        pushedAt: data.pushed_at,
        createdAt: data.created_at,
    };
}

export function githubDetails(page, data) {
    const badges = [];
    let title;
    let description;
    let author;
    let date;

    if (page.kind === 'repository') {
        title = data.full_name;
        description = data.description;
        if (format_count(data.stargazers_count)) badges.push(`${format_count(data.stargazers_count)} stars`);
        if (format_count(data.forks_count)) badges.push(`${format_count(data.forks_count)} forks`);
        if (data.language) badges.push(data.language);
    } else if (page.kind === 'release') {
        title = data.name || data.tag_name;
        description = excerpt_of(data.body);
        author = data.author?.login;
        date = data.published_at;
        if (data.tag_name) badges.push(data.tag_name);
        if (data.prerelease) badges.push('Pre-release');
        if (Array.isArray(data.assets)) badges.push(`${data.assets.length} assets`);
    } else if (page.kind === 'issue' || page.kind === 'pull') {
        title = data.title;
        description = excerpt_of(data.body);
        author = data.user?.login;
        date = data.created_at;
        badges.push(data.merged_at ? 'Merged' : data.draft ? 'Draft' : data.state === 'closed' ? 'Closed' : data.state === 'open' ? 'Open' : '');
        if (format_count(data.comments)) badges.push(`${format_count(data.comments)} comments`);
        if (page.kind === 'pull' && data.base?.label && data.head?.label) {
            badges.push(`${data.head.label} → ${data.base.label}`);
        }
    } else if (page.kind === 'commit') {
        const message = data.commit?.message || '';
        title = message.split('\n')[0];
        description = excerpt_of(message.split('\n').slice(1).join('\n'));
        author = data.author?.login || data.commit?.author?.name;
        date = data.commit?.author?.date;
        if (format_count(data.stats?.additions)) badges.push(`+${format_count(data.stats.additions)}`);
        if (format_count(data.stats?.deletions)) badges.push(`−${format_count(data.stats.deletions)}`);
    }

    const actor = page.kind === 'issue' || page.kind === 'pull'
        ? data.user
        : page.kind === 'repository'
            ? data.owner
            : data.author;

    return {
        title,
        description,
        author,
        date,
        avatarLogin: actor?.login,
        avatarType: actor?.type || null,
        avatarUrl: githubAvatar(actor?.avatar_url),
        badges: badges.filter(Boolean).map(String),
    };
}

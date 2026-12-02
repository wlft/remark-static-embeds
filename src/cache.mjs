import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { defaultCachePath, embedKey, normalizeComponent, parsePage } from './metadata.mjs';
import { githubAvatar, githubDetails, githubPage, githubRepositoryDetails, githubRepositoryUrl } from './providers/github.mjs';
import { gitlabDetails, gitlabPage } from './providers/gitlab.mjs';
import { codebergDetails, codebergPage } from './providers/codeberg.mjs';
import { embedFlavor, forgeDetails, instancePage } from './providers/forge.mjs';

export const DEFAULT_USER_AGENT = 'Mozilla/5.0 (compatible; remark-static-embeds/0.1)';

function resolve_cache_path(cache_path) {
    return cache_path ?? defaultCachePath();
}

export async function readCache(cache_path) {
    const target_path = resolve_cache_path(cache_path);

    try {
        const value = JSON.parse(await readFile(target_path, 'utf8'));
        if (value.version !== 1 || !value.entries || Array.isArray(value.entries)) {
            throw new Error('Expected version 1 and entries object');
        }
        return value;
    } catch (error) {
        if (error.code === 'ENOENT') return { version: 1, entries: {} };
        throw new Error(`Cannot read embed cache. Fix or delete it to refetch: ${error.message}`);
    }
}

async function write_cache(cache_path, cache) {
    const file = cache_path instanceof URL ? fileURLToPath(cache_path) : cache_path;
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${crypto.randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(cache, null, 2) + '\n');
    await rename(temporary, file);
}

// Reject local targets, including redirects, and bound response sizes and request duration.
export async function publicTarget(href) {
    const url = new URL(href);
    const host = url.hostname.replace(/^\[|\]$/g, '');

    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol) || !['', '80', '443'].includes(url.port)) {
        throw new Error('Unsupported metadata URL');
    }

    const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });

    if (!addresses.length || addresses.some(({ address }) => {
        if (isIP(address) === 6) return !/^[23][0-9a-f]{3}:/i.test(address);

        const [a, b] = address.split('.').map(Number);
        return (
            a === 0
            || a === 10
            || a === 127
            || a >= 224
            || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168)
            || (a === 100 && b >= 64 && b <= 127)
        );
    })) {
        throw new Error('Metadata URL must resolve to a public address');
    }
}

export function buildRequestHeaders(href, { env = process.env, userAgent: user_agent = DEFAULT_USER_AGENT } = {}) {
    const headers = { 'User-Agent': user_agent };
    const token = String(env.GITHUB_TOKEN ?? '').trim();

    if (token && new URL(href).hostname === 'api.github.com') {
        headers.Authorization = `Bearer ${token}`;
        headers.Accept = 'application/vnd.github+json';
    }

    return headers;
}

export async function fetchDocument(href, {
    maxBytes: max_bytes = 1024 * 1024,
    timeoutMs: timeout_ms = 10000,
    userAgent: user_agent = DEFAULT_USER_AGENT,
    env = process.env,
} = {}) {
    const signal = AbortSignal.timeout(timeout_ms);

    for (let redirects = 0; redirects <= 5; redirects++) {
        await publicTarget(href);
        const response = await fetch(href, {
            redirect: 'manual',
            signal,
            headers: buildRequestHeaders(href, { env, userAgent: user_agent }),
        });

        if ([301, 302, 303, 307, 308].includes(response.status)) {
            await response.body?.cancel();
            href = new URL(response.headers.get('location'), href).href;
            continue;
        }

        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`HTTP ${response.status}`);
        }

        let length = 0;
        const chunks = [];
        for await (const chunk of response.body) {
            length += chunk.length;
            if (length > max_bytes) throw new Error('Metadata response is too large');
            chunks.push(chunk);
        }

        return { text: Buffer.concat(chunks).toString('utf8'), href };
    }

    throw new Error('Too many redirects');
}

export async function fetchMetadata(href, fetcher, { flavor, userAgent: user_agent = DEFAULT_USER_AGENT, env = process.env } = {}) {
    embedFlavor(flavor);
    const run_fetch = fetcher ?? ((target, options) => fetchDocument(target, { userAgent: user_agent, env, ...options }));

    const github = githubPage(href);
    const gitlab = gitlabPage(href, flavor);
    const codeberg = codebergPage(href);
    const forge = instancePage(href, flavor);

    let forge_data;
    if (forge) {
        try {
            const document = await run_fetch(forge.endpoint);
            forge_data = forgeDetails(forge, JSON.parse(document.text));
        } catch { /* API failures retain OG/link fallbacks. */ }
    }

    let codeberg_data;
    if (codeberg) {
        try {
            const document = await run_fetch(codeberg.endpoint);
            codeberg_data = codebergDetails(codeberg, JSON.parse(document.text));
        } catch { /* API failures retain OG/link fallbacks. */ }
    }

    let gitlab_data;
    if (gitlab) {
        try {
            const document = await run_fetch(gitlab.endpoint);
            gitlab_data = gitlabDetails(gitlab, JSON.parse(document.text));
        } catch { /* API failures retain OG/link fallbacks. */ }
    }

    let github_data;
    if (github?.endpoint) {
        try {
            const document = await run_fetch(`https://api.github.com${github.endpoint}`);
            github_data = githubDetails(github, JSON.parse(document.text));
        } catch { /* Public API limits or missing resources still get OG/link fallbacks. */ }
    }

    if (github && !github_data?.avatarLogin) {
        let avatar_type = null;
        let avatar_url = null;
        try {
            const profile = await run_fetch(`https://api.github.com/users/${encodeURIComponent(github.owner)}`);
            const account = JSON.parse(profile.text);
            if (['User', 'Organization', 'Bot'].includes(account.type)) avatar_type = account.type;
            avatar_url = githubAvatar(account.avatar_url);
        } catch { /* The image still works when account metadata is unavailable. */ }
        github_data = { ...github_data, avatarLogin: github.owner, avatarType: avatar_type, avatarUrl: avatar_url };
    }

    let page;
    try {
        page = await run_fetch(href);
    } catch (error) {
        if (!github && !gitlab && !codeberg && !forge) throw error;
        page = { href, text: '' };
    }

    const { inline, linked, ...meta } = parsePage(page.text, page.href);
    let component = null;

    if (inline !== undefined) {
        try {
            component = normalizeComponent(JSON.parse(inline), page.href);
        } catch { /* Malformed inline JSON falls back to linked JSON or OG. */ }
    }

    if (!component && linked) {
        const host = new URL(page.href).hostname;
        const target = new URL(linked).hostname;
        if (target === host || target.endsWith(`.${host}`) || host.endsWith(`.${target}`)) {
            try {
                const document = await run_fetch(linked, { maxBytes: 64 * 1024 });
                const final_host = new URL(document.href).hostname;
                if (final_host === host || final_host.endsWith(`.${host}`) || host.endsWith(`.${final_host}`)) {
                    component = normalizeComponent(JSON.parse(document.text), page.href);
                }
            } catch { /* OG metadata remains useful when linked JSON fails. */ }
        }
    }

    return {
        ...meta,
        ...(github ? { github: github_data || {} } : {}),
        ...(gitlab ? { gitlab: gitlab_data || { version: 2 } } : {}),
        ...(codeberg ? { codeberg: codeberg_data || { version: 1 } } : {}),
        ...(forge ? { forge: forge_data || { version: 1 } } : {}),
        component,
        resolvedUrl: page.href,
        fetchedAt: new Date().toISOString(),
    };
}

export async function populateCache(urls, {
    cachePath: cache_path,
    path,
    fetcher,
    userAgent: user_agent = DEFAULT_USER_AGENT,
    env = process.env,
    warn = console.warn,
} = {}) {
    const target_path = resolve_cache_path(cache_path ?? path);
    const run_metadata = fetcher ?? ((url, unused, options) => fetchMetadata(url, undefined, { userAgent: user_agent, env, ...options }));
    const cache = await readCache(target_path);
    const updates = {};

    // Serialize writes once, after fetching missing entries; existing URLs never expire.
    const requests = new Map(urls.map((request) => {
        const { url: href, flavor } = typeof request === 'string' ? { url: request } : request;
        embedFlavor(flavor);
        return [embedKey(href, flavor), { url: embedKey(href), flavor }];
    }));

    for (const [key, { url, flavor }] of requests) {
        if (
            Object.hasOwn(cache.entries, key)
            && (!githubPage(url) || Object.hasOwn(cache.entries[key].github || {}, 'avatarUrl'))
            && (!gitlabPage(url, flavor) || cache.entries[key].gitlab?.version === 2)
            && (!codebergPage(url) || cache.entries[key].codeberg?.version === 1)
            && (!instancePage(url, flavor) || cache.entries[key].forge?.version === 1)
        ) {
            continue;
        }

        try {
            updates[key] = await run_metadata(url, undefined, { flavor });
        } catch (error) {
            warn(`Embed ${url}: ${error.message}. Saving a link fallback; delete the cache entry to retry.`);
            updates[key] = {
                title: new URL(url).hostname,
                site: new URL(url).hostname,
                error: String(error.message),
                fetchedAt: new Date().toISOString(),
            };
        }
    }

    if (!Object.keys(updates).length) return cache;

    const latest = await readCache(target_path);
    Object.assign(latest.entries, updates);
    await write_cache(target_path, latest);
    return latest;
}

export async function refreshGithubRepositories(repositories, {
    cachePath: cache_path,
    path,
    fetcher,
    userAgent: user_agent = DEFAULT_USER_AGENT,
    env = process.env,
} = {}) {
    const target_path = resolve_cache_path(cache_path ?? path);
    const run_fetch = fetcher ?? ((href, options) => fetchDocument(href, { userAgent: user_agent, env, ...options }));

    const keys = [...new Set(repositories.map((repo) => {
        if (!githubRepositoryUrl(repo)) throw new Error(`Invalid GitHub repository: ${repo}`);
        return repo.toLowerCase();
    }))].sort();

    const snapshots = {};
    const failures = [];

    for (const repo of keys) {
        try {
            const document = await run_fetch(`https://api.github.com/repos/${repo}`);
            snapshots[repo] = githubRepositoryDetails(JSON.parse(document.text));
        } catch (error) {
            failures.push(`${repo}: ${error.message}`);
        }
    }

    if (Object.keys(snapshots).length) {
        const cache = await readCache(target_path);
        const previous = cache.githubRepositories || {};
        const updated = { ...previous, ...snapshots };
        if (JSON.stringify(previous) !== JSON.stringify(updated)) {
            cache.githubRepositories = updated;
            await write_cache(target_path, cache);
        }
    }

    if (failures.length) throw new Error(failures.join('\n'));
    return keys.length;
}

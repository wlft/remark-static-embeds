import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import stringify from 'rehype-stringify';
import remarkStaticEmbeds, {
    codebergAvatar,
    codebergPage,
    embedKey,
    fetchMetadata,
    forgeAvatar,
    gitlabAvatar,
    gitlabPage,
    instancePage,
    populateCache,
    publicTarget,
    renderEmbed,
} from '../src/index.mjs';

const to_html = (url, meta) => unified().use(stringify).stringify({ type: 'root', children: [renderEmbed(url, meta)] });
const render_md = async (source, cache_path) => String(
    await unified()
        .use(remarkParse)
        .use(remarkDirective)
        .use(remarkStaticEmbeds, { cachePath: cache_path })
        .use(remarkRehype)
        .use(stringify)
        .process(source),
);

test('GitLab roots support nested groups, custom flavor, and restrict avatars', async (t) => {
    const href = 'https://gitlab.com/gitlab-org/gitlab';
    assert.equal(gitlabPage('https://gitlab.com/a/b/c/?x=1#readme').endpoint, 'https://gitlab.com/api/v4/projects/a%2Fb%2Fc?license=true');
    for (const url of ['https://gitlab.com/a', 'https://gitlab.com/a/b/-/issues/1', 'https://gitlab.com/groups/a', 'https://gitlab.com.evil.test/a/b', 'https://user@gitlab.com/a/b']) {
        assert.equal(gitlabPage(url), null, url);
    }
    assert.equal(gitlabAvatar('/uploads/avatar.png'), 'https://gitlab.com/uploads/avatar.png');
    assert.equal(gitlabAvatar('javascript:alert(1)'), null);

    const url = `${href}?tab=readme#top`;
    const meta = await fetchMetadata(url, async (target) => ({
        href: target,
        text: target.includes('/api/v4/')
            ? JSON.stringify({
                path_with_namespace: 'gitlab-org/gitlab',
                name: 'GitLab',
                description: 'Build <things>',
                star_count: 1234,
                forks_count: 0,
                topics: ['ruby'],
                license: { key: 'mit', name: 'MIT License' },
                namespace: { kind: 'group' },
                created_at: '2020-01-02T00:00:00Z',
                avatar_url: '/uploads/avatar.png',
                last_activity_at: '2026-11-06T01:00:00Z',
                archived: true,
            })
            : '<title>Generic title</title>',
    }));

    const output = to_html(url, meta);
    for (const value of ['gitlab-org', '1.2K stars', '0 forks', 'MIT', 'ruby', 'Archived', 'data-owner-type="Organization"', 'https://gitlab.com/uploads/avatar.png', '?tab=readme#top']) {
        assert.ok(output.includes(value), value);
    }
    assert.doesNotMatch(output, /Generic title|<things>/);

    const dir = await mkdtemp(join(tmpdir(), 'gitlab-instance-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const cache_path = join(dir, 'cache.json');
    const custom_url = 'https://git.example.org/group/subgroup/project?tab=readme';
    await writeFile(cache_path, JSON.stringify({
        version: 1,
        entries: { [custom_url]: { title: 'Generic preview' } },
    }));

    const fetcher = (target, unused, options) => fetchMetadata(target, async (next) => ({
        href: next,
        text: next.includes('/api/v4/')
            ? JSON.stringify({
                path_with_namespace: 'group/subgroup/project',
                name: 'project',
                description: 'Instance project',
                star_count: 12,
                forks_count: 0,
                namespace: { kind: 'group', avatar_url: '/uploads/group.png' },
                topics: ['tools'],
            })
            : '<title>Page title</title>',
    }), options);

    await populateCache([{ url: custom_url, flavor: 'gitlab' }], { cachePath: cache_path, fetcher });
    const flavored = await render_md(`::embed{url="${custom_url}#top" flavor="gitlab"}`, cache_path);
    assert.match(flavored, /gitlab-page-embed/);
    assert.match(flavored, /Instance project/);
    assert.match(await render_md(`::embed{url="${custom_url}"}`, cache_path), /Generic preview/);
});

test('Codeberg roots enrich API metadata and reject subpages or unsafe avatars', async (t) => {
    const href = 'https://codeberg.org/forgejo/forgejo';
    assert.equal(codebergPage(`${href}/?x=1#readme`).endpoint, 'https://codeberg.org/api/v1/repos/forgejo/forgejo');
    assert.equal(codebergPage(`${href}/src/branch/main`), null);
    assert.equal(codebergAvatar('/avatars/abc'), 'https://codeberg.org/avatars/abc');
    assert.equal(codebergAvatar('//evil.test/avatar'), null);

    const meta = await fetchMetadata(href, async (target) => ({
        href: target,
        text: target.includes('/api/v1/')
            ? JSON.stringify({
                full_name: 'forgejo/forgejo',
                name: 'forgejo',
                description: 'Forgejo repo',
                stars_count: 1234,
                forks_count: 0,
                language: 'Go',
                topics: ['git'],
                created_at: '2020-01-02T00:00:00Z',
                avatar_url: '/repo-avatars/abc',
                updated_at: '2026-11-06T01:00:00Z',
                archived: true,
                fork: true,
                mirror: true,
                template: true,
            })
            : '<title>Generic</title>',
    }));

    const output = to_html(href, meta);
    for (const value of ['forgejo', '1.2K stars', 'Go', 'Archived', 'Fork', 'Mirror', 'Template', 'aria-label="Codeberg"']) {
        assert.ok(output.includes(value), value);
    }

    const dir = await mkdtemp(join(tmpdir(), 'codeberg-embeds-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const cache_path = join(dir, 'cache.json');
    await writeFile(cache_path, JSON.stringify({ version: 1, entries: { [href]: { title: 'old' } } }));

    let calls = 0;
    const options = {
        cachePath: cache_path,
        fetcher: async () => {
            calls++;
            return fetchMetadata(href, async () => { throw new Error('unavailable'); });
        },
    };
    await populateCache([href, `${href}#top`], options);
    await populateCache([href], options);
    assert.equal(calls, 1);
});

test('Gitea and Forgejo flavors remain isolated in cache and validate flavor names', async (t) => {
    const url = 'https://git.example.org/team/project';
    assert.equal(instancePage('https://gitea.com/team/project').flavor, 'gitea');
    assert.equal(instancePage(url), null);
    assert.equal(forgeAvatar('/avatars/team', 'https://git.example.org'), 'https://git.example.org/avatars/team');
    assert.equal(forgeAvatar('//evil.test/avatar', 'https://git.example.org'), null);

    const dir = await mkdtemp(join(tmpdir(), 'forge-embeds-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const cache_path = join(dir, 'cache.json');
    await writeFile(cache_path, JSON.stringify({ version: 1, entries: { [url]: { title: 'Generic title' } } }));

    const repo = {
        full_name: 'team/project',
        name: 'project',
        description: 'Repository copy',
        stars_count: 100,
        forks_count: 0,
        language: 'Rust',
        topics: ['tools'],
        owner: { avatar_url: '/avatars/team' },
    };

    const fetcher = (href, unused, options) => fetchMetadata(href, async (target) => ({
        href: target,
        text: target.includes('/api/v1/') ? JSON.stringify(repo) : '<title>Page title</title>',
    }), options);

    const requests = ['gitea', 'forgejo'].flatMap((flavor) => [{ url, flavor }, { url: `${url}#readme`, flavor }]);
    const cache = await populateCache(requests, { cachePath: cache_path, fetcher });
    assert.equal(cache.entries[url].title, 'Generic title');

    for (const flavor of ['gitea', 'forgejo']) {
        assert.equal(cache.entries[embedKey(url, flavor)].forge.description, 'Repository copy');
        const enriched = await render_md(`::embed{url="${url}#top" flavor="${flavor}"}`, cache_path);
        assert.match(enriched, /forge-page-embed/);
        assert.match(enriched, /Repository copy/);
        assert.match(enriched, /100 stars/);
        assert.match(enriched, new RegExp(`data-repository-provider="${flavor === 'gitea' ? 'Gitea' : 'Forgejo'}"`));
    }

    await assert.rejects(render_md(`::embed{url="${url}" flavor="forejo"}`, cache_path), /flavor must be/);
    await assert.rejects(publicTarget('http://127.0.0.1/api/v1/repos/a/b'), /public address/);
});

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fromHtml } from 'hast-util-from-html';
import { h } from 'hastscript';
import { visit } from 'unist-util-visit';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import stringify from 'rehype-stringify';
import {
    fetchMetadata,
    githubPage,
    readCache,
    refreshGithubRepositories,
    remarkGithubCards,
    renderEmbed,
} from '../src/index.mjs';

const html = (href, meta) => unified().use(stringify).stringify({ type: 'root', children: [renderEmbed(href, meta)] });
const render_github = async (source, options) => String(
    await unified()
        .use(remarkParse)
        .use(remarkDirective)
        .use(remarkGithubCards, options)
        .use(remarkRehype)
        .use(stringify)
        .process(source),
);

test('GitHub route classification preserves encoded tags and slash-bearing refs without trusting lookalike hosts', () => {
    const release = githubPage('https://github.com/a/b/releases/tag/release%2Fv2');
    assert.equal(release.detail, 'release/v2');
    assert.equal(release.endpoint, '/repos/a/b/releases/tags/release%2Fv2');
    assert.equal(githubPage('https://github.com/a/b/blob/feature/topic/src/main.ts#L10-L20').detail, 'feature/topic/src/main.ts');
    assert.equal(githubPage('https://github.com/a/b/pull/42/files').kind, 'pull');
    assert.equal(githubPage('https://github.com/a/b/pull/42/files').endpoint, undefined);

    for (const url of ['https://github.com.evil.test/a/b', 'https://gist.github.com/a/b', 'https://github.com/a', 'https://github.com/a/b/blob/%ZZ']) {
        assert.equal(githubPage(url), null);
    }
});

test('release card uses release-specific API metadata and preserves destination query and fragment', async () => {
    const href = 'https://github.com/a/b/releases/tag/v2?expanded=true#assets';
    const calls = [];
    const meta = await fetchMetadata(href, async (url) => {
        calls.push(url);
        return {
            href: url,
            text: url.startsWith('https://api.github.com/')
                ? JSON.stringify({
                    name: 'A better release',
                    tag_name: 'v2',
                    body: '## Changes\n\nFixed [a bug](https://example.com)',
                    prerelease: true,
                    assets: [{}, {}],
                    author: { login: 'alice' },
                    published_at: '2026-11-01T12:00:00Z',
                })
                : '<title>Repository title</title>',
        };
    });

    assert.equal(calls[0], 'https://api.github.com/repos/a/b/releases/tags/v2');
    const output = html(href, meta);
    for (const text of ['A better release', 'Fixed a bug', 'Pre-release', '2 assets', 'alice', '2026-11-01', 'expanded=true#assets']) {
        assert.ok(output.includes(text), text);
    }
    assert.doesNotMatch(output, /Repository title/);
});

test('pull requests and commits expose their own status and change metadata', async () => {
    for (const [path, data, expected] of [
        [
            'pull/12',
            { title: 'Fix rendering', state: 'closed', merged_at: '2026-11-01', comments: 0, head: { label: 'a:fix' }, base: { label: 'a:main' } },
            ['Fix rendering', 'Merged', '0 comments', 'a:fix → a:main'],
        ],
        [
            'commit/abcdef123456',
            { commit: { message: 'Fix parser\n\nHandle edge cases', author: { name: 'Bob', date: '2026-11-01' } }, stats: { additions: 2, deletions: 1 } },
            ['Fix parser', 'Handle edge cases', 'Bob', '+2', '−1'],
        ],
    ]) {
        const href = `https://github.com/a/b/${path}`;
        const meta = await fetchMetadata(href, async (url) => ({ href: url, text: url.includes('api.github.com') ? JSON.stringify(data) : '' }));
        const output = html(href, meta);
        for (const value of expected) assert.ok(output.includes(value), value);
    }
});

test('API and HTML failures retain a useful specific link; overrides escape markup and generic mode works', async () => {
    const href = 'https://github.com/a/b/issues/42#issuecomment-123';
    const meta = await fetchMetadata(href, async () => { throw new Error('rate limited'); });
    const output = html(href, meta);
    assert.match(output, /Issue #42/);
    assert.ok(output.includes(href));

    const overridden = html(href, { ...meta, titleOverride: '<script>bad</script>', descriptionOverride: 'Custom copy' });
    assert.match(overridden, /&#x3C;script>/);
    visit(fromHtml(overridden), 'element', (node) => assert.notEqual(node.tagName, 'script'));
    assert.match(overridden, /Custom copy/);
    assert.doesNotMatch(html(href, { ...meta, generic: true }), /github-page-embed/);
});

test('bot cards use API app avatar URLs instead of nonexistent login.png URLs', async () => {
    const href = 'https://github.com/a/b/commit/abcdef123456';
    const avatar_url = 'https://avatars.githubusercontent.com/in/29110?v=4';
    const meta = await fetchMetadata(href, async (url) => ({
        href: url,
        text: url.includes('api.github.com')
            ? JSON.stringify({ author: { login: 'dependabot[bot]', type: 'Bot', avatar_url }, commit: { message: 'Update dependencies' } })
            : '',
    }));

    assert.equal(meta.github.avatarUrl, avatar_url);
    const output = html(href, meta);
    assert.ok(output.includes(`src="${avatar_url}"`));
    assert.match(output, /data-owner-type="Bot"/);
    assert.doesNotMatch(output, /dependabot%5Bbot%5D\.png/);

    const fallback = html(href, { github: { ...meta.github, avatarUrl: 'https://evil.example/avatar.png' } });
    assert.ok(fallback.includes('https://github.com/a.png?size=96'));
    assert.doesNotMatch(fallback, /evil\.example|dependabot%5Bbot%5D\.png/);
});

test('::github directive renders cached snapshots, custom language icons, fallbacks, and rejects invalid repos', async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'github-cards-'));
    t.after(() => rm(directory, { recursive: true, force: true }));

    const cache_path = join(directory, 'embeds.json');
    const fallback = await render_github('::github{repo="wlft/aoyuki"}', { cachePath: cache_path });
    assert.match(fallback, /href="https:\/\/github\.com\/wlft\/aoyuki"/);
    assert.match(fallback, /View repository on GitHub/);

    const requests = [];
    const fetcher = async (url) => {
        requests.push(url);
        if (url.endsWith('/stale')) throw new Error('offline');
        return {
            text: JSON.stringify({
                description: 'Updated description',
                language: 'TypeScript',
                owner: { type: 'Organization', avatar_url: 'https://avatars.githubusercontent.com/u/1' },
                stargazers_count: 42,
                forks_count: 3,
                subscribers_count: 5,
                pushed_at: '2026-11-01T00:00:00Z',
                created_at: '2025-01-01T00:00:00Z',
            }),
        };
    };

    const stale_snapshot = { description: 'Cached description' };
    await writeFile(cache_path, JSON.stringify({ version: 1, entries: {}, githubRepositories: { 'a/stale': stale_snapshot } }));

    await assert.rejects(refreshGithubRepositories(['a/stale', 'A/B', 'a/b'], { cachePath: cache_path, fetcher }), /a\/stale: offline/);
    assert.deepEqual(requests, ['https://api.github.com/repos/a/b', 'https://api.github.com/repos/a/stale']);

    const { githubRepositories: github_repositories } = await readCache(cache_path);
    assert.deepEqual(github_repositories['a/stale'], stale_snapshot);
    assert.equal(github_repositories['a/b'].description, 'Updated description');

    const card = await render_github('::github{repo="A/B"}', {
        cachePath: cache_path,
        icons: { language: (lang) => h('span.custom-lang-icon', lang.toLowerCase()) },
    });
    assert.match(card, /Updated description/);
    assert.match(card, /42 stars/);
    assert.match(card, /custom-lang-icon">typescript/);

    for (const source of ['::github', '::github{repo="a/b/c"}', '::github{repo="a/.."}', '::github{repo="a/<script>"}', ':::github{repo="a/b"}\nbody\n:::']) {
        await assert.rejects(render_github(source, { cachePath: cache_path }), /Use ::github/);
    }
});

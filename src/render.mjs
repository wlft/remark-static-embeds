import { h } from 'hastscript';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { visit } from 'unist-util-visit';
import { webUrl } from './metadata.mjs';
import { githubAvatar, githubPage } from './providers/github.mjs';
import { gitlabAvatar, gitlabPage } from './providers/gitlab.mjs';
import { codebergAvatar, codebergPage } from './providers/codeberg.mjs';
import { forgeAvatar, instancePage } from './providers/forge.mjs';
import { xPost } from './providers/x.mjs';
import { codebergMark, externalLinkIcon, forgejoMark, giteaMark, githubMark, gitlabMark } from './providers/marks.mjs';

const markdown_processor = unified().use(remarkParse).use(remarkRehype);

const create_link = (href, children, class_name) => h('a', {
    href,
    className: class_name,
    target: '_blank',
    rel: ['noopener', 'noreferrer'],
}, children);

const create_image = (src, alt = '', class_name) => h('img', {
    src,
    alt,
    className: class_name,
    loading: 'lazy',
    decoding: 'async',
    referrerPolicy: 'no-referrer',
});

function render_emoji(value) {
    return value?.url ? create_image(value.url, value.name, 'url-embed-emoji') : value?.name || '';
}

function render_markdown_text(content, base) {
    // Discord custom emojis become small inline images, with their text as alt.
    const expanded = content.replace(
        /<(a?):([\w~]+):(\d{10,25})>/g,
        (_, animated, name, id) => `![${name}](https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'})`,
    );
    const tree = markdown_processor.runSync(markdown_processor.parse(expanded));

    visit(tree, 'element', (node) => {
        if (node.tagName === 'a') {
            const href = webUrl(node.properties.href, base);
            if (href) Object.assign(node.properties, { href, target: '_blank', rel: ['noopener', 'noreferrer'] });
            else {
                node.tagName = 'span';
                node.properties = {};
            }
        }

        if (node.tagName === 'img') {
            const src = webUrl(node.properties.src, base);
            if (!src) {
                node.tagName = 'span';
                node.properties = {};
                node.children = [];
            } else {
                Object.assign(node.properties, { src, loading: 'lazy', referrerPolicy: 'no-referrer' });
                if (new URL(src).hostname === 'cdn.discordapp.com') node.properties.className = ['url-embed-emoji'];
            }
        }

        // Component headings belong inside an article, but shouldn't enter its TOC.
        if (/^h[1-6]$/.test(node.tagName)) {
            node.properties.className = ['url-embed-heading', `url-embed-${node.tagName}`];
            node.tagName = 'div';
        }
    });

    return tree.children;
}

function wrap_spoiler(node, hidden) {
    return hidden ? h('details.url-embed-spoiler', [h('summary', 'Show spoiler'), node]) : node;
}

function render_media(item) {
    const is_video = /\.(?:mp4|webm|mov)$/i.test(new URL(item.url).pathname);
    const node = is_video
        ? h('video', { src: item.url, controls: true, preload: 'none', ariaLabel: item.description || 'Embedded video' })
        : create_image(item.url, item.description, 'url-embed-gallery-image');

    return wrap_spoiler(h('figure.url-embed-media', [node]), item.spoiler);
}

function render_component(node, base, external_icon) {
    switch (node.type) {
        case 17:
            return wrap_spoiler(
                h('div.url-embed-components', node.components.map((child) => render_component(child, base, external_icon))),
                node.spoiler,
            );
        case 10:
            return h('div.url-embed-text', render_markdown_text(node.content, base));
        case 1:
            return h('div.url-embed-buttons', node.components.map((child) => render_component(child, base, external_icon)));
        case 2:
            return node.disabled
                ? h('span.url-embed-button', { ariaDisabled: 'true' }, [render_emoji(node.emoji), node.label])
                : create_link(node.url, [render_emoji(node.emoji), h('span', node.label), external_icon()], 'url-embed-button');
        case 9:
            return h('div.url-embed-section', [
                h('div.url-embed-section-copy', node.components.map((child) => render_component(child, base, external_icon))),
                render_component(node.accessory, base, external_icon),
            ]);
        case 11:
            return wrap_spoiler(create_image(node.url, node.description, 'url-embed-thumbnail'), node.spoiler);
        case 12:
            return h('div.url-embed-gallery', { dataCount: node.items.length }, node.items.map(render_media));
        case 14:
            return h('div.url-embed-separator', {
                dataDivider: String(node.divider),
                dataSpacing: node.spacing,
                role: node.divider ? 'separator' : undefined,
            });
    }
}

// Lucide icons for repository metadata.
function repo_stat_icon(name) {
    const shapes = {
        stars: [h('path', { d: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z' })],
        forks: [
            h('circle', { cx: 12, cy: 18, r: 3 }),
            h('circle', { cx: 6, cy: 6, r: 3 }),
            h('circle', { cx: 18, cy: 6, r: 3 }),
            h('path', { d: 'M6 9v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6V9' }),
        ],
        language: [h('path', { d: 'm8 4-6 8 6 8m8-16 6 8-6 8M14 3l-4 18' })],
        watchers: [
            h('path', { d: 'M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0' }),
            h('circle', { cx: 12, cy: 12, r: 3 }),
        ],
        archived: [
            h('rect', { x: 2, y: 3, width: 20, height: 5, rx: 1 }),
            h('path', { d: 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4' }),
        ],
        template: [
            h('rect', { x: 8, y: 8, width: 14, height: 14, rx: 2 }),
            h('path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }),
        ],
        license: [h('path', { d: 'M12 3v17M5 21h14M3 7l9-3 9 3M5 7l-3 7h6Zm14 0-3 7h6Z' })],
    };

    return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        ariaHidden: 'true',
        focusable: 'false',
    }, shapes[name] || []);
}

function render_github_embed(href, meta, page, external_icon) {
    const details = meta.github || {};
    const fallback = meta.title && !['github.com', 'www.github.com', 'GitHub'].includes(meta.title)
        ? meta.title
        : [page.label, page.detail].filter(Boolean).join(' ');
    const title = meta.titleOverride ?? (details.title || fallback);
    const description = meta.descriptionOverride ?? (details.description || meta.description);
    const avatar_login = details.avatarLogin || (page.kind !== 'commit' ? details.author : null);
    const avatar_owner = /^[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\[bot\])?$/i.test(avatar_login || '') ? avatar_login : page.owner;
    const avatar_url = githubAvatar(details.avatarUrl);
    const fallback_owner = avatar_owner.endsWith('[bot]') ? page.owner : avatar_owner;
    const avatar = create_image(
        avatar_url || `https://github.com/${encodeURIComponent(fallback_owner)}.png?size=96`,
        `${avatar_url ? avatar_owner : fallback_owner}'s avatar`,
        'github-page-avatar',
    );
    Object.assign(avatar.properties, {
        width: 40,
        height: 40,
        dataOwnerType: details.avatarType || (avatar_owner.endsWith('[bot]') ? 'Bot' : undefined),
    });

    const context = [page.label, page.detail, details.author ? `by ${details.author}` : ''].filter(Boolean);
    const date = details.date && !Number.isNaN(Date.parse(details.date))
        ? h('time', { dateTime: details.date }, new Date(details.date).toISOString().slice(0, 10))
        : null;

    return h('aside.url-embed.github-page-embed', { ariaLabel: `GitHub ${page.label.toLowerCase()}: ${title}` }, [
        h('div.url-embed-og', [
            h('div.github-page-heading', [
                avatar,
                create_link(
                    `https://github.com/${encodeURIComponent(page.owner)}/${encodeURIComponent(page.repo)}`,
                    [h('span', 'GitHub'), h('strong', `${page.owner}/${page.repo}`)],
                    'url-embed-site github-page-repository',
                ),
                h('span.github-page-logo', { ariaHidden: 'true' }, [githubMark()]),
            ]),
            h('div.github-page-context', [...context.map((value) => h('span', value)), ...(date ? [date] : [])]),
            create_link(href, [title], 'url-embed-title'),
            ...(description ? [h('span.url-embed-description', description)] : []),
            ...(details.badges?.length ? [h('div.github-page-badges', details.badges.map((value) => h('span', value)))] : []),
            create_link(href, ['View on GitHub', external_icon()], 'github-page-destination'),
        ]),
    ]);
}

function render_repository_embed(href, meta, page, provider, icons = {}) {
    const { key, name, host, avatar, mark, class_name = `github-card ${key}-page-embed` } = provider;
    const details = meta[key] || {};
    const avatar_url = avatar(details.avatarUrl);
    const parts = page.project.split('/');
    const repo = parts.pop();
    const title = meta.titleOverride ?? page.project;
    const description = meta.descriptionOverride ?? (details.description || meta.description);
    const date_format = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const activity = details.pushedAt ? ['Last push', details.pushedAt] : ['Last activity', details.date];
    const dates = [activity, ['Created', details.createdAt]].flatMap(([label, value]) => {
        if (!value || Number.isNaN(Date.parse(value))) return [];
        return [h('time', { dateTime: value }, `${label} ${date_format.format(new Date(value))}`)];
    });

    const card = create_link(href, [
        h('span.github-card-heading', [
            h('span.github-card-avatar', { ariaHidden: 'true', dataOwnerType: details.avatarType }, [avatar_url ? create_image(avatar_url) : mark()]),
            h('span.github-card-name', meta.titleOverride !== undefined ? [title] : [h('span', parts.join('/')), ' / ', h('strong', repo)]),
            h('span.github-card-heading-end', [
                ...(details.badges?.length
                    ? [h('span.github-card-badges', details.badges.map((value) => (
                        h('span', typeof value === 'string' ? value : [repo_stat_icon(value.icon), value.text])
                    )))]
                    : []),
                h(`span.github-card-provider.${key}-page-logo`, { ariaLabel: name }, [mark()]),
            ]),
        ]),
        h('span.github-card-details', [
            h('span.github-card-description', description || (meta.title !== host && meta.title) || `View repository on ${name}`),
            ...(details.topics?.length ? [h('span.github-card-topics', details.topics.map((value) => h('span', value)))] : []),
            h('span.github-card-footer', [
                h('span.github-card-stats', (details.stats || []).map(({ icon, text }) => (
                    h('span', [(icon === 'language' ? icons.language?.(text) : null) || repo_stat_icon(icon), text])
                ))),
                h('span.github-card-dates', dates),
            ]),
        ]),
    ], class_name);

    card.properties.dataRepositoryProvider = name;
    return card;
}

export function renderGithubRepository(href, repo, details, { icons } = {}) {
    return render_repository_embed(href, { github: details }, { project: repo }, {
        key: 'github',
        name: 'GitHub',
        host: 'github.com',
        avatar: githubAvatar,
        mark: githubMark,
        class_name: 'github-card',
    }, icons);
}

export function renderEmbed(href, meta = {}, { icons } = {}) {
    const external_icon = icons?.externalLink ?? (() => externalLinkIcon('url-embed-external'));

    const post = xPost(href);
    if (post && !meta.generic) {
        return h('aside.x-post-embed', { dataXPost: post.id, dataDnt: 'true', ariaLabel: 'Post on X' }, [
            h('div.x-post-fallback.url-embed.url-embed-rich', [
                h('div.url-embed-og', [
                    h('span.url-embed-site', post.author ? `X · @${post.author}` : 'X'),
                    ...(meta.title ? [h('span.url-embed-title', meta.title)] : []),
                    ...(meta.description ? [h('span.url-embed-description', meta.description)] : []),
                    create_link(href, ['View post on X', external_icon()], 'github-page-destination'),
                ]),
            ]),
            h('div.x-post-widget'),
        ]);
    }

    const forge = instancePage(href, meta.flavor);
    if (forge && !meta.generic) {
        return render_repository_embed(href, meta, forge, {
            key: 'forge',
            name: forge.flavor === 'gitea' ? 'Gitea' : 'Forgejo',
            host: new URL(href).hostname,
            avatar: (value) => forgeAvatar(value, forge.origin),
            mark: forge.flavor === 'gitea' ? giteaMark : forgejoMark,
        }, icons);
    }

    const codeberg = codebergPage(href);
    if (codeberg && !meta.generic) {
        return render_repository_embed(href, meta, codeberg, {
            key: 'codeberg',
            name: 'Codeberg',
            host: 'codeberg.org',
            avatar: codebergAvatar,
            mark: codebergMark,
        }, icons);
    }

    const gitlab = gitlabPage(href, meta.flavor);
    if (gitlab && !meta.generic) {
        return render_repository_embed(href, meta, gitlab, {
            key: 'gitlab',
            name: 'GitLab',
            host: new URL(href).hostname,
            avatar: (value) => gitlabAvatar(value, gitlab.origin),
            mark: gitlabMark,
        }, icons);
    }

    const github = githubPage(href);
    if (github && !meta.generic) {
        return render_github_embed(href, meta, github, external_icon);
    }

    const site = [
        meta.favicon ? create_image(meta.favicon, '', 'url-embed-favicon') : null,
        h('span', meta.site || new URL(href).hostname),
    ].filter(Boolean);

    if (meta.component) {
        return h('aside.url-embed.url-embed-rich', {
            ariaLabel: `Link preview: ${meta.site || new URL(href).hostname}`,
            style: meta.component.color ? `--embed-accent:${meta.component.color}` : undefined,
        }, [
            render_component(meta.component, meta.resolvedUrl || href, external_icon),
        ]);
    }

    return h('aside.url-embed.url-embed-rich', {
        ariaLabel: `Link preview: ${meta.title || new URL(href).hostname}`,
        style: /^#[0-9a-f]{6}$/i.test(meta.color ?? '') ? `--embed-accent:${meta.color}` : undefined,
    }, [
        h('div.url-embed-og', [
            create_link(href, site, 'url-embed-site'),
            create_link(href, [meta.title || new URL(href).hostname], 'url-embed-title'),
            ...(meta.description ? [h('span.url-embed-description', meta.description)] : []),
            ...(meta.image ? [render_media({ url: meta.image, description: meta.imageAlt || meta.title || '' })] : []),
        ]),
    ]);
}

import { visit } from 'unist-util-visit';
import { readCache } from './cache.mjs';
import { embedKey, webUrl } from './metadata.mjs';
import { embedFlavor } from './providers/forge.mjs';
import { githubRepositoryUrl } from './providers/github.mjs';
import { renderEmbed, renderGithubRepository } from './render.mjs';

export default function remarkStaticEmbeds({
    cachePath: cache_path,
    path,
    directiveName: directive_name = 'embed',
    render,
    icons,
} = {}) {
    const resolved_path = cache_path ?? path;

    return async (tree, file) => {
        const nodes = [];
        visit(tree, ['leafDirective', 'containerDirective'], (node) => {
            if (node.name !== directive_name) return;
            if (node.type !== 'leafDirective' || node.children.length) {
                file.fail(`Use ::${directive_name}{url="https://example.com/"} on its own line.`, node);
            }

            try {
                nodes.push([node, embedKey(node.attributes?.url, embedFlavor(node.attributes?.flavor))]);
            } catch (error) {
                file.fail(error.message, node);
            }
        });

        if (!nodes.length) return;
        const cache = await readCache(resolved_path);

        for (const [node, cache_key] of nodes) {
            const cached = cache.entries[cache_key] || {};
            const attributes = node.attributes;
            const meta = {
                ...cached,
                title: attributes.title ?? cached.title,
                description: attributes.description ?? cached.description,
            };

            if (attributes.format === 'og') {
                meta.component = null;
                meta.generic = true;
            }

            meta.flavor = attributes.flavor;
            meta.titleOverride = attributes.title;
            meta.descriptionOverride = attributes.description;

            const href = webUrl(attributes.url);
            const default_render = (target_href = href, target_meta = meta) => renderEmbed(target_href, target_meta, { icons });
            const rendered = render ? render(href, meta, default_render) : default_render();
            node.data = { hName: rendered.tagName, hProperties: rendered.properties, hChildren: rendered.children };
        }
    };
}

export function remarkGithubCards({
    cachePath: cache_path,
    path,
    directiveName: directive_name = 'github',
    render,
    icons,
} = {}) {
    const resolved_path = cache_path ?? path;

    return async (tree, file) => {
        const cards = [];
        visit(tree, ['leafDirective', 'containerDirective'], (node) => {
            if (node.name !== directive_name) return;

            const repo = node.attributes?.repo;
            const href = githubRepositoryUrl(repo);
            if (node.type !== 'leafDirective' || !href) {
                file.fail(`Use ::${directive_name}{repo="owner/repo"} with a valid GitHub repository.`, node);
            }

            cards.push({ node, repo, href });
        });

        if (!cards.length) return;
        const cache = await readCache(resolved_path);

        for (const { node, repo, href } of cards) {
            const details = cache.githubRepositories?.[repo.toLowerCase()];
            const default_render = () => renderGithubRepository(href, repo, details, { icons });
            const card = render ? render(href, repo, details, default_render) : default_render();
            node.data = { hName: card.tagName, hProperties: card.properties, hChildren: card.children };
        }
    };
}

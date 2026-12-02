import { resolve } from 'node:path';
import { fromHtml } from 'hast-util-from-html';
import { visit } from 'unist-util-visit';

export function defaultCachePath(cwd = process.cwd()) {
    return resolve(cwd, 'embeds.json');
}

export function webUrl(value, base) {
    if (typeof value !== 'string' || !value.trim()) return null;

    try {
        const url = new URL(value, base);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

export function embedKey(value, flavor) {
    const href = webUrl(value);
    if (!href) throw new Error('embed requires an absolute http(s) URL.');

    const url = new URL(href);
    url.hash = '';
    // Keep explicit provider hints separate from ordinary previews of the same URL.
    return url.href + (flavor ? `#flavor=${flavor}` : '');
}

const text_of = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(text_of).join(''));
const is_json_type = (value) => ['application/json', 'application/vnd.discord.component-embed+json'].includes(String(value).toLowerCase());

export function parsePage(html, href) {
    const tree = fromHtml(html);
    const meta = new Map();
    let title;
    let favicon;
    let inline;
    let linked;

    visit(tree, 'element', (node) => {
        const props = node.properties;

        if (node.tagName === 'meta') {
            const key = String(props.property ?? props.name ?? '').toLowerCase();
            if (!meta.has(key) && typeof props.content === 'string') meta.set(key, props.content);
        }

        if (node.tagName === 'title' && !title) title = text_of(node).trim();

        const rel = Array.isArray(props.rel) ? props.rel : String(props.rel ?? '').split(/\s+/);
        if (node.tagName === 'link') {
            if (rel.includes('icon') && !favicon) favicon = webUrl(props.href, href);
            if (rel.includes('discord:component-embed') && is_json_type(props.type) && !linked) linked = webUrl(props.href, href);
        }

        if (node.tagName === 'script' && props.id === 'discord:component-embed' && is_json_type(props.type) && inline === undefined) {
            inline = text_of(node);
        }
    });

    return {
        title: meta.get('og:title') || meta.get('twitter:title') || title || new URL(href).hostname,
        description: meta.get('og:description') || meta.get('twitter:description') || meta.get('description') || '',
        site: meta.get('og:site_name') || new URL(href).hostname,
        image: webUrl(meta.get('og:image'), href) || webUrl(meta.get('twitter:image'), href),
        imageAlt: meta.get('og:image:alt') || meta.get('twitter:image:alt') || '',
        color: /^#[0-9a-f]{6}$/i.test(meta.get('theme-color') ?? '') ? meta.get('theme-color') : null,
        favicon,
        inline,
        linked,
    };
}

export function normalizeEmoji(emoji) {
    if (!emoji || typeof emoji !== 'object') return null;
    if (/^\d{10,25}$/.test(emoji.id)) {
        return {
            url: `https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated ? 'gif' : 'png'}`,
            name: String(emoji.name ?? ''),
        };
    }

    return typeof emoji.name === 'string' ? { name: emoji.name } : null;
}

// Normalize remote JSON to the supported, passive subset. Nothing is executed.
export function normalizeComponent(payload, base) {
    let count = 0;
    let media_count = 0;

    const assert_valid = (condition) => {
        if (!condition) throw new Error('Invalid Discord component');
    };
    const is_valid_string = (value) => typeof value === 'string' && value.length <= 10000;

    const normalize_media = (node) => {
        const url = webUrl(node.media?.url, base);
        assert_valid(url);
        return {
            url,
            description: is_valid_string(node.description) ? node.description : '',
            spoiler: node.spoiler === true,
        };
    };

    const normalize_node = (node, root = false) => {
        assert_valid(node && typeof node === 'object' && ++count <= 40);

        switch (node.type) {
            case 17: {
                assert_valid(root && Array.isArray(node.components) && node.components.length > 0);
                const color = Number.isInteger(node.accent_color) && node.accent_color >= 0 && node.accent_color <= 0xffffff
                    ? `#${node.accent_color.toString(16).padStart(6, '0')}`
                    : null;
                return {
                    type: 17,
                    color,
                    spoiler: node.spoiler === true,
                    components: node.components.map((child) => normalize_node(child)),
                };
            }
            case 10:
                assert_valid(is_valid_string(node.content) && node.content.trim());
                return { type: 10, content: node.content };
            case 2: {
                const url = webUrl(node.url, base);
                assert_valid(node.style === 5 && url && (is_valid_string(node.label) || node.emoji));
                return {
                    type: 2,
                    url,
                    label: node.label || node.emoji?.name || 'Open link',
                    emoji: normalizeEmoji(node.emoji),
                    disabled: node.disabled === true,
                };
            }
            case 1:
                assert_valid(Array.isArray(node.components) && node.components.length > 0 && node.components.length <= 5 && node.components.every((child) => child.type === 2));
                return { type: 1, components: node.components.map((child) => normalize_node(child)) };
            case 9:
                assert_valid(Array.isArray(node.components) && node.components.length > 0 && node.components.length <= 3 && node.components.every((child) => child.type === 10) && [2, 11].includes(node.accessory?.type));
                return {
                    type: 9,
                    components: node.components.map((child) => normalize_node(child)),
                    accessory: normalize_node(node.accessory),
                };
            case 11:
                return { type: 11, ...normalize_media(node) };
            case 12:
                assert_valid(Array.isArray(node.items) && node.items.length > 0 && (media_count += node.items.length) <= 10);
                return { type: 12, items: node.items.map(normalize_media) };
            case 14:
                return { type: 14, divider: node.divider !== false, spacing: node.spacing === 2 ? 2 : 1 };
            default:
                throw new Error('Unsupported Discord component');
        }
    };

    try {
        return normalize_node(payload?.component, true);
    } catch {
        return null;
    }
}

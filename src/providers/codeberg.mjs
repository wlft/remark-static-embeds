import { forgeAvatar, forgeDetails, forgePage } from './forge.mjs';

export function codebergPage(href) {
    try {
        if (new URL(href).hostname !== 'codeberg.org') return null;
        return forgePage(href, 'codeberg');
    } catch {
        return null;
    }
}

export const codebergAvatar = (value) => forgeAvatar(value, 'https://codeberg.org');
export const codebergDetails = forgeDetails;

export function fitTopics(topics) {
    const chips = Array.from(topics.children);
    if (!chips.length) return;

    const more = document.createElement('span');
    more.className = 'github-card-topics-more';
    topics.append(more);

    const layout = () => {
        for (const chip of chips) chip.hidden = false;
        more.hidden = true;

        const gap = Number.parseFloat(getComputedStyle(topics).columnGap) || 0;
        const widths = chips.map((chip) => chip.getBoundingClientRect().width);
        const available = topics.clientWidth;
        let count = chips.length;
        let used = widths.reduce((sum, width) => sum + width, 0) + gap * (count - 1);

        if (used <= available) return;

        more.hidden = false;
        do {
            count--;
            used -= widths[count] + (count > 0 ? gap : 0);
            more.textContent = `+${chips.length - count}`;
        } while (count > 0 && used + gap + more.getBoundingClientRect().width > available);

        const hidden = chips.slice(count);
        for (const chip of hidden) chip.hidden = true;
        more.title = hidden.map((chip) => chip.textContent).join(', ');
        more.setAttribute('aria-label', `${hidden.length} more topics: ${more.title}`);
    };

    layout();
    if ('ResizeObserver' in window) new ResizeObserver(layout).observe(topics);
    if (document.fonts?.ready) void document.fonts.ready.then(layout);
}

export function setupFitTopics({
    root = document,
    selector = '.github-card .github-card-topics',
    astroLifecycle: astro_lifecycle = true,
} = {}) {
    const seen = new WeakSet();
    const scan = () => {
        for (const topics of root.querySelectorAll(selector)) {
            if (seen.has(topics)) continue;
            seen.add(topics);
            fitTopics(topics);
        }
    };

    scan();

    if (astro_lifecycle && typeof document !== 'undefined') {
        document.addEventListener('astro:page-load', scan);
    }
}

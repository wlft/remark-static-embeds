const constrained_effective_types = new Set(['slow-2g', '2g']);

function is_constrained_connection() {
    if (typeof navigator === 'undefined') return false;
    const connection = navigator.connection ?? navigator.mozConnection ?? navigator.webkitConnection;
    if (connection?.saveData) return true;
    return typeof connection?.effectiveType === 'string' && constrained_effective_types.has(connection.effectiveType);
}

let widgets_promise;

function load_widgets() {
    if (window.twttr?.widgets) return Promise.resolve(window.twttr.widgets);

    return (widgets_promise ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const timer = window.setTimeout(() => finish(new Error('X widget timed out')), 15000);

        function finish(error) {
            window.clearTimeout(timer);
            script.onload = script.onerror = null;
            if (error) reject(error);
            else if (window.twttr?.widgets) resolve(window.twttr.widgets);
            else reject(new Error('X widget unavailable'));
        }

        script.src = 'https://platform.twitter.com/widgets.js';
        script.async = true;
        script.onload = () => finish();
        script.onerror = () => finish(new Error('X widget failed to load'));
        document.head.append(script);
    }));
}

const started = new WeakSet();

async function render_post(card) {
    if (started.has(card)) return;
    started.add(card);

    const target = card.querySelector('.x-post-widget');
    if (!target) return;

    try {
        const widgets = await load_widgets();
        if (!card.isConnected) return;

        const theme = getComputedStyle(card).colorScheme.includes('dark') ? 'dark' : 'light';
        const widget = await widgets.createTweet(card.dataset.xPost, target, { dnt: true, theme });

        if (widget && card.isConnected) {
            card.dataset.loaded = 'true';
            card.querySelector('.embed-load-button')?.remove();
        } else {
            started.delete(card);
            target.replaceChildren();
        }
    } catch {
        // Keep the server-rendered permalink and metadata when blocked or unavailable.
        started.delete(card);
        target.replaceChildren();
    }
}

function attach_deferred_trigger(card) {
    if (card.querySelector('.embed-load-button')) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'embed-load-button';
    button.textContent = 'Load embedded post';
    button.addEventListener('click', async () => {
        button.disabled = true;
        button.textContent = 'Loading embedded post…';
        await render_post(card);
        if (card.dataset.loaded !== 'true') {
            button.disabled = false;
            button.textContent = 'Load embedded post';
        }
    });
    card.append(button);
}

let active_observer;

export function setupXPosts({ root = document, astroLifecycle: astro_lifecycle = true } = {}) {
    const scan = () => {
        active_observer?.disconnect();
        const constrained = is_constrained_connection();
        active_observer = !constrained && 'IntersectionObserver' in window
            ? new IntersectionObserver((entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    active_observer.unobserve(entry.target);
                    void render_post(entry.target);
                }
            }, { rootMargin: '200px' })
            : undefined;

        for (const card of root.querySelectorAll('[data-x-post]')) {
            if (started.has(card)) continue;
            if (constrained) attach_deferred_trigger(card);
            else if (active_observer) active_observer.observe(card);
            else void render_post(card);
        }
    };

    scan();

    if (astro_lifecycle && typeof document !== 'undefined') {
        document.addEventListener('astro:page-load', scan);
        document.addEventListener('astro:before-swap', () => active_observer?.disconnect());
    }

    return () => active_observer?.disconnect();
}

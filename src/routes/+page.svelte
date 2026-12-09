<script lang="ts">
	import { onMount } from 'svelte';
	import { profile, work } from '#lib/data';
	import { pile, slugOf } from '#lib/pile';
	import { pushState, replaceState } from '$app/navigation';
	import { page } from '$app/state';

	// /work/<name> renders this page with that print open
	let { open = null }: { open?: number | null } = $props();
	import { thermal } from '#lib/thermal';

	// The pile is dropped, not laid out. Each print lands somewhere slightly
	// different: a pseudo-random throw per position and per round, so server
	// and browser agree on the first mess, and Shuffle deals a new one.
	let round = $state(0);
	const toss = (i: number) => {
		const r = (n: number) => {
			const x = Math.sin(i * 12.9898 + n * 78.233 + round * 4.1414) * 43758.5453;
			return x - Math.floor(x);
		};
		// drop height drifts down the heap so every print surfaces somewhere
		// the first cards land right under the heading
		// heights bunch up near the top, so the first row is full and the
		// heap sits right under its heading, thinning out further down
		const down = Math.pow(i / (pile.length - 1), 1.7) * 96 + r(3) * 3 * (i ? 1 : 0);
		// a card may hang off either side, as long as a good part of it stays in
		const w = 24 + r(2) * 14;
		return [
			`--r: ${(r(1) * 30 - 15).toFixed(1)}deg`,
			`--w: ${w.toFixed(0)}%`,
			`--y: ${Math.min(down, 100).toFixed(1)}`,
			`--x: ${(r(4) * (100 + w * 0.2) - w * 0.6).toFixed(1)}%`,
			// on a phone the pile is one stack: a small nudge and turn per card
			`--jx: ${(r(6) * 28 - 14).toFixed(0)}px`,
			`--jy: ${(r(7) * 24).toFixed(0)}px`,
			`--jr: ${(r(8) * 12 - 6).toFixed(1)}deg`
		].join('; ');
	};
	import { FIELDS, weave } from '#lib/rug.js';
	import { THEMES, ORDER, current as inkSet, setTheme, rgb } from '#lib/theme.js';

	// The few pixels the rug's pink pass lands off the blue one. Prerendered
	// with one value; every visit then gets its own. The name's is fixed.
	let shift = $state({ x: 3, y: -2, turn: 0.12 });

	let carpet: HTMLDivElement;
	let blueInk: HTMLDivElement;
	let pinkInk: HTMLDivElement;
	let field = $state('');

	// The pile's lightbox: which print is up, if any.
	let shown = $state<number | null>(null);

	// Throwing prints around the pile: each card keeps its own offset and
	// spin on top of where it was first dropped; the last one touched lands
	// on top.
	// k: a card's turn in the shuffle, which times its move
	type Spot = { x: number; y: number; spin: number; z: number; k?: number };
	let spots = $state<Spot[]>(pile.map((_, i) => ({ x: 0, y: 0, spin: 0, z: i })));
	let heldCard = $state<number | null>(null);
	let top = pile.length;
	let threw = false; // swallows the click that ends a drag

	// Shuffle in two moves, like by hand: sweep every print into one neat
	// stack in the middle, then deal them out again one at a time, bottom
	// card first, each to a new place. Cards only ease while this runs, so
	// throws stay direct.
	let phase = $state<'' | 'gather' | 'riffle' | 'deal'>('');
	const shuffle = () => {
		if (phase) return;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const n = pile.length;
		// Every card that moves goes on top the moment it moves, above all
		// that moved before it, and stays there: the stacking order only ever
		// grows, so nothing pops under or over mid-flight.
		const base = Math.max(...spots.map((p) => p.z)) + 1;
		// gather: the cards slide into one stack keeping the order they lie
		// in, bottom card first, so nothing changes layer on the way in
		phase = 'gather';
		const rank = pile.map((_, i) => i).sort((a, b) => spots[a].z - spots[b].z);
		spots = spots.map((p, i) => ({ x: 0, y: 0, spin: 0, z: p.z, k: rank.indexOf(i) }));
		const later = (ms: number, then: () => void) => setTimeout(then, still ? 0 : ms);
		later(450 + n * 25 + 100, () => {
			// riffle: in a new random order each card slides out of the stack,
			// left or right, and back in on top; this is where the order changes
			const mix = pile.map((_, i) => i).sort(() => Math.random() - 0.5);
			spots = spots.map((p, i) => ({ ...p, z: base + n + mix[i], k: mix[i] }));
			deck = pile.map((_, i) => i).sort((a, b) => spots[b].z - spots[a].z);
			phase = 'riffle';
			later(520 + n * 45, () => {
				// deal: off the top first, each card landing on the ones dealt
				// before it
				round++;
				spots = spots.map((p) => {
					const k = n - 1 - p.k!;
					return { ...p, z: base + 2 * n + k, k };
				});
				deck = pile.map((_, i) => i).sort((a, b) => spots[b].z - spots[a].z);
				top = base + 3 * n;
				phase = 'deal';
				later(700 + n * 60, () => (phase = ''));
			});
		});
	};

	// Right-click on the pile: a small menu of its own, with Shuffle in it.
	// Right-clicked on a print, it also offers that print; there is always
	// a random one.
	let menu = $state<{ x: number; y: number; card: number | null } | null>(null);
	const openMenu = (e: MouseEvent) => {
		e.preventDefault();
		const li = (e.target as Element).closest<HTMLElement>('.pile li');
		menu = {
			x: Math.min(e.clientX, innerWidth - 300),
			y: Math.min(e.clientY, innerHeight - 140),
			card: li ? Number(li.dataset.i) : null
		};
	};
	const go = (i: number) => {
		menu = null;
		threw = false;
		show(i);
	};
	const random = () => {
		const others = pile.map((_, i) => i).filter((i) => i !== menu?.card);
		go(others[Math.floor(Math.random() * others.length)]);
	};
	const focusFirst = (node: HTMLElement) => node.querySelector('button')?.focus();

	// Now and then, never on a beat, the Shuffle button hops once.
	const hop = (node: HTMLElement) => {
		let timer: ReturnType<typeof setTimeout>;
		const next = () => {
			timer = setTimeout(
				() => {
					node.classList.remove('hop');
					void node.offsetWidth;
					node.classList.add('hop');
					next();
				},
				3000 + Math.random() * 9000
			);
		};
		const done = () => node.classList.remove('hop');
		node.addEventListener('animationend', done);
		next();
		return {
			destroy() {
				clearTimeout(timer);
				node.removeEventListener('animationend', done);
			}
		};
	};

	// On a phone the pile is one stack, flicked through like a deck: swipe
	// the top card left and it goes to the bottom; swipe right and the bottom
	// card comes back on top. deck[0] is the card on top.
	let deck = $state(pile.map((_, i) => i));
	const narrow = () => matchMedia('(max-width: 760px)').matches;

	const swipe = (e: PointerEvent, i: number) => {
		if (deck[0] !== i) return;
		const spot = spots[i];
		const start = e.clientX;
		let last = { x: e.clientX, t: performance.now() };
		let v = 0;
		let moved = false;
		threw = false;

		const move = (ev: PointerEvent) => {
			const dx = ev.clientX - start;
			if (!moved && Math.abs(dx) < 8) return;
			moved = true;
			heldCard = i;
			spot.x = dx;
			spot.spin = dx * 0.06;
			const now = performance.now();
			v = (ev.clientX - last.x) / Math.max(1, now - last.t);
			last = { x: ev.clientX, t: now };
		};

		const drop = () => {
			removeEventListener('pointermove', move);
			removeEventListener('pointerup', drop);
			removeEventListener('pointercancel', drop);
			heldCard = null;
			if (!moved) return;
			threw = true;
			const dx = spot.x;
			const away = Math.abs(dx) > 70 || Math.abs(v) > 0.5;
			if (away && dx < 0) {
				// off to the left, then tucked under the stack
				spot.x = -innerWidth;
				spot.spin = -20;
				setTimeout(() => {
					deck = [...deck.slice(1), i];
					spot.x = 0;
					spot.spin = 0;
				}, 220);
			} else if (away && dx > 0) {
				// the bottom card slides back in from the right, onto the top
				spot.x = 0;
				spot.spin = 0;
				const back = deck[deck.length - 1];
				heldCard = back;
				spots[back].x = innerWidth;
				spots[back].spin = 20;
				deck = [back, ...deck.slice(0, -1)];
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						heldCard = null;
						spots[back].x = 0;
						spots[back].spin = 0;
					})
				);
			} else {
				spot.x = 0;
				spot.spin = 0;
			}
		};

		addEventListener('pointermove', move);
		addEventListener('pointerup', drop);
		addEventListener('pointercancel', drop);
	};

	const grab = (e: PointerEvent, i: number) => {
		if (e.button !== 0) return;
		if (narrow()) return swipe(e, i);
		const li = e.currentTarget as HTMLLIElement;
		const field = li.parentElement!;
		const spot = spots[i];
		const start = { x: e.clientX, y: e.clientY, sx: spot.x, sy: spot.y };
		let last = { x: e.clientX, y: e.clientY, t: performance.now() };
		let v = { x: 0, y: 0 };
		let moved = false;
		spot.z = ++top;
		threw = false;

		// the whole page is the table: keep the card on it, measured once at
		// pickup so a card near the bottom cannot push the page longer
		const f = field.getBoundingClientRect();
		const ox = f.left + scrollX + li.offsetLeft;
		const oy = f.top + scrollY + li.offsetTop;
		const pageW = document.documentElement.clientWidth;
		const pageH = document.documentElement.scrollHeight;
		// up to 80% of a card may leave the page, so it can hang off an edge
		const hang = 0.8;
		const box = {
			minX: -ox - li.offsetWidth * hang,
			maxX: pageW - ox - li.offsetWidth * (1 - hang),
			minY: -oy,
			maxY: pageH - oy - li.offsetHeight
		};
		const bounds = () => box;

		const move = (ev: PointerEvent) => {
			const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
			if (!moved && Math.hypot(dx, dy) < 6) return;
			if (!moved) {
				moved = true;
				heldCard = i;
				li.setPointerCapture(ev.pointerId);
				document.documentElement.dataset.throwing = '';
			}
			const b = bounds();
			spot.x = Math.min(b.maxX, Math.max(b.minX, start.sx + dx));
			spot.y = Math.min(b.maxY, Math.max(b.minY, start.sy + dy));
			const now = performance.now(), dt = Math.max(1, now - last.t);
			v = { x: ((ev.clientX - last.x) / dt) * 16, y: ((ev.clientY - last.y) / dt) * 16 };
			last = { x: ev.clientX, y: ev.clientY, t: now };
		};

		const drop = () => {
			removeEventListener('pointermove', move);
			removeEventListener('pointerup', drop);
			removeEventListener('pointercancel', drop);
			heldCard = null;
			delete document.documentElement.dataset.throwing;
			if (!moved) return;
			threw = true;
			if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
			// slide on with friction, spinning with the throw, bouncing off the edges
			const glide = () => {
				const b = bounds();
				spot.x += v.x;
				spot.y += v.y;
				spot.spin += v.x * 0.25;
				if (spot.x < b.minX || spot.x > b.maxX) {
					spot.x = Math.min(b.maxX, Math.max(b.minX, spot.x));
					v.x *= -0.5;
				}
				if (spot.y < b.minY || spot.y > b.maxY) {
					spot.y = Math.min(b.maxY, Math.max(b.minY, spot.y));
					v.y *= -0.5;
				}
				v.x *= 0.92;
				v.y *= 0.92;
				if (Math.hypot(v.x, v.y) > 0.3 && heldCard !== i) requestAnimationFrame(glide);
			};
			requestAnimationFrame(glide);
		};

		addEventListener('pointermove', move);
		addEventListener('pointerup', drop);
		addEventListener('pointercancel', drop);
	};
	let box: HTMLDialogElement;
	const show = (i: number) => {
		if (threw) {
			threw = false;
			return;
		}
		shown = i;
		box.showModal();
		pushState(`/work/${slugOf(pile[i])}`, { shown: i });
	};
	const step = (by: number) => {
		if (shown === null) return;
		shown = (shown + by + pile.length) % pile.length;
		replaceState(`/work/${slugOf(pile[shown])}`, { shown });
	};
	// closing goes back to the page: undo our own history entry, or, when
	// the visitor landed on /work/<name> directly, just change the address
	const closed = () => {
		shown = null;
		if (page.state.shown !== undefined) history.back();
		else if (page.url.pathname !== '/') replaceState('/', {});
	};
	// the browser's back button closes the print
	$effect(() => {
		if (page.state.shown === undefined && open === null && box?.open) box.close();
	});
	const onBoxKey = (e: KeyboardEvent) => {
		if (e.key === 'ArrowRight') step(1);
		else if (e.key === 'ArrowLeft') step(-1);
	};

	/** One ink pass as an image: a pixel per knot, inked where the code has its bit. */
	function inkImage(codes: Uint8Array, cols: number, rows: number, bit: number, rgb: number[]) {
		const canvas = document.createElement('canvas');
		canvas.width = cols;
		canvas.height = rows;
		const ctx = canvas.getContext('2d')!;
		const img = ctx.createImageData(cols, rows);
		for (let i = 0; i < codes.length; i += 1) {
			if (!(codes[i] & bit)) continue;
			img.data[i * 4] = rgb[0];
			img.data[i * 4 + 1] = rgb[1];
			img.data[i * 4 + 2] = rgb[2];
			img.data[i * 4 + 3] = 255;
		}
		ctx.putImageData(img, 0, 0);
		return `url(${canvas.toDataURL()})`;
	}

	// landed on /work/<name>: open that print straight away
	onMount(() => {
		if (open !== null) {
			shown = open;
			box.showModal();
		}
	});

	onMount(() => {
		const seed = (Math.random() * 2 ** 32) >>> 0;
		const sign = () => (Math.random() < 0.5 ? -1 : 1);
		shift = {
			x: +(sign() * (2 + Math.random() * 3)).toFixed(1),
			y: +(sign() * (1.5 + Math.random() * 3)).toFixed(1),
			turn: +((Math.random() - 0.5) * 0.5).toFixed(2)
		};

		// Weave a rug to the band's size, a knot every few pixels, and weave it
		// again if the band changes width. Same seed, so the same rug.
		// ?field=meander (or bars, checker, fractal) weaves that field every time.
		// Otherwise each visit weaves a field other than the last one shown, so
		// a few reloads go through all of them.
		const asked = new URLSearchParams(location.search).get('field') ?? '';
		let last = '';
		try {
			last = localStorage.getItem('rug-field') ?? '';
		} catch {}
		const others = FIELDS.filter((f) => f !== last);
		const only = FIELDS.includes(asked)
			? asked
			: others[Math.floor(Math.random() * others.length)];
		try {
			localStorage.setItem('rug-field', only);
		} catch {}
		let woven = 0;
		/** @type {{ codes: Uint8Array, cols: number, rows: number } | null} */
		let rug: { codes: Uint8Array; cols: number; rows: number } | null = null;
		// print both passes in the current ink set; again whenever it changes
		const paint = () => {
			if (!rug) return;
			const inks = THEMES[inkSet()];
			blueInk.style.backgroundImage = inkImage(rug.codes, rug.cols, rug.rows, 1, rgb(inks.blue));
			pinkInk.style.backgroundImage = inkImage(rug.codes, rug.cols, rug.rows, 2, rgb(inks.pink));
		};
		const knot = () => (innerWidth < 700 ? 2 : 3);
		const lay = () => {
			const { width, height } = carpet.getBoundingClientRect();
			if (Math.abs(width - woven) < 2) return;
			woven = width;
			const cols = Math.ceil(width / knot());
			const rows = Math.ceil(height / knot());
			const cloth = weave(seed, cols, rows, only);
			field = cloth.field;
			rug = { codes: cloth.codes, cols, rows };
			paint();
		};
		let resize = 0;
		const watch = new ResizeObserver(() => {
			clearTimeout(resize);
			resize = window.setTimeout(lay, woven ? 150 : 0);
		});
		watch.observe(carpet);
		addEventListener('themechange', paint);
		const stop = () => {
			watch.disconnect();
			removeEventListener('themechange', paint);
		};

		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return stop;

		// Scrolling drifts the rug's pink pass. Only that layer gets the
		// value, so a frame restyles one element, not the page. With a mouse the layers ease after the scroll; on touch
		// they follow it, since momentum scrolling already eases and a second
		// ease on top only lags.
		const movers = [pinkInk].filter((el): el is HTMLElement => !!el);
		const ease = matchMedia('(pointer: coarse)').matches ? 1 : 0.2;
		let target = 0;
		let current = 0;
		let frame = 0;

		const tick = () => {
			current += (target - current) * ease;
			if (Math.abs(target - current) < 0.1) current = target;
			const s = current.toFixed(1);
			for (const el of movers) el.style.setProperty('--s', s);
			frame = current === target ? 0 : requestAnimationFrame(tick);
		};

		const onScroll = () => {
			target = Math.min(window.scrollY, 900);
			if (!frame) frame = requestAnimationFrame(tick);
		};

		addEventListener('scroll', onScroll, { passive: true });
		onScroll();

		return () => {
			stop();
			removeEventListener('scroll', onScroll);
			cancelAnimationFrame(frame);
		};
	});
</script>

<svelte:head>
	<title>{shown !== null ? `${pile[shown].title}, Koray Sels` : 'Koray Sels, cursor: pointer;'}</title>
	<meta name="description" content="{profile.name}. {profile.line} {profile.city}." />
	<meta property="og:type" content="website" />
	<meta
		property="og:url"
		content="https://www.koraysels.com/{open !== null ? `work/${slugOf(pile[open])}` : ''}"
	/>
	<meta property="og:title" content={open !== null ? `${pile[open].title}, ${profile.name}` : profile.name} />
	<meta property="og:description" content={profile.line} />
	<meta property="og:image" content="https://www.koraysels.com/og.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="{profile.name}, under a two-ink woven carpet pattern" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:image" content="https://www.koraysels.com/og.png" />
</svelte:head>

<svelte:window
	onpointerdown={(e) => menu && !(e.target as Element).closest('.menu') && (menu = null)}
	onkeydown={(e) => e.key === 'Escape' && (menu = null)}
	onscroll={() => (menu = null)}
	onblur={() => (menu = null)}
/>

{#if menu}
	<div class="menu" role="menu" style="left: {menu.x}px; top: {menu.y}px" use:focusFirst>
		{#if menu.card !== null}
			{@const card = menu.card}
			<button type="button" role="menuitem" onclick={() => go(card)}
				>Go to {pile[card].title}</button
			>
			<hr role="separator" />
		{/if}
		<button type="button" role="menuitem" onclick={random}>Go to a random project</button>
		<hr role="separator" />
		<button
			type="button"
			role="menuitem"
			onclick={() => {
				menu = null;
				shuffle();
			}}
		>
			<!-- two dice mid-tumble, one-bit, on a 12-cell grid drawn at 24px
			     so every pixel is one line weight (2px) -->
			<svg class="icon" viewBox="0 0 12 12" width="24" height="24" aria-hidden="true" shape-rendering="crispEdges">
				<path d="M0 0h8v1H0zM0 7h8v1H0zM0 0h1v8H0zM7 0h1v8H7zM2 2h1v1H2zM5 2h1v1H5zM2 5h1v1H2z" />
				<path class="face" d="M4 4h8v8H4z" />
				<path d="M4 4h8v1H4zM4 11h8v1H4zM4 4h1v8H4zM11 4h1v8h-1zM6 6h1v1H6zM9 6h1v1H9zM6 9h1v1H6zM9 9h1v1H9zM10 0h1v1h-1zM11 2h1v1h-1z" />
			</svg>
			Shuffle the pile
		</button>
	</div>
{/if}

{#snippet media(item: (typeof pile)[number], lazy: boolean)}
	{#if item.kind === 'video'}
		<video
			src={item.src}
			poster={item.poster}
			width={item.width}
			height={item.height}
			muted
			loop
			playsinline
			autoplay
			aria-label={item.alt}
		></video>
	{:else}
		<img
			src={item.src}
			alt={item.alt}
			width={item.width}
			height={item.height}
			loading={lazy ? 'lazy' : 'eager'}
			decoding="async"
		/>
	{/if}
	{#if lazy}
		<canvas
			class="thermal"
			aria-hidden="true"
			use:thermal={{ live: item.kind === 'video' || item.src.endsWith('.webp') }}
		></canvas>
	{/if}
{/snippet}

{#snippet caption(item: (typeof pile)[number])}
	{item.title}
	{#if item.credit}<span class="credit">{item.credit}</span>{/if}
{/snippet}

{#snippet pass(ink: string)}
	<span class="pass {ink}" aria-hidden="true">{profile.name}</span>
{/snippet}

<div
	class="page"
	style="--mx: {shift.x}px; --my: {shift.y}px; --mr: {shift.turn}deg"
>
	<header class="top">
		<p>{profile.company}</p>
		<button
			class="inks"
			type="button"
			aria-label="Change colours"
			onclick={() => setTheme(ORDER[(ORDER.indexOf(inkSet()) + 1) % ORDER.length])}
			><span></span><span></span></button
		>
		<p><a href="mailto:{profile.email}">{profile.email}</a></p>
	</header>

	<section class="hero">
		<div class="carpet" aria-hidden="true" bind:this={carpet} data-field={field}>
			<div class="ink blue" bind:this={blueInk}></div>
			<div class="ink pink" bind:this={pinkInk}></div>
		</div>
		<h1 aria-label={profile.name}>{@render pass('blue')}</h1>
		<p class="line">{profile.line}</p>
		<p class="role">{profile.role}</p>
	</section>

	<main>
		<section class="row">
			<h2>Earlier work</h2>
			<p class="names">
				{#each work as item, i (item.name)}{#if item.href}<a href={item.href}>{item.name}</a
						>{:else}{item.name}{/if}{#if i < work.length - 1}{', '}{/if}{/each}.
			</p>
		</section>

		{#if pile.length}
			<section class="row">
				<h2>The pile</h2>
				<div class="table" oncontextmenu={openMenu} role="presentation">
					<button type="button" class="shuffle" onclick={shuffle} use:hop>Shuffle</button>
				<ul
					class="pile"
					class:gather={phase === 'gather'}
					class:riffle={phase === 'riffle'}
					class:deal={phase === 'deal'}
					style="--n: {pile.length}"
				>
					{#each pile as item, i (item.src)}
						<li
							style="{toss(i)}; --i: {i}; --tidy: {((i % 5) - 2) * 1.5}deg; --z: {spots[i].z}; --k: {spots[i].k ?? 0}; --side: {(spots[i].k ?? 0) % 2 ? 1 : -1}; --depth: {deck.indexOf(i)}; --dx: {spots[i].x}px; --dy: {spots[i].y}px; --spin: {spots[i].spin}deg"
							data-i={i}
							class:held={heldCard === i}
							onpointerdown={(e) => grab(e, i)}
							ondragstart={(e) => e.preventDefault()}
						>
							<figure>
								<button type="button" class="enlarge" aria-label="Enlarge {item.title}" onclick={() => show(i)}
									>{@render media(item, true)}</button
								>
								<figcaption>{@render caption(item)}</figcaption>
							</figure>
						</li>
					{/each}
				</ul>
				</div>
			</section>

			<dialog
				class="lightbox"
				bind:this={box}
				aria-label="Picture"
				onclose={closed}
				onkeydown={onBoxKey}
				onclick={(e) => e.target === box && box.close()}
			>
				{#if shown !== null}
					{@const item = pile[shown]}
					<header>
						<span>{shown + 1}/{pile.length}</span>
						<span class="steps">
							<button type="button" onclick={() => step(-1)}>← Prev</button>
							<button type="button" onclick={() => step(1)}>Next →</button>
							<button type="button" onclick={() => box.close()}>Close ✕</button>
						</span>
					</header>
					<figure>
						{#key shown}{@render media(item, false)}{/key}
						<figcaption>{@render caption(item)}</figcaption>
						{#if item.description}<p class="description">{item.description}</p>{/if}
					</figure>
				{/if}
			</dialog>
		{/if}

		<section class="row">
			<h2>Contact</h2>
			<details class="contact">
				<summary>Get in touch</summary>
				<form
					name="contact"
					method="POST"
					action="/thanks"
					data-netlify="true"
					netlify-honeypot="bot-field"
				>
					<input type="hidden" name="form-name" value="contact" />
					<p class="hp">
						<label>Leave this empty <input name="bot-field" tabindex="-1" /></label>
					</p>

					<label for="name">Name</label>
					<input id="name" name="name" type="text" required autocomplete="name" />

					<label for="email">Email</label>
					<input id="email" name="email" type="email" required autocomplete="email" />

					<label for="message">Message</label>
					<textarea id="message" name="message" rows="5" required></textarea>

					<button type="submit">Send</button>
				</form>
			</details>
		</section>

		<section class="row">
			<h2>Elsewhere</h2>
			<p>
				{#each profile.socials as social, i (social.href)}<a href={social.href} rel="me"
						>{social.label}</a
					>{#if i < profile.socials.length - 1}{', '}{/if}{/each}
			</p>
		</section>
	</main>

	<footer class="row">
		<h2>Company</h2>
		<p>
			{profile.company}<br />
			{profile.city}<br />
			VAT {profile.vat}
		</p>
	</footer>
</div>

<style>
	.page {
		max-width: 1440px;
		margin: 0 auto;
		padding: 0 var(--gutter) var(--gutter);
	}

	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-1) 0;
	}

	/* the colour switch: the two inks, overprinted a knot off */
	.inks {
		position: relative;
		width: 24px;
		height: 24px;
		margin-left: auto;
		padding: 0;
		border: 0;
		background: none;
	}

	.inks span {
		position: absolute;
		width: 14px;
		height: 14px;
		mix-blend-mode: multiply;
	}

	.inks span:first-child {
		top: 3px;
		left: 3px;
		background: var(--blue);
	}

	.inks span:last-child {
		top: 7px;
		left: 7px;
		background: var(--pink);
	}

	.inks:hover span:last-child {
		top: 5px;
		left: 5px;
	}

	/* hero: the carpet, and the name printed half over it */

	.hero {
		position: relative;
	}

	/* edge to edge: out of the page's margins to the full width of the body.
	   cqw, not vw, which would count the scrollbar and overhang it. */
	.carpet {
		position: relative;
		width: 100cqw;
		margin-left: calc(50% - 50cqw);
		height: clamp(240px, 40vh, 440px);
	}

	/* --s is the eased scroll position, set by the script; 0 without it.
	   Each layer is one image, a pixel per knot, stretched to the band. */
	.ink {
		position: absolute;
		inset: 0;
		background-size: 100% 100%;
		background-repeat: no-repeat;
		image-rendering: pixelated;
		mix-blend-mode: multiply;
		-webkit-mask: var(--speckle);
		mask: var(--speckle);
	}

	/* the blue pass stays put; the pink one alone drifts a few pixels, so the
	   misregistration opens as you scroll */
	.ink.pink {
		will-change: transform;
		transform: translate(
				calc(var(--mx) - var(--s, 0) * 0.008px),
				calc(var(--my) + var(--s, 0) * 0.02px)
			)
			rotate(var(--mr));
	}

	h1 {
		display: grid;
		font-family: 'PP Mori', 'Pixel Operator', sans-serif;
		-webkit-font-smoothing: antialiased;
		font-weight: 800;
		font-size: clamp(52px, 10.5vw, 152px);
		line-height: 1;
		letter-spacing: -0.04em;
		/* clear of the carpet, on the next baseline */
		margin-top: var(--space-3);
		position: relative;
	}

	/* the name, one blue pass */
	.pass {
		grid-area: 1 / 1;
		mix-blend-mode: multiply;
		-webkit-mask: var(--speckle);
		mask: var(--speckle);
	}

	.pass.blue {
		color: var(--blue);
	}

	.line {
		font-size: var(--step-lead);
		line-height: 40px;
		max-width: 38ch; /* two lines on desktop */
		margin-top: var(--space-3);
	}

	/* the role belongs to the tagline: kept close, then a long pause */
	.role {
		margin: var(--space-1) 0 var(--space-5);
	}

	/* rows: the label sits tight over its content; rows a pause apart */
	main {
		display: grid;
		gap: var(--space-4);
	}

	.row {
		display: grid;
		gap: var(--space-1);
	}

	.row > :global(*) {
		min-width: 0;
	}

	h2 {
		font-size: var(--step-small);
	}

	.table {
		position: relative;
	}

	/* Shuffle sits in the middle of the pile, always above the prints
	   however many get thrown onto it, where the stack gathers */
	.shuffle {
		position: absolute;
		top: calc((100% - 640px) * 0.4 + 120px);
		left: 50%;
		z-index: 100000;
		/* --h is the button's height above the table. Its shadow stays on
		   the table: as the button rises it moves up-left by exactly as much
		   as the shadow's offset grows, so the shadow never moves */
		translate: calc(-50% + 6px - var(--h)) calc(6px - var(--h));
		padding: var(--space-1) var(--space-2);
		border: var(--rule) solid var(--blue);
		background: var(--paper);
		box-shadow: var(--h) var(--h) 0 var(--blue);

		color: var(--ink);
		font: inherit;
		font-size: var(--step-lead);
		line-height: 40px;
	}

	/* the right-click menu, after the first Macintosh: a thin frame with a
	   hard shadow, groups split by a dotted grey line, and the item under
	   the pointer printed in reverse */
	.menu {
		position: fixed;
		z-index: 100001;
		min-width: 200px;
		max-width: 300px;
		padding: 2px 0;
		border: var(--rule) solid var(--blue);
		background: var(--paper);
		box-shadow: 2px 2px 0 var(--blue);
	}

	.menu button {
		display: block;
		width: 100%;
		padding: 0 var(--space-2);
		border: 0;
		background: none;
		color: var(--ink);
		font: inherit;
		line-height: 24px;
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.menu button:hover,
	.menu button:focus-visible {
		background: var(--blue);
		color: var(--paper);
		outline: none;
	}

	.menu button:has(.icon) {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}

	.icon {
		flex: none;
		fill: currentColor;
	}

	.icon .face {
		fill: var(--paper);
	}

	.menu button:hover .icon .face,
	.menu button:focus-visible .icon .face {
		fill: var(--blue);
	}

	.menu hr {
		height: 0;
		margin: 3px 0;
		border: 0;
		border-top: var(--rule) dotted var(--pink);
	}

	.shuffle:hover {
		background: var(--pink);
	}

	/* one hop at a time, set off at uneven moments by the hop action */
	.shuffle.hop {
		animation: bob 1.1s;
	}

	.shuffle:active {
		animation: none;
		--h: 2px;
	}

	@property --h {
		syntax: '<length>';
		inherits: false;
		initial-value: 6px;
	}

	/* a slow float: it eases up, hangs at the top, then drops back like a
	   thrown thing does, fast at the bottom, and rests a beat */
	/* up, hang, drop, and one small bounce off the table */
	@keyframes bob {
		0% {
			--h: 6px;
			animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1);
		}
		40% {
			--h: 18px;
			animation-timing-function: cubic-bezier(0.32, 0, 0.67, 0);
		}
		70% {
			--h: 4px;
			animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1);
		}
		82% {
			--h: 8px;
			animation-timing-function: cubic-bezier(0.32, 0, 0.67, 0);
		}
		100% {
			--h: 6px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.shuffle {
			animation: none;
		}
	}

	.names {
		font-size: var(--step-lead);
		line-height: 40px;
	}

	/* the pile: polaroids dropped on the page, overlapping a little */
	/* a heap, not a grid: every print dropped somewhere in one field,
	   later ones landing on top */
	.pile {
		position: relative;
		/* room for the drop field plus one tall print hanging off its end */
		--fall: 640px;
		height: calc(var(--n) * 36px + var(--fall));
		margin: calc(-1 * var(--space-1)) 0 var(--space-3);
	}

	.pile li {
		position: absolute;
		top: calc((100% - var(--fall)) * var(--y) / 100);
		left: var(--x);
		z-index: var(--z);
		width: var(--w);
		translate: var(--dx) var(--dy);
		transform: rotate(calc(var(--r) + var(--spin)));
		transition: transform 0.25s cubic-bezier(0.25, 1, 0.5, 1);
		--s: 1;
		cursor: var(--cursor-palm), grab;
		touch-action: pan-y;
		user-select: none;
	}

	/* shuffle, first move: every print swept into one tidy stack in the
	   middle, a quick ripple from the first card to the last */
	.pile.gather li,
	.pile.riffle li {
		top: calc((100% - var(--fall)) * 0.4);
		left: calc(50% - var(--w) / 2);
		transform: rotate(var(--tidy));
	}

	.pile.gather li {
		transition:
			top 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--k) * 25ms),
			left 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--k) * 25ms),
			translate 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--k) * 25ms),
			transform 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--k) * 25ms),
			z-index 0s linear calc(var(--k) * 25ms);
	}

	/* second move: the riffle, each card in turn pulled out of the stack to
	   one side and pushed back in on top */
	.pile.riffle li {
		animation: riffle 0.5s cubic-bezier(0.65, 0, 0.35, 1) calc(var(--k) * 45ms) both;
		transition: z-index 0s linear calc(var(--k) * 45ms + 0.25s);
	}

	@keyframes riffle {
		50% {
			margin-left: calc(var(--side) * 22%);
			margin-top: -12px;
		}
	}

	/* third move: dealt off the stack one by one, top card first,
	   each flicked out and settling where it lands */
	.pile.deal li {
		left: var(--x);
		transition:
			top 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--k) * 60ms),
			left 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--k) * 60ms),
			width 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--k) * 60ms),
			transform 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--k) * 60ms),
			z-index 0s linear calc(var(--k) * 60ms);
	}

	@media (prefers-reduced-motion: reduce) {
		.pile.gather li,
		.pile.deal li {
			transition: none;
		}
	}

	/* lifting a print: the card rises toward you (bigger, nudged up-left)
	   while its shadow stays flat on the table, so the gap opens */
	.pile li:hover,
	.pile li:focus-within {
		--s: 1.03;
		--lift: 8px;
	}

	.pile .enlarge {
		cursor: inherit;
	}

	/* every picture in the pile is a thermal print until you look closer:
	   on hover the dots slowly give way to the colour underneath */
	.thermal {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		image-rendering: pixelated;
		pointer-events: none;
		/* back to print quickly once you look away */
		transition: opacity 0.8s ease-out;
	}

	/* the colour develops slowly, like a photo in the tray */
	.pile li:hover .thermal,
	.pile li:focus-within .thermal {
		opacity: 0;
		transition: opacity 5s ease-in-out;
	}

	/* in the hand: lifted, no easing so it sticks to the pointer */
	.pile li.held {
		z-index: 999;
		--s: 1.05;
		--lift: 16px;
		transition: none;
	}

	.pile li.held figure {
		transition: none;
	}

	/* the shadow lies on the table, the same size as the print */
	.pile li::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: var(--blue);
		translate: 6px 6px;
	}

	/* the print: white border, a deep chin for the caption, and a solid
	   blue shadow a few pixels off */
	.pile figure {
		background: var(--paper);
		padding: var(--space-1) var(--space-1) 0;
		border: var(--rule) solid var(--blue);
		transform: translate(calc(-1 * var(--lift, 0px)), calc(-1 * var(--lift, 0px)))
			scale(var(--s, 1));
		transition: transform 0.25s cubic-bezier(0.25, 1, 0.5, 1);
	}

	.enlarge {
		position: relative;
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
	}

	.pile img,
	.pile video {
		display: block;
		width: 100%;
		height: auto;
	}

	.pile figcaption {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-2);
		padding: var(--space-1) 2px var(--space-3);
	}

	/* the lightbox: the print pinned flat on bare paper, no dimmer, no
	   fade; a bar of plain commands across the top */
	.lightbox {
		width: 100vw;
		max-width: none;
		height: 100dvh;
		max-height: none;
		margin: 0;
		padding: var(--space-2) var(--gutter) var(--space-3);
		border: 0;
		background: var(--paper);
		color: var(--ink);
		overflow: auto;
	}

	.lightbox[open] {
		display: grid;
		grid-template-rows: auto auto;
		align-content: start;
		gap: var(--space-3);
	}

	.lightbox::backdrop {
		background: var(--paper);
	}

	.lightbox header {
		display: flex;
		justify-content: space-between;
		gap: var(--space-2);
		border-bottom: var(--rule) solid var(--blue);
		padding-bottom: var(--space-1);
	}

	.steps {
		display: flex;
		gap: var(--space-3);
	}

	.steps button {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
	}

	.steps button:hover {
		background: var(--pink);
	}

	.lightbox figure {
		display: grid;
		justify-items: center;
		align-content: start;
		gap: var(--space-2);
		min-height: 0;
	}

	.lightbox img,
	.lightbox video {
		display: block;
		width: auto;
		max-width: 100%;
		height: auto;
		max-height: calc(100dvh - 200px);
		border: var(--rule) solid var(--blue);
		box-shadow: 8px 8px 0 var(--blue);
	}

	.lightbox figcaption {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0 var(--space-2);
		text-align: center;
	}

	.description {
		max-width: 60ch;
		font-weight: 400;
		text-align: center;
	}

	.credit {
		font-weight: 400;
	}

	.credit {
		flex-basis: 100%;
	}

	.contact summary {
		list-style: none;
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		font-size: var(--step-lead);
		line-height: 40px;
		width: fit-content;
	}

	.contact summary::-webkit-details-marker {
		display: none;
	}

	.contact summary::before {
		content: '+';
		width: 1ch;
	}

	.contact[open] summary::before {
		content: '\2013';
	}

	.contact summary:hover {
		background: var(--pink);
	}

	form {
		display: grid;
		gap: var(--space-1);
		max-width: 32rem;
		margin-top: var(--space-3);
	}

	.hp {
		position: absolute;
		left: -9999px;
	}

	label + input,
	label + textarea {
		margin-bottom: var(--space-2);
	}

	input,
	textarea {
		font: inherit;
		color: var(--ink);
		background: var(--paper);
		border: var(--rule) solid var(--ink);
		border-radius: 0;
		padding: var(--space-1) var(--space-2);
		width: 100%;
	}

	textarea {
		resize: vertical;
	}

	input:focus,
	textarea:focus {
		outline: var(--rule) solid var(--pink);
		outline-offset: 0;
	}

	button[type='submit'] {
		justify-self: start;
		font: inherit;
		border: var(--rule) solid var(--ink);
		background: var(--ink);
		color: var(--paper);
		padding: var(--space-1) var(--space-3);
	}

	button[type='submit']:hover {
		background: var(--pink);
		color: var(--ink);
	}

	footer.row {
		margin-top: var(--space-4);
		padding-bottom: var(--space-3);
	}

	@media (max-width: 760px) {
		.names {
			font-size: var(--step-body);
			line-height: 24px;
		}

		/* a step above the body, off the bitmap's 16px grid by choice */
		.line {
			font-size: 20px;
			line-height: 32px;
		}

		.role {
			margin-bottom: var(--space-4);
		}

		/* on a phone the prints are one messy stack to flick through */
		.pile {
			--fall: 0px;
			height: calc(82vw * 4 / 3 + 150px);
			margin-bottom: 0;
		}

		.pile li {
			top: var(--jy);
			left: 50%;
			z-index: calc(100 - var(--depth));
			width: 82%;
			translate: calc(-50% + var(--jx) + var(--dx)) 0;
			transform: rotate(calc(var(--jr) + var(--spin)));
			transition:
				translate 0.35s cubic-bezier(0.25, 1, 0.5, 1),
				transform 0.35s cubic-bezier(0.25, 1, 0.5, 1);
		}

		/* only the top card can be lifted */
		.pile li:hover,
		.pile li:focus-within {
			--s: 1;
			--lift: 0px;
		}

		.pile.gather li,
		.pile.riffle li {
			top: 0;
			left: 50%;
			translate: -50% 0;
			transform: rotate(0deg);
		}

		.pile.riffle li {
			transition: z-index 0s linear calc(var(--k) * 45ms + 0.25s);
		}

		.pile.deal li {
			left: 50%;
			transition:
				translate 0.5s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--depth) * 40ms),
				transform 0.5s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--depth) * 40ms),
				top 0.5s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--depth) * 40ms),
				z-index 0s linear calc(var(--depth) * 40ms);
		}

		/* Shuffle sits right under the stack */
		.table {
			padding-bottom: 72px;
		}

		.shuffle {
			top: auto;
			bottom: 0;
		}
	}
</style>

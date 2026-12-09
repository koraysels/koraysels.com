<script lang="ts">
	import { onMount } from 'svelte';
	import { profile, work } from '#lib/data';
	import { pile } from '#lib/pile';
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
		const down = (i / (pile.length - 1)) * 92 + r(3) * 8;
		return [
			`--r: ${(r(1) * 30 - 15).toFixed(1)}deg`,
			`--w: ${(24 + r(2) * 14).toFixed(0)}%`,
			`--y: ${Math.min(down, 100).toFixed(1)}`,
			`--x: ${(r(4) * 64 + 2).toFixed(1)}%`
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
	type Spot = { x: number; y: number; spin: number; z: number };
	let spots = $state<Spot[]>(pile.map((_, i) => ({ x: 0, y: 0, spin: 0, z: i })));
	let heldCard = $state<number | null>(null);
	let top = pile.length;
	let threw = false; // swallows the click that ends a drag

	// Shuffle in two moves, like by hand: sweep every print into one neat
	// stack in the middle, then deal them out again one at a time, bottom
	// card first, each to a new place. Cards only ease while this runs, so
	// throws stay direct.
	let phase = $state<'' | 'gather' | 'deal'>('');
	const shuffle = () => {
		if (phase) return;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		phase = 'gather';
		spots = spots.map((p) => ({ ...p, x: 0, y: 0, spin: 0 }));
		setTimeout(
			() => {
				round++;
				const order = pile.map((_, i) => i).sort(() => Math.random() - 0.5);
				spots = pile.map((_, i) => ({ x: 0, y: 0, spin: 0, z: order[i] }));
				top = pile.length;
				phase = 'deal';
				setTimeout(() => (phase = ''), still ? 0 : 700 + pile.length * 60);
			},
			still ? 0 : 650
		);
	};

	const grab = (e: PointerEvent, i: number) => {
		if (e.button !== 0) return;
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
		const box = {
			minX: -ox, maxX: pageW - ox - li.offsetWidth,
			minY: -oy, maxY: pageH - oy - li.offsetHeight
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
	};
	const step = (by: number) => {
		if (shown !== null) shown = (shown + by + pile.length) % pile.length;
	};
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
	<title>Koray Sels, cursor: pointer;</title>
	<meta name="description" content="{profile.name}. {profile.line} {profile.city}." />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://www.koraysels.com/" />
	<meta property="og:title" content={profile.name} />
	<meta property="og:description" content={profile.line} />
	<meta property="og:image" content="https://www.koraysels.com/og.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="{profile.name}, under a two-ink woven carpet pattern" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:image" content="https://www.koraysels.com/og.png" />
</svelte:head>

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
				<div class="table">
					<button type="button" class="shuffle" onclick={shuffle}>Shuffle</button>
				<ul
					class="pile"
					class:gather={phase === 'gather'}
					class:deal={phase === 'deal'}
					style="--n: {pile.length}"
				>
					{#each pile as item, i (item.src)}
						<li
							style="{toss(i)}; --i: {i}; --tidy: {((i % 5) - 2) * 1.5}deg; --z: {spots[i].z}; --dx: {spots[i].x}px; --dy: {spots[i].y}px; --spin: {spots[i].spin}deg"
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
				onclose={() => (shown = null)}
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
		top: calc((100% - 500px) * 0.4 + 120px);
		left: 50%;
		z-index: 100000;
		translate: -50% 0;
		padding: var(--space-1) var(--space-2);
		border: 2px solid var(--blue);
		background: var(--paper);
		box-shadow: 6px 6px 0 var(--blue);
		color: var(--ink);
		font: inherit;
		font-size: var(--step-lead);
		line-height: 40px;
	}

	.shuffle:hover {
		background: var(--pink);
	}

	.shuffle:active {
		translate: calc(-50% + 4px) 4px;
		box-shadow: 2px 2px 0 var(--blue);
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
		--fall: 500px;
		height: calc(var(--n) * 64px + var(--fall));
		margin: var(--space-3) 0 var(--space-4);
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
	.pile.gather li {
		top: calc((100% - var(--fall)) * 0.4);
		left: calc(50% - var(--w) / 2);
		transform: rotate(var(--tidy));
		transition:
			top 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--i) * 12ms),
			left 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--i) * 12ms),
			translate 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--i) * 12ms),
			transform 0.45s cubic-bezier(0.5, 0, 0.75, 0) calc(var(--i) * 12ms);
	}

	/* second move: dealt off the stack one by one, bottom card first,
	   each flicked out and settling where it lands */
	.pile.deal li {
		left: var(--x);
		transition:
			top 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--z) * 60ms),
			left 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--z) * 60ms),
			width 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--z) * 60ms),
			transform 0.6s cubic-bezier(0.16, 1, 0.3, 1) calc(var(--z) * 60ms);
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
		border: 2px solid var(--blue);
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
		grid-template-rows: auto 1fr;
		gap: var(--space-3);
	}

	.lightbox::backdrop {
		background: var(--paper);
	}

	.lightbox header {
		display: flex;
		justify-content: space-between;
		gap: var(--space-2);
		border-bottom: 2px solid var(--blue);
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
		align-content: center;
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
		border: 2px solid var(--blue);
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

		/* on a phone the prints stack, swinging left and right */
		.pile {
			--fall: 400px;
			height: calc(var(--n) * 110px + var(--fall));
		}

		.pile li {
			width: 64%;
			left: calc(var(--x) * 0.48 + 2%);
		}
	}
</style>

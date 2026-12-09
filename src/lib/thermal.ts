import { rgb } from './theme.js';

/**
 * A thermal print of the picture underneath: the canvas sits on top of an
 * <img> or <video> (its previous sibling) and shows it as dots or no dots,
 * Floyd–Steinberg diffused exactly like the flash ticket printer, and
 * shown the way its emulator shows paper: thermal black is a dark grey,
 * never pure black. Moving pictures (video, animated
 * webp) are reprinted a dozen times a second while on screen.
 */
export function thermal(canvas: HTMLCanvasElement, { live = false } = {}) {
	const media = canvas.previousElementSibling as HTMLImageElement | HTMLVideoElement;
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	const DOT = 1; // css px per printed dot
	let raf = 0;
	let visible = false;
	let last = 0;
	let inks = { dot: [34, 32, 38], paper: [255, 255, 255] };

	// css may hold short hex (#fff); widen it before parsing
	const hex = (v: string) => {
		v = v.trim();
		return v.length === 4 ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v;
	};

	const readInks = () => {
		const css = getComputedStyle(document.documentElement);
		inks = { dot: [34, 32, 38], paper: rgb(hex(css.getPropertyValue('--paper'))) };
	};

	const ready = () =>
		media instanceof HTMLVideoElement
			? media.readyState >= 2
			: media.complete && media.naturalWidth > 0;

	const print = () => {
		if (!ready() || !canvas.clientWidth) return;
		const w = Math.max(60, Math.round(canvas.clientWidth / DOT));
		const h = Math.max(1, Math.round(w * (canvas.clientHeight / canvas.clientWidth)));
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		ctx.drawImage(media, 0, 0, w, h);
		const img = ctx.getImageData(0, 0, w, h);
		const d = img.data;
		const grey = new Float32Array(w * h);
		for (let i = 0; i < w * h; i++) {
			const g = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
			grey[i] = g;
		}
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const i = y * w + x;
				const old = grey[i];
				const nu = old < 128 ? 0 : 255;
				const err = old - nu;
				grey[i] = nu;
				if (x + 1 < w) grey[i + 1] += (err * 7) / 16;
				if (y + 1 < h) {
					if (x > 0) grey[i + w - 1] += (err * 3) / 16;
					grey[i + w] += (err * 5) / 16;
					if (x + 1 < w) grey[i + w + 1] += err / 16;
				}
			}
		}
		const { dot, paper } = inks;
		for (let i = 0; i < w * h; i++) {
			const c = grey[i] === 0 ? dot : paper;
			d[i * 4] = c[0];
			d[i * 4 + 1] = c[1];
			d[i * 4 + 2] = c[2];
			d[i * 4 + 3] = 255;
		}
		ctx.putImageData(img, 0, 0);
	};

	const tick = (t: number) => {
		raf = requestAnimationFrame(tick);
		if (t - last < 80) return;
		last = t;
		print();
	};

	const run = () => {
		cancelAnimationFrame(raf);
		if (live && visible) raf = requestAnimationFrame(tick);
	};

	const seen = new IntersectionObserver(([entry]) => {
		visible = entry.isIntersecting;
		if (visible) print();
		run();
	});
	seen.observe(canvas);

	const resized = new ResizeObserver(() => print());
	resized.observe(canvas);

	const reink = () => {
		readInks();
		print();
	};
	readInks();
	addEventListener('themechange', reink);
	media.addEventListener('load', print);
	media.addEventListener('loadeddata', print);
	print();

	return {
		destroy() {
			cancelAnimationFrame(raf);
			seen.disconnect();
			resized.disconnect();
			removeEventListener('themechange', reink);
			media.removeEventListener('load', print);
			media.removeEventListener('loadeddata', print);
		}
	};
}

/**
 * THE PILE: pictures and clips, laid out as a loose stack of polaroids.
 *
 * The items live in pile.json so they can be edited without touching code.
 * Files go in static/pile/ and are referenced as /pile/<file>. Give each its
 * pixel size, so the page does not jump as they load. Videos play muted and
 * looped, without controls: keep them short.
 */

import items from './pile.json';

export type PileItem = {
	kind: 'image' | 'video';
	src: string;
	/** a still for a video, shown until it plays */
	poster?: string;
	width: number;
	height: number;
	alt: string;
	title: string;
	/** who made it with whom, shown under the title */
	credit?: string;
	/** a longer note, shown only when the print is enlarged */
	description?: string;
	tags: string[];
	href?: string;
};

export const pile = items as PileItem[];

/** The print's own address under /work/, from its file name. */
// (a clip goes by its poster, so it never clashes with a photo of the same name)
export const slugOf = (item: PileItem) =>
	(item.poster ?? item.src).split('/').pop()!.replace(/\.\w+$/, '');

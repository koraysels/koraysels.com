import { error } from '@sveltejs/kit';
import { pile, slugOf } from '#lib/pile';

// one prerendered page per print, so /work/<name> can be shared and opened
export const entries = () => pile.map((item) => ({ slug: slugOf(item) }));

export const load = ({ params }) => {
	const open = pile.findIndex((item) => slugOf(item) === params.slug);
	if (open < 0) error(404, 'Not in the pile');
	return { open };
};

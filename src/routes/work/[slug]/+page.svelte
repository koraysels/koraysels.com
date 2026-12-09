<script lang="ts">
	import Home from '../../+page.svelte';

	let { data } = $props();
</script>

<Home open={data.open} />

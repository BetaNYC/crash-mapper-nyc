import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	// Let tailnet machine names (office-mac.taila9615a.ts.net) reach the dev and preview servers.
	server: { allowedHosts: ['.ts.net'] },
	preview: { allowedHosts: ['.ts.net'] },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// crashmapper.nyc serves the site from its root. Set BASE_PATH only to try it in a folder.
			paths: { base: process.env.BASE_PATH ?? '' }
		})
	]
});

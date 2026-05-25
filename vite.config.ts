import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			// Suppress a11y warnings that don't affect functionality
			onwarn(warning, handler) {
				if (warning.code.startsWith('a11y_')) return;
				handler(warning);
			}
		})
	],
	server: {
		port: 3000,
		host: '0.0.0.0',
		allowedHosts: 'all'
	}
});

// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import instruments from './src/data/instruments.json' with { type: 'json' };

export default defineConfig({
	site: 'https://guitars.mrfloris.com',
	// Omit the controls and client transfers together. Local storage stays compatible.
	vite: { define: { __DEVICE_SYNC_ENABLED__: false } },
	integrations: [
		starlight({
			title: "Floris' Guitars & Gear",
			description: 'A personal collection of left-handed guitars, gear, songs and stories.',
			customCss: ['./src/styles/custom.css'],
			components: {
				Hero: './src/components/HomeHero.astro',
				PageTitle: './src/components/ArchiveTitle.astro',
				SiteTitle: './src/components/Brand.astro',
			},
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/mrfloris/guitars' }],
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'Collection overview', slug: 'guitars' },
						{ label: 'Songs & tabs', slug: 'music/songs' },
						{ label: 'My notebook', slug: 'notebook' },
						{ label: 'Journal', slug: 'blog' },
					],
				},
				{
					label: 'Instruments',
					items: instruments.filter(({slug}) => slug).map(({name, sidebarLabel, slug}) => ({
						label: sidebarLabel || name, slug: `guitars/${slug}`,
					})),
				},
				{
					label: 'Gear & plans',
					items: [
						{ label: 'Gear overview', slug: 'gear' },
						{ label: 'Amps', slug: 'gear/amps' },
						{ label: 'Pedalboards', slug: 'gear/pedalboards' },
						{ label: 'Accessories', slug: 'gear/accessories' },
						{ label: 'Wishlist', slug: 'wishlist' },
					],
				},
				{ label: 'About the archive', slug: 'about/archive' },
			],
		}),
	],
});

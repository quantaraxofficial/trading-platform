// (neutral greys, from white to black)
const MONO = { 50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#f4f4f5', 400: '#e4e4e7', 500: '#71717a', 600: '#3f3f46', 700: '#27272a', 800: '#18181b', 900: '#0f0f11', 950: '#09090b' };

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        // VelorisCharts: black and white like its logo — the purple family becomes greys
        purple: MONO, violet: MONO, indigo: MONO, fuchsia: MONO, pink: MONO, rose: MONO,
      },
    },
  },
  plugins: [],
}

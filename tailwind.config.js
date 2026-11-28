/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '!./src/engine/export.ts'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'] },
      colors: {
        ink: { 50: '#f6f7f9', 100: '#eceef2', 200: '#d5d9e1', 300: '#b0b7c5', 400: '#848ea3', 500: '#646e84', 600: '#4f586c', 700: '#414858', 800: '#2a2f3a', 900: '#1a1d24', 950: '#111318' },
        accent: { 50: '#eef4ff', 100: '#dbe6ff', 500: '#3b6cf6', 600: '#2853e0', 700: '#1f42b5' },
      },
    },
  },
  plugins: [],
};

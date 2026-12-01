/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { ink: '#16141f', brand: { DEFAULT: '#f26419', strong: '#d9480f', soft: '#fff1e8', glow: '#ff8a3d', text: '#ffb27d' }, muted: '#6b6878' },
      fontFamily: { sans: ['Inter Variable', 'Inter', 'SF Pro Text', 'Segoe UI', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      colors: {
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#0071e3',
          600: '#0066cc',
          700: '#0055b3',
        },
        apple: {
          bg: '#f5f5f7',
          surface: '#ffffff',
          subtle: '#efeff4',
          ink: '#1d1d1f',
          muted: '#6e6e73',
        }
      }
    },
  },
  plugins: [],
}

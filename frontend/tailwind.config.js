/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ground: '#0a0e17',
        'ground-2': '#0d1220',
        ink: '#e8ecf4',
        mote: '#96a2b8',
        faint: '#808ba4',
        line: 'rgba(255,255,255,0.08)',
      },
      fontFamily: {
        display: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        glass: '0 18px 38px -18px rgba(0,0,0,0.7)',
        lift: '0 1px 0 rgba(255,255,255,0.03) inset, 0 12px 28px -14px rgba(0,0,0,0.6)',
      },
    },
  },
  plugins: [],
}

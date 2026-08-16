/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#5b5bff',
          2: '#7d7dff',
          3: '#eef0ff',
          soft: '#f5f7ff',
        },
        ink: {
          DEFAULT: '#1f2330',
          2: '#4a4f5e',
        },
        soft: '#9aa0b4',
        line: '#e7e9f2',
        page: '#f3f5fa',
        ok: '#19c37d',
        warn: '#ff6e6e',
        danger: '#ff4d6a',
      },
      boxShadow: {
        card: '0 6px 18px rgba(91,91,255,.08)',
        'card-2': '0 2px 6px rgba(20,20,40,.06)',
      },
    },
  },
  plugins: [],
}

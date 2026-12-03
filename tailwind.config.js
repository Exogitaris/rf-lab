/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lab: {
          bg: '#05080c',
          panel: '#0b1118',
          panel2: '#101923',
          line: '#1c2a38',
          grid: '#13202c',
          text: '#c9d7e3',
          dim: '#6f8496',
          sig: '#39ff9f',
          noise: '#5aa9ff',
          warn: '#ffb547',
          bad: '#ff4d6a',
          obst: '#c48a4a',
          jam: '#ff5ad1',
        },
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};

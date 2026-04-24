/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace']
      },
      colors: {
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
          950: '#1e1b4b'
        },
        accent: {
          50:  '#fdf4ff',
          100: '#fae8ff',
          200: '#f5d0fe',
          300: '#f0abfc',
          400: '#e879f9',
          500: '#d946ef',
          600: '#c026d3',
          700: '#a21caf'
        }
      },
      boxShadow: {
        card:     '0 1px 2px 0 rgb(15 23 42 / 0.04), 0 1px 3px 0 rgb(15 23 42 / 0.04)',
        cardHover:'0 10px 25px -5px rgb(15 23 42 / 0.10), 0 8px 10px -6px rgb(15 23 42 / 0.06)',
        glow:     '0 0 0 1px rgb(99 102 241 / 0.35), 0 8px 24px -6px rgb(99 102 241 / 0.35)',
        inset:    'inset 0 1px 0 0 rgb(255 255 255 / 0.5)'
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 40%, #d946ef 100%)',
        'brand-soft':     'linear-gradient(135deg, #eef2ff 0%, #faf5ff 50%, #fdf4ff 100%)',
        'mesh':           'radial-gradient(at 15% 10%, rgb(199 210 254 / 0.55) 0, transparent 50%), radial-gradient(at 85% 0%, rgb(245 208 254 / 0.45) 0, transparent 50%), radial-gradient(at 50% 100%, rgb(199 210 254 / 0.35) 0, transparent 45%)'
      },
      keyframes: {
        shimmer: {
          '0%':   { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' }
        },
        floatY: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%':      { transform: 'translateY(-4px)' }
        },
        fadeInUp: {
          '0%':   { opacity: 0, transform: 'translateY(6px)' },
          '100%': { opacity: 1, transform: 'translateY(0)' }
        }
      },
      animation: {
        shimmer:  'shimmer 2.2s linear infinite',
        floatY:   'floatY 4s ease-in-out infinite',
        fadeInUp: 'fadeInUp 0.35s ease-out both'
      }
    }
  },
  plugins: []
};

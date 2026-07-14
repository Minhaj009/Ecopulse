/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        eco: {
          bg: "#0b1120",
          panel: "#111c30",
          border: "#1e2d47",
          accent: "#34d399",
          muted: "#94a3b8",
          card: "#111c30",
          text: "#e2e8f0",
          dark: "#0b1120",
        },
      },
    },
  },
  plugins: [],
};

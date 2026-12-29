/** @type {import('tailwindcss').Config} */
// Het design staat grotendeels als component-CSS in src/index.css (variabelen op <html data-theme>).
export default {
  // De meetmodules van het dagrapport (#1616) komen niet op de site: hun woorden mogen geen CSS opleveren.
  content: ["./index.html", "./src/**/*.{ts,tsx}", "!./src/dagrapport.tsx", "!./src/feitdubbelmeting.ts"],
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"],
      },
    },
  },
  plugins: [],
};

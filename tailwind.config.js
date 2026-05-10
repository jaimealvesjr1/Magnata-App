/** @type {import('tailwindcss').Config} */
export default {
  // Este array 'content' diz ao Tailwind onde procurar as classes de estilo (como 'bg-purple-700') para o teu banco.
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}

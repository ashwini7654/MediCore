import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f0f7fc",
          100: "#dcecf7",
          200: "#b8d9f0",
          500: "#1f78c1",
          600: "#1562a3",
          700: "#0F4C81",
          800: "#0c3d68",
          900: "#092f50",
        },
        clinical: {
          blue: "#0F4C81",
          teal: "#0D9488",
        },
      },
    },
  },
  plugins: [],
};

export default config;

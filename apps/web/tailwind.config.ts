import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    // These replace Tailwind's own colours, weights and corners, so a page can't use anything outside the design.
    colors: {
      transparent: "transparent",
      current: "currentColor",
      paper: "#FFFFFF",
      ink: "#14201B",
      muted: "#59655F",
      line: "#DADEDA",
      edge: "#89938D",
      linen: "#EFEEEB",
      green: "#17493A",
      marigold: "#F2B233",
      tomato: "#C23B26",
      cobalt: "#2447B5",
      sky: "#2F7396"
    },
    fontWeight: { normal: "400", medium: "500", semibold: "600", bold: "700" },
    borderRadius: { none: "0", DEFAULT: "4px", full: "9999px" },
    boxShadow: { none: "none", menu: "0 12px 32px rgb(20 32 27 / 0.16)" },
    fontSize: {
      sm: ["0.90625rem", "1.45"],
      base: ["1rem", "1.5"],
      lg: ["1.125rem", "1.5"],
      xl: ["1.25rem", "1.2"],
      "2xl": ["1.5rem", "1.15"],
      "3xl": ["1.75rem", "1.1"],
      "4xl": ["2.125rem", "1.08"],
      "5xl": ["2.625rem", "1.08"],
      "6xl": ["3.25rem", "1.05"],
      "7xl": ["4rem", "1"]
    },
    extend: {
      fontFamily: {
        sans: ["var(--font-text)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-text)", "system-ui", "sans-serif"]
      },
      maxWidth: { page: "90rem" }
    }
  },
  plugins: []
};

export default config;

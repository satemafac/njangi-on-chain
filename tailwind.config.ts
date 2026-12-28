import type { Config } from "tailwindcss";

// Every neutral, status and info scale is tuned to the brand, so a utility such
// as `text-slate-500` or `bg-emerald-50` lands on the Njangi palette by default.
const warm = {
  50: "#FAF7F1", 100: "#F3ECDF", 200: "#E4DAC8", 300: "#CFC2AB", 400: "#857963", 500: "#6A5F4F",
  600: "#554B3D", 700: "#3F372C", 800: "#2A241C", 900: "#1A150F", 950: "#120E0A",
};
// Gold: the pot, and the one action that moves it.
const golden = {
  50: "#FDF5E2", 100: "#FBE9C2", 200: "#F3D595", 300: "#EBC063", 400: "#E8B04B", 500: "#D3962F",
  600: "#A86F16", 700: "#85540C", 800: "#6B4309", 900: "#523307", 950: "#2F1D03",
};
// Leaf: settled, done, received.
const leaf = {
  50: "#EEF5EC", 100: "#DBEBDA", 200: "#B7D7B9", 300: "#86BC8E", 400: "#4F9862", 500: "#2F7E4A",
  600: "#20693C", 700: "#1A5531", 800: "#164428", 900: "#113520", 950: "#0A2115",
};
// Camwood, after the red-brown powder: late, stopped, cannot be undone.
const camwood = {
  50: "#FCF1EC", 100: "#F8DED4", 200: "#F0BEAD", 300: "#E1937C", 400: "#CC6449", 500: "#B54A2F",
  600: "#9C3A21", 700: "#7F2E1A", 800: "#672617", 900: "#522014", 950: "#2D0F08",
};
// Ndop, after the indigo cloth: neutral information.
const ndop = {
  50: "#EFF1F7", 100: "#DEE3EF", 200: "#BFC8E0", 300: "#94A2CA", 400: "#6577AE", 500: "#465A96",
  600: "#36477C", 700: "#2C3A66", 800: "#253053", 900: "#1F2843", 950: "#131929",
};

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/content/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-text)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "system-ui", "sans-serif"],
      },
      colors: {
        slate: warm, gray: warm, zinc: warm, neutral: warm, stone: warm,
        amber: golden, yellow: golden, orange: golden,
        emerald: leaf, green: leaf, teal: leaf, lime: leaf,
        red: camwood, rose: camwood, pink: camwood,
        blue: ndop, sky: ndop, cyan: ndop, indigo: ndop, violet: ndop, purple: ndop, fuchsia: ndop,
        leaf, camwood, ndop,

        // The signed-in app's canvas: warm paper under black ink.
        paper: {
          DEFAULT: "#FBF8F2", // page
          sunk: "#F3ECDF", // recessed fills, inputs' resting state
          line: "#E4DAC8", // hairlines
        },
        soot: {
          DEFAULT: "#1A150F", // primary text on paper
          2: "#554B3D", // secondary text (8:1)
          3: "#6A5F4F", // captions (5.9:1)
        },

        background: "var(--background)",
        foreground: "var(--foreground)",

        // The public-site palette. Every public page (landing, /learn, /faq,
        // /pricing, /blog) sits on one dark system: a warm black
        // canvas, tiles lifted a few steps above it, labels stepping down in
        // contrast rather than hue, gold the single accent.
        //
        // `ink` / `cream` / `sand` are the names the long-form marketing pages
        // were written against (2026-08); `night` / `mist` below are the
        // landing's names for the same values. Both resolve to one set of
        // neutrals so the pages cannot drift onto different greys again.
        ink: {
          DEFAULT: "#0F0C09", // page background, and the theme-color meta
          deep: "#0A0806",
          surface: "#1A1612", // cards
          border: "#373027",
          inner: "#241F19",
        },
        gold: {
          DEFAULT: "#E8B04B", // accents, eyebrows, active states
          hi: "#f6d99a", // highlights and focus rings
          deep: "#C8902F", // gradient end
          on: "#1A150F", // text on a gold fill
        },
        cream: {
          DEFAULT: "#F8F1E4", // headings, primary labels
          muted: "#DDD3C2", // secondary text and links
          cowrie: "#EDE4D3", // the heritage accent — cultural names
        },
        sand: {
          DEFAULT: "#B9AE9D", // body text
          dim: "#988C7B", // captions
        },
        sui: "#4DA2FF",

        // Landing surfaces + labels (a warm black
        // canvas, tiles lifted a few steps above it, labels stepping down
        // in contrast rather than hue). Gold stays the single accent.
        night: {
          DEFAULT: "#0F0C09", // canvas
          tile: "#1A1612", // bento tiles, sheets
          raised: "#241F19", // controls on a tile, hover fills
          line: "#373027", // hairlines on tiles
        },
        mist: {
          DEFAULT: "#F8F1E4", // primary labels, headlines
          2: "#B9AE9D", // secondary copy (8:1 on black)
          3: "#988C7B", // captions, fine print (5.8:1 on black)
          4: "#7D7262", // large decorative text only (4.1:1)
        },
      },
    },
  },
  plugins: [],
} satisfies Config;

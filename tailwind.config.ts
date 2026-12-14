import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#EDF0F3", card: "#FFFFFF", ink: "#14202B", muted: "#5B6B7A",
        line: "#D5DBE1", beet: "#B3204D", mustard: "#D9A21F", fir: "#2F6F62",
      },
    },
  },
  plugins: [],
};
export default config;

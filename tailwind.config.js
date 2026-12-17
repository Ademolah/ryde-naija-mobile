/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        obsidian: {
          DEFAULT: "#0B0F19",
          muted: "#1E293B",
          soft: "#334155",
        },
        emerald: {
          brand: "#059669",
          dark: "#047857",
          light: "#ECFDF5",
        },
        surface: {
          DEFAULT: "#FFFFFF",
          subtle: "#F8FAFC",
          border: "#E2E8F0",
        },
        slate: {
          secondary: "#64748B",
        },
      },
      fontFamily: {
        sans: ["PlusJakartaSans_400Regular", "System"],
        medium: ["PlusJakartaSans_500Medium", "System"],
        semibold: ["PlusJakartaSans_600SemiBold", "System"],
        bold: ["PlusJakartaSans_700Bold", "System"],
      },
    },
  },
  plugins: [],
};
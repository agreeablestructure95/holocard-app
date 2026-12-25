import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "io.github.agreeablestructure95.holocard",
  appName: "HoloCard",
  webDir: "dist",
  plugins: { SystemBars: { style: "DARK" } }, // light icons on the dark leather
  android: { backgroundColor: "#181616" },
};
export default config;

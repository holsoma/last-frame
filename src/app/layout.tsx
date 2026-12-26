import type { Metadata } from "next";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource/bebas-neue/latin-400.css";
import "./globals.css";
import profile from "../../data/profile.json";

export const metadata: Metadata = {
  title: profile.site + " | " + profile.name + "’s watch journal",
  description: "Track anime and Western series, revisit completed seasons and find a synopsis of your last episode."
};
export default function Layout({ children }: {children:React.ReactNode}){
  return <html lang="en-GB"><body>{children}</body></html>;
}

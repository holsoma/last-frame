import type { Metadata } from "next";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource/bebas-neue/latin-400.css";
import "./globals.css";
import profile from "../../data/profile.json";

export const metadata: Metadata = {
  title: profile.site + " | " + profile.name + "’s anime and movies",
  description: "A personal film and anime journal. Revisit completed stories and catch up to the exact episode you watched."
};
export default function Layout({ children }: {children:React.ReactNode}){
  return <html lang="en-GB"><body>{children}</body></html>;
}

import type { Metadata } from "next";
import Script from "next/script";
import "../globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { I18nProvider } from "@/components/I18n";
import { PROVIDER_NAMES } from "@/lib/providers";
import { dirOf, pageUrl, savedLangScript } from "@/lib/i18n";
import { getClientMessages, getLang, getT } from "@/lib/i18n/server";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://ashbyhq-scraper.vercel.app";
const providerList = PROVIDER_NAMES.join(", ");

// Also the root layout of every other language: app/[lang]/layout.tsx.
export async function generateMetadata(): Promise<Metadata> {
  const [lang, t] = [await getLang(), await getT()];
  const title = t("Ashby Jobs — Browse Ashby, Greenhouse, Lever & More Job Listings");
  return {
  metadataBase: new URL(siteUrl),
  verification: {
    google: "P2_1zWxkE0R-QmgUGw4dGpmHqVlIO0X-SaoFDdH-ciM",
  },
  // AdSense site-ownership tag.
  other: { "google-adsense-account": "ca-pub-8450633668347138" },
  title: {
    default: title,
    template: "%s | Ashby Jobs",
  },
  description: t("Browse and track job listings from top tech startups across {providers} — all in one place. Find remote engineering, product, and design roles from companies like OpenAI, Figma, Anthropic, Linear, Cursor, and more. Updated daily.", { providers: providerList }),
  authors: [{ name: "Ashby Jobs" }],
  creator: "Ashby Jobs",
  // Static files in public/, not generated routes: the CDN serves them without asking the server.
  icons: { icon: "/icon.png", apple: "/apple-icon.png" },
  openGraph: {
    type: "website",
    locale: lang === "en" ? "en_US" : lang,
    siteName: "Ashby Jobs",
    title,
    description: t("Browse job listings from top tech startups across {providers}. Find remote engineering, product, and design roles. Updated daily.", { providers: providerList }),
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Ashby Jobs — every tech job from Ashby, Greenhouse, Lever & more in one search" }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description: t("Browse job listings from top tech startups across {providers}. Find remote engineering, product, and design roles. Updated daily.", { providers: providerList }),
    images: ["/og.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  alternates: {
    canonical: pageUrl(siteUrl, lang, "/"),
  },
  };
}

const themeScript = `
(function() {
  try {
    var t = localStorage.getItem('theme');
    var dark = t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.add(dark ? 'dark' : 'light');
  } catch (e) {}
})();
`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={dirOf(lang)} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: lang === "en" ? savedLangScript + themeScript : themeScript }} />
        <I18nProvider lang={lang} messages={await getClientMessages()}>
          <ThemeProvider>
            {children}
          </ThemeProvider>
        </I18nProvider>
        <Script
          src="https://stats.whatrunsindia.com/script.js"
          data-website-id="56758f43-f995-44cd-a81d-1b0d49a93b5c"
          data-domains="jobs.whatrunsindia.com"
        />
      </body>
    </html>
  );
}

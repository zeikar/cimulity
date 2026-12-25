import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL = "https://zeikar.dev/cimulity/";
const DESCRIPTION =
  "A SimCity-style city builder that runs in your browser. Free, open source, nothing to install.";
const OG_IMAGE = `${SITE_URL}share.jpg`;
const OG_ALT = "An isometric city in Cimulity with skyscrapers, homes, factories and a train";

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "VideoGame",
  name: "Cimulity",
  url: SITE_URL,
  description: DESCRIPTION,
  applicationCategory: "GameApplication",
  operatingSystem: "Web browser",
  gamePlatform: "Web browser",
  genre: "City-building simulation",
  inLanguage: "en",
  author: { "@type": "Person", name: "zeikar", url: "https://zeikar.dev" },
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  sameAs: ["https://github.com/zeikar/cimulity"],
};

// Page views on the published site only, in zeikar.dev's own GA4 property. A browser that once opened zeikar.dev/?internal is tagged so the property's internal-traffic filter drops it.
const GA_SNIPPET = `
  if (location.hostname === "zeikar.dev") {
    var gaScript = document.createElement("script");
    gaScript.async = true;
    gaScript.src = "https://www.googletagmanager.com/gtag/js?id=G-TL9N5ZKRN2";
    document.head.appendChild(gaScript);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag("js", new Date());
    var gaInternal = false;
    try { gaInternal = localStorage.getItem("ga_internal") === "1"; } catch (e) {}
    gtag("config", "G-TL9N5ZKRN2", gaInternal ? { traffic_type: "internal" } : {});
  }
`;

export const metadata: Metadata = {
  metadataBase: new URL("https://zeikar.dev"),
  title: "Cimulity",
  description: DESCRIPTION,
  alternates: { canonical: SITE_URL },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "Cimulity",
    title: "Cimulity",
    description: DESCRIPTION,
    images: [
      { url: OG_IMAGE, width: 1200, height: 630, alt: OG_ALT },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Cimulity",
    description: DESCRIPTION,
    images: [{ url: OG_IMAGE, alt: OG_ALT }],
  },
};

export const viewport: Viewport = {
  themeColor: "#1b2027",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: GA_SNIPPET }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import { Noto_Sans_Devanagari } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { getServerSession } from "next-auth";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

import { websiteLink } from "../utils/main.util";
import {
  PWA_APPLE_ICON_PATH,
  PWA_MANIFEST_PATH,
  PWA_THEME_COLOR,
} from "../utils/pwa.util";

import HomePageHeartbeat from "../hooks/Heartbeat.hook";
import CustomLoader from "./(components)/CustomLoader";
import GoogleOneTap from "./(components)/Auth/GoogleOneTap";
import Navbar from "./(components)/Navbar/Navbar";
import { authOptions } from "./api/auth/[...nextauth]/route";
import PromoAnnouncementBar from "./(components)/utils/PromoAnnouncementBar";
import IKProvider from "./(components)/Providers/Imagekit.Provider";
import Footer from "./(components)/Footer";
import ScrollToTop from "./(components)/utils/ScrollToTop";
import WhatsAppFloat from "./(components)/utils/WhatsappFloating";
import InstallBanner from "./(components)/InstallBanner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/* Hindi (and any future Indic locale) renders through this fallback; Geist
   has no Devanagari glyphs, so the stack must carry them. */
const notoDevanagari = Noto_Sans_Devanagari({
  variable: "--font-noto-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/**
 * The document language follows the request's locale (path segment or
 * `NEXT_LOCALE` cookie). Falls back to English when there is no request
 * context at all — prerendered error pages, for example.
 */
async function documentLanguage(): Promise<string> {
  try {
    return await getLocale();
  } catch {
    return "en";
  }
}

async function requestMessages(): Promise<Record<string, string>> {
  try {
    return (await getMessages()) as unknown as Record<string, string>;
  } catch {
    return {};
  }
}

const siteDescription =
  "Shop handmade crochet gifts, embroidery hoops, and custom decor. Made with love by Crafti Nagma";

/*
 * Document-level defaults. The canonical URL and its hreflang twins are absent
 * on purpose: a layout cannot see the pathname, so a blanket `canonical: "/"`
 * here would make every page that does not override it claim to be the
 * homepage — which is exactly how the Hindi storefront ended up declaring
 * itself a duplicate of the English one. Each page builds its own canonical,
 * hreflang pair and Open Graph locale with `buildPageMetadata()`.
 *
 * `websiteLink` is the literal production domain, so `metadataBase` is the
 * same in preview and production channels. A canonical has to point at the
 * domain that serves the indexed copy, never at a `*.vercel.app` preview host.
 */
const baseMetadata: Metadata = {
  metadataBase: new URL(websiteLink),
  title: {
    default: "Crafti Nagma — Handmade Crochet & Embroidery",
    template: "%s | Crafti Nagma",
  },
  description: siteDescription,
  keywords: [
    "handmade crochet",
    "embroidery hoops",
    "custom decor",
    "crochet gifts",
    "handmade gifts",
    "Crafti Nagma",
    "crochet India",
    "embroidery art",
    "crochet plushies",
    "amigurumi",
    "crochet keychains",
    "crochet bag charms",
    "crochet flowers",
    "crochet bouquet",
    "embroidered hoop art",
    "hand embroidered wall art",
    "handmade home decor",
    "handmade nursery decor",
    "personalised gifts",
    "custom name gifts",
    "baby shower gifts",
    "handmade wedding gifts",
    "gift hampers",
    "crochet accessories",
    "small batch handmade",
    "handmade gifts online India",
    "made to order gifts",
  ],
  authors: [{ name: "Crafti Nagma", url: websiteLink }],
  creator: "Crafti Nagma",
  publisher: "Crafti Nagma",
  applicationName: "Crafti Nagma",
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
  openGraph: {
    type: "website",
    url: websiteLink,
    siteName: "Crafti Nagma",
    title: "Crafti Nagma — Handmade Crochet & Embroidery",
    description: siteDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: "Crafti Nagma — Handmade Crochet & Embroidery",
    description: siteDescription,
  },
  /* The tab icon is the transparent black brand mark (derived from
     `public/assets/logo_v1.png`), so every public page — English and Hindi —
     shows the same logo. `src/app/favicon.ico` holds the same artwork for
     browsers that ask for it directly. */
  icons: {
    icon: [
      {
        url: "/assets/logo_v1-icon-32.png",
        type: "image/png",
        sizes: "32x32",
      },
      {
        url: "/assets/logo_v1-icon-192.png",
        type: "image/png",
        sizes: "192x192",
      },
      {
        url: "/assets/logo_v1-icon-512.png",
        type: "image/png",
        sizes: "512x512",
      },
    ],
    shortcut: "/assets/logo_v1-icon-32.png",
    apple: PWA_APPLE_ICON_PATH,
  },
  manifest: PWA_MANIFEST_PATH,
  appleWebApp: {
    capable: true,
    title: "Crafti Nagma",
    statusBarStyle: "default",
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

/**
 * Resolves the document defaults against the active locale, so the Open Graph
 * language pair matches the page instead of a hard-coded `en_US`. Pages that
 * build their own metadata (`buildPageMetadata`) still win over this object.
 */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await documentLanguage();
  const isHi = locale === "hi";

  return {
    ...baseMetadata,
    openGraph: {
      ...baseMetadata.openGraph,
      locale: isHi ? "hi_IN" : "en_US",
      alternateLocale: isHi ? "en_US" : "hi_IN",
    },
  };
}

export const viewport: Viewport = {
  themeColor: PWA_THEME_COLOR,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await documentLanguage();
  const messages = await requestMessages();
  const session = await getServerSession(authOptions);
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";

  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} ${notoDevanagari.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        {googleClientId && (
          <Script
            id="google-one-tap-script"
            src="https://accounts.google.com/gsi/client"
            strategy="afterInteractive"
          />
        )}

        <NextIntlClientProvider messages={messages} locale={locale}>
          <Suspense fallback={<CustomLoader label="Loading ..." />}>
            <IKProvider>
              <PromoAnnouncementBar />
              <Navbar />
              {!session?.user && googleClientId && (
                <GoogleOneTap clientId={googleClientId} />
              )}
              <HomePageHeartbeat />
              {children}
              <ScrollToTop />

              <WhatsAppFloat />
              <InstallBanner />
              <Footer />
            </IKProvider>
          </Suspense>
        </NextIntlClientProvider>

          <Analytics />
          <SpeedInsights />

          <Toaster
          position="bottom-right"
          gutter={8}
          containerStyle={{ margin: "16px" }}
          toastOptions={{
            duration: 3000,
            style: {
              /* Matches the studio's white cards, stone borders and rose accent. */
              background: "#ffffff",
              color: "#1c1917",
              border: "1px solid #e7e5e4",
              fontSize: "13px",
              fontWeight: 500,
              lineHeight: 1.45,
              borderRadius: "14px",
              boxShadow:
                "0 10px 30px -12px rgba(244, 63, 94, 0.18), 0 8px 20px -10px rgba(28, 25, 23, 0.16)",
              padding: "11px 15px",
              maxWidth: "380px",
            },
            success: {
              iconTheme: { primary: "#10b981", secondary: "#ffffff" },
            },
            error: {
              iconTheme: { primary: "#f43f5e", secondary: "#ffffff" },
            },
            loading: {
              iconTheme: { primary: "#fb7185", secondary: "#ffffff" },
            },
            blank: {
              iconTheme: { primary: "#fb7185", secondary: "#ffffff" },
            },
          }}
          />
        </body>
      </html>
    );
}

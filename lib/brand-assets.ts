// These paths are deliberately distinct from the older face-only mark so an
// installed app/browser can fetch the updated artwork without stale icon caches.
export const brandAssets = {
  browser: {
    ico: "/favicon/full-logo.ico",
    png16: "/favicon/full-logo-16.png",
    png32: "/favicon/full-logo-32.png",
    png48: "/favicon/full-logo-48.png",
    png192: "/favicon/full-logo-192.png",
    png512: "/favicon/full-logo-512.png",
  },
  app: {
    appleTouch: "/favicon/app-icon-180.png",
    icon192: "/favicon/app-icon-192.png",
    icon512: "/favicon/app-icon-512.png",
    maskable192: "/favicon/app-icon-maskable-192.png",
    maskable512: "/favicon/app-icon-maskable-512.png",
  },
} as const;

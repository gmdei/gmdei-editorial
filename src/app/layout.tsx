import type { Metadata, Viewport } from "next";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#07517A",
};

export const metadata: Metadata = {
  title: "gmDEI Editorial · Diagramación Profesional de Libros",
  description:
    "Del manuscrito al libro listo para imprimir. Viaje editorial en 11 etapas, cotizador multimoneda, validación bancaria 50 % y app administrativa PWA.",
  manifest: `${basePath}/manifest.json`,
  appleWebApp: {
    capable: true,
    title: "gmDEI Admin",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: `${basePath}/assets/app-icon-192.png`,
    apple: `${basePath}/assets/app-icon-180.png`,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#F7F4EE] text-[#193847]">
        {children}
      </body>
    </html>
  );
}

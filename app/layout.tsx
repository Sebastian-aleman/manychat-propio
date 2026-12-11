export const metadata = {
  title: "ManyChat propio",
  description: "Auto-DM por palabra clave en comentarios de reels de Instagram",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}

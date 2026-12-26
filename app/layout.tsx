import "leaflet/dist/leaflet.css";
import "./style.css";
export const metadata = {
  title: "Twiggy Genie • Food delivery",
  description: "Find dinner, build your cart and track your order.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

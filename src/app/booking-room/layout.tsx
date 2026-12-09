import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Booking Induction Room - PT. Frisian Flag Indonesia",
  description: "Cek jam yang masih kosong dan booking Induction Room — tanpa login.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#34499c" };

export default function BookingRoomLayout({ children }: { children: React.ReactNode }) {
  return children;
}

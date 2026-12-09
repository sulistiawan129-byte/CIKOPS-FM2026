"use client";
import { L } from "@/lib/i18n";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Icon from "@/components/Icon";

/**
 * Tombol "Kembali" + "Home" melayang di pojok kiri-bawah untuk semua halaman
 * mandiri (gate, request, canteen, locker, dst).
 * Tidak tampil di halaman yang sudah punya navigasi sendiri:
 * dashboard (back bar per modul), dashboard-viewonly (header), driver & root,
 * dan /bukti (bukti permintaan yang dibuka requestor dari tautan).
 */
const HIDDEN_ON = ["/menu-tv", "/dashboard", "/dashboard-viewonly", "/tv-display", "/driver", "/bukti", "/tga", "/tugas-tga", "/logbook", "/booking-room"];

export default function GlobalBack() {
  const pathname = usePathname();
  const router = useRouter();
  const [canGoBack, setCanGoBack] = useState(false);

  useEffect(() => {
    setCanGoBack(typeof window !== "undefined" && window.history.length > 1);
  }, [pathname]);

  if (!pathname || pathname === "/" || HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return null;
  }

  // Halaman internal (petugas) kembali ke dashboard; halaman publik ke beranda.
  const homeHref = pathname.startsWith("/gate") ? "/dashboard" : "/";

  return (
    <div className="globalBack" role="navigation" aria-label={L("Navigasi kembali", "Back navigation")}>
      {canGoBack && (
        <button type="button" onClick={() => router.back()} className="gbBtn" title={L("Kembali ke halaman sebelumnya", "Back to the previous page")}>
          <Icon name="back" size={15} strokeWidth={2.3} />
          {L("Kembali", "Back")}
        </button>
      )}
      <Link href={homeHref} className="gbBtn gbHome" title={L("Kembali ke Home", "Back to Home")}>
        <Icon name="home" size={15} strokeWidth={2.3} />
        Home
      </Link>
    </div>
  );
}

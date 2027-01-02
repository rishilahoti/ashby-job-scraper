import "./fonts.css";
import Link from "@/components/LocalLink";
import Header from "@/components/Header";
import StatusProvider from "@/components/StatusProvider";
import NotificationStack from "@/components/NotificationStack";
import { SessionProvider } from "next-auth/react";
import { getT } from "@/lib/i18n/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  return (
    <div className="bg-paper text-ink min-h-dvh">
      {/* Focus refetch = a server call (+ DB read in the jwt callback) every
          time someone returns from an Apply tab. Sign-in/out still update it. */}
      <SessionProvider refetchOnWindowFocus={false}>
        <StatusProvider>
          <Header />
          <main className="container-main py-6">{children}</main>
          <footer className="container-main flex flex-wrap gap-4 pb-8 text-xs text-ink-secondary">
            <Link href="/insights" className="hover:text-ink transition-colors">{t("Hiring insights")}</Link>
            <Link href="/contact" className="hover:text-ink transition-colors">{t("Contact")}</Link>
            <Link href="/contact#sponsor" className="hover:text-ink transition-colors">{t("Advertise")}</Link>
            <Link href="/privacy" className="hover:text-ink transition-colors">{t("Privacy policy")}</Link>
          </footer>
          <NotificationStack />
        </StatusProvider>
      </SessionProvider>
    </div>
  );
}

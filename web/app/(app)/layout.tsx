import "./fonts.css";
import Link from "next/link";
import Header from "@/components/Header";
import StatusProvider from "@/components/StatusProvider";
import NotificationStack from "@/components/NotificationStack";
import { SessionProvider } from "next-auth/react";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-paper text-ink min-h-dvh">
      {/* Focus refetch = a server call (+ DB read in the jwt callback) every
          time someone returns from an Apply tab. Sign-in/out still update it. */}
      <SessionProvider refetchOnWindowFocus={false}>
        <StatusProvider>
          <Header />
          <main className="container-main py-6">{children}</main>
          <footer className="container-main flex flex-wrap gap-4 pb-8 text-xs text-ink-secondary">
            <Link href="/insights" className="hover:text-ink transition-colors">Hiring insights</Link>
            <Link href="/contact" className="hover:text-ink transition-colors">Contact</Link>
            <Link href="/contact#sponsor" className="hover:text-ink transition-colors">Advertise</Link>
            <Link href="/privacy" className="hover:text-ink transition-colors">Privacy policy</Link>
          </footer>
          <NotificationStack />
        </StatusProvider>
      </SessionProvider>
    </div>
  );
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Note } from "../lib/api";
import { AuthProvider, useAuth, VoteIntent } from "../lib/auth";

function Header() {
  const { user, ready } = useAuth();
  const path = usePathname();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!user) return setUnread(0);
    api<{ unread: number; items: Note[] }>("/me/inbox")
      .then((inbox) => setUnread(inbox.unread))
      .catch(() => setUnread(0));
  }, [user, path]);
  const link = (href: string, label: string) => (
    <Link href={href} aria-current={path === href ? "page" : undefined}>
      {label}
    </Link>
  );
  return (
    <header className="top">
      <Link href="/" className="logo">
        <i />
        Last Drop Lab
      </Link>
      <nav aria-label="Main">
        {link("/#board", "Challenges")}
        {link("/makers", "Makers")}
        {link("/how", "How it works")}
        {user && user.role !== "member" && link("/review", "Review")}
      </nav>
      <div className="row">
        {ready && user && (
          <Link href="/me" className="btn badge" aria-label={`My lab, ${unread} unread`}>
            My lab{unread > 0 && <b>{unread}</b>}
          </Link>
        )}
        {ready && !user && (
          <Link href="/login" className="btn">
            Sign in
          </Link>
        )}
        <Link href="/submit" className="btn dark" aria-label="Submit a problem">
          ＋ Submit<span className="wide-only"> a problem</span>
        </Link>
      </div>
    </header>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <Header />
      <VoteIntent />
      <main>{children}</main>
      <footer>
        <span>Small problems. Big experiments.</span>
        <div className="row">
          <Link href="/how">How it works</Link>
          <Link href="/makers">Makers</Link>
        </div>
      </footer>
    </AuthProvider>
  );
}

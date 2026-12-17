import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  ChevronDown,
  Heart,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  PanelsTopLeft,
  Handshake,
  CreditCard,
  UserRound,
  Settings2,
  Inbox,
  HelpCircle,
  Mail,
  Plus,
  Search,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { authService, preferencesService, store, useMarketplace } from "@/services/store";
import { units } from "@/services/rules";
import { commissionCheckoutPaused, isDemoMode, isHostedGoogleLogin } from "@/services/mode";
import { indiaLocations } from "@/data/india-locations";
import { toast, Toaster } from "sonner";
import { signOutAccount, useAccount, usePhoneUser } from "@/services/accounts";
import { useChatUnread } from "@/services/chat";
import { useUnreadInterest } from "@/services/interest";
import { supportEmail, supportEmailHref } from "@/lib/support";
const accountStart = isDemoMode && !isHostedGoogleLogin ? "/dashboard" : "/my-listings";

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Propown home">
      Propown
    </Link>
  );
}
const accountLinks = [
  { to: "/dashboard", title: "My Dashboard", icon: LayoutDashboard },
  { to: "/my-listings", title: "My Listings", icon: PanelsTopLeft },
  { to: "/saved", title: "Saved Properties", icon: Heart },
  { to: "/recently-viewed", title: "Recently Viewed", icon: History },
  { to: "/requests", title: "Interest Requests", icon: Inbox },
  { to: "/messages", title: "Messages", icon: MessageSquare },
  { to: "/deals", title: "My Deals", icon: Handshake },
  { to: "/payments", title: "Payments & Refunds", icon: CreditCard },
  { to: "/notifications", title: "Notifications", icon: Bell },
  { to: "/profile", title: "My Profile", icon: UserRound },
  { to: "/settings", title: "Settings", icon: Settings2 },
] as const;
const liveAccountLinks = accountLinks.filter(
  ({ to }) =>
    to === "/my-listings" ||
    to === "/saved" ||
    to === "/recently-viewed" ||
    to === "/profile" ||
    to === "/requests" ||
    to === "/notifications" ||
    to === "/messages" ||
    to === "/deals" ||
    to === "/payments",
);
export function AccountLayout({ children }: { children: ReactNode }) {
  const account = useAccount();
  return (
    <div className="account-layout">
      <aside className="account-sidebar">
        {(isDemoMode
          ? [
              { title: "Overview", links: accountLinks.slice(0, 1) },
              { title: "Your marketplace", links: accountLinks.slice(1, 8) },
              { title: "Account", links: accountLinks.slice(8) },
            ]
          : [{ title: "Account", links: liveAccountLinks }]
        ).map((group) => (
          <div className="sidebar-group" key={group.title}>
            <p className="sidebar-heading">{group.title}</p>
            {group.links.map((l) => (
              <Link key={l.to} to={l.to} activeOptions={{ exact: l.to === "/dashboard" }}>
                <l.icon />
                {l.title}
              </Link>
            ))}
          </div>
        ))}
        {!isDemoMode && account.data?.is_admin && (
          <div className="sidebar-group">
            <Link to="/admin">Administration</Link>
          </div>
        )}
        <Link className="sidebar-help" to="/help">
          <HelpCircle />
          Help & Support
        </Link>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const s = useMarketplace();
  const user = usePhoneUser();
  const account = useAccount();
  const liveUnread = useUnreadInterest(account.data?.complete ? user : null);
  const unreadMessages = useChatUnread(account.data?.complete ? user : null);
  const queryClient = useQueryClient();
  const unread = s.notices.filter((n) => n.recipient === s.session?.id && !n.read).length;
  const [menu, setMenu] = useState(false);
  const navigate = useNavigate();
  const router = useRouter();
  const menuRef = useRef<HTMLDivElement>(null);
  const menuToggleRef = useRef<HTMLDivElement>(null);
  useEffect(() => router.subscribe("onResolved", () => setMenu(false)), [router]);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !menuRef.current?.contains(event.target) &&
        !menuToggleRef.current?.contains(event.target)
      )
        setMenu(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  useEffect(() => {
    store.hydrate();
  }, []);
  async function logout() {
    if (isDemoMode && !isHostedGoogleLogin) {
      authService.logout();
    } else {
      try {
        await signOutAccount();
        if (isHostedGoogleLogin) {
          authService.syncHostedUser(null);
        } else {
          queryClient.removeQueries({ queryKey: ["account"] });
          queryClient.removeQueries({ queryKey: ["seller"] });
          queryClient.removeQueries({ queryKey: ["interest"] });
          queryClient.removeQueries({ queryKey: ["chat"] });
        }
      } catch {
        toast.error("Sign-out failed. Try again.");
        return;
      }
    }
    setMenu(false);
    void navigate({
      to: "/login",
      search: { redirect: accountStart },
      replace: true,
    });
  }
  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <Brand />
          <nav className="top-nav" aria-label="Main navigation">
            <Link to="/buy">Buy Land</Link>
            <Link to="/sell">Sell Land</Link>
            <Link to="/how-it-works">How It Works</Link>
            {!commissionCheckoutPaused && <Link to="/commission">Fair Commission</Link>}
          </nav>
          <div className="header-actions" ref={menuToggleRef}>
            {s.session ? (
              <>
                <Button variant="ghost" size="icon" asChild title="Saved properties">
                  <Link to="/saved" aria-label="Saved properties">
                    <Heart />
                  </Link>
                </Button>
                <Button variant="ghost" size="icon" asChild title="Messages">
                  <Link to="/messages" aria-label="Messages">
                    <MessageSquare />
                  </Link>
                </Button>
                <Button variant="ghost" size="icon" asChild title="Notifications">
                  <Link to="/notifications" aria-label="Notifications">
                    <span className="relative">
                      <Bell />
                      {(s.notificationPreferences?.[s.session.id] ?? true) && unread > 0 && (
                        <span className="unread-count">{unread}</span>
                      )}
                    </span>
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="account-trigger"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                >
                  {isHostedGoogleLogin
                    ? "Account"
                    : s.session.perspective === "buyer"
                      ? "Buyer"
                      : "Seller"}
                  <ChevronDown />
                </Button>
              </>
            ) : user ? (
              <>
                {account.data?.complete && (
                  <Button variant="ghost" size="icon" asChild title="Saved properties">
                    <Link to="/saved" aria-label="Saved properties">
                      <Heart />
                    </Link>
                  </Button>
                )}
                {account.data?.complete && (
                  <Button variant="ghost" size="icon" asChild title="Messages">
                    <Link to="/messages" aria-label="Messages">
                      <span className="relative">
                        <MessageSquare />
                        {Boolean(unreadMessages.data) && (
                          <span className="unread-count">{unreadMessages.data}</span>
                        )}
                      </span>
                    </Link>
                  </Button>
                )}
                {account.data?.complete && (
                  <Button variant="ghost" size="icon" asChild title="Notifications">
                    <Link to="/notifications" aria-label="Notifications">
                      <span className="relative">
                        <Bell />
                        {Boolean(liveUnread.data) && (
                          <span className="unread-count">{liveUnread.data}</span>
                        )}
                      </span>
                    </Link>
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="account-trigger"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                >
                  Account <ChevronDown />
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/login" search={{ redirect: accountStart }}>
                    Login
                  </Link>
                </Button>
                <Button className="explore-cta" asChild>
                  <Link to="/buy">
                    Explore Land <Search />
                  </Link>
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="icon"
              className={`mobile-menu-button ${s.session || user ? "account-menu-duplicate" : ""}`}
              aria-label="Open navigation"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Menu />
            </Button>
          </div>
          {menu && (
            <div className="profile-menu" ref={menuRef}>
              {s.session && (
                <div className="menu-identity">
                  <span className="account-monogram">{s.session.profile.name.slice(0, 1)}</span>
                  <div>
                    <strong>{s.session.profile.name}</strong>
                    {!isHostedGoogleLogin && <small>Demonstration account</small>}
                  </div>
                </div>
              )}
              {s.session ? (
                accountLinks.map((l) => (
                  <Link key={l.to} to={l.to} onClick={() => setMenu(false)}>
                    {l.title}
                  </Link>
                ))
              ) : user ? (
                <>
                  {liveAccountLinks.map((l) => (
                    <Link key={l.to} to={l.to}>
                      {l.title}
                    </Link>
                  ))}
                  <Button variant="ghost" className="mt-3 w-full" onClick={() => void logout()}>
                    <LogOut /> Logout
                  </Button>
                </>
              ) : (
                <>
                  <Link to="/buy" onClick={() => setMenu(false)}>
                    Buy Land
                  </Link>
                  <Link to="/sell" onClick={() => setMenu(false)}>
                    Sell Land
                  </Link>
                  {(isHostedGoogleLogin || !isDemoMode) && (
                    <Link
                      to="/login"
                      search={{ redirect: accountStart }}
                      onClick={() => setMenu(false)}
                    >
                      Login
                    </Link>
                  )}
                  <Link to="/how-it-works" onClick={() => setMenu(false)}>
                    How It Works
                  </Link>
                  {!commissionCheckoutPaused && (
                    <Link to="/commission" onClick={() => setMenu(false)}>
                      Fair Commission
                    </Link>
                  )}
                </>
              )}
              {s.session && !isHostedGoogleLogin && (
                <>
                  <div className="divider-label">Development account switch</div>
                  <div className="actions mt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        authService.switch("buyer");
                        setMenu(false);
                      }}
                    >
                      Demo Buyer
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        authService.switch("seller");
                        setMenu(false);
                      }}
                    >
                      Demo Seller
                    </Button>
                  </div>
                </>
              )}
              {s.session && (
                <Button variant="ghost" className="mt-3 w-full" onClick={logout}>
                  <LogOut />
                  Logout
                </Button>
              )}
            </div>
          )}
        </div>
      </header>
      <div className="location-strip">
        <div className="container strip-inner">
          <div className="strip-location">
            <MapPin size={13} />
            <span>Exploring</span>
            <select
              aria-label="Selected location"
              value={s.location}
              onChange={(e) => preferencesService.setLocation(e.target.value)}
            >
              <option value="">All India</option>
              {s.location && <option value={s.location}>{s.location}</option>}
              {indiaLocations.map(({ state, districts }) => (
                <optgroup key={state} label={state}>
                  <option value={state}>All {state}</option>
                  {districts.map((district) => (
                    <option key={district} value={`${district}, ${state}`}>
                      {district}, {state}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-5">
            <span className="strip-location strip-units">
              Land unit
              <select
                aria-label="Preferred land measurement unit"
                value={s.unit}
                onChange={(e) => {
                  const u = units.find((u) => u === e.target.value);
                  if (u) preferencesService.setUnit(u);
                }}
              >
                {units.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </span>
            {isDemoMode && <span className="demo-chip">Demo mode · no real payments</span>}
          </div>
        </div>
      </div>
      <div className="page-content">{children}</div>
      <footer className="site-footer">
        <div className="container">
          <div className="footer-top">
            <div className="footer-brand">
              <Brand />
              <p>
                A marketplace for finding land and connecting directly with buyers and sellers in
                India.
              </p>
            </div>
            <nav className="footer-links" aria-label="Marketplace">
              <h2>Marketplace</h2>
              <Link to="/buy">Browse land</Link>
              <Link to="/sell">List your land</Link>
              <Link to="/how-it-works">How it works</Link>
            </nav>
            <nav className="footer-links" aria-label="Resources">
              <h2>Resources</h2>
              {!commissionCheckoutPaused && <Link to="/commission">Commission and refunds</Link>}
              <Link to="/safety">Safety guidelines</Link>
              <Link to="/help">Help &amp; Support</Link>
            </nav>
            <div className="footer-contact">
              <h2>Contact</h2>
              <a className="footer-email" href={supportEmailHref}>
                <Mail size={16} aria-hidden="true" />
                <span>{supportEmail}</span>
              </a>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 Propown. All rights reserved.</span>
            <span>Property ownership is self-declared. Always verify independently.</span>
            <nav className="footer-legal" aria-label="Legal">
              <Link to="/privacy">Privacy</Link>
              <Link to="/terms">Terms</Link>
            </nav>
          </div>
        </div>
      </footer>
      {isDemoMode && (
        <nav className="mobile-nav" aria-label="Mobile navigation">
          <Link to="/buy">
            <Search />
            Buy Land
          </Link>
          <Link to="/sell">
            <Plus />
            Sell Land
          </Link>
          <Link to="/saved">
            <Heart />
            Saved
          </Link>
          <Link to="/messages">
            <MessageSquare />
            Messages
          </Link>
          <Link to="/dashboard">
            <LayoutDashboard />
            Account
          </Link>
        </nav>
      )}
      <Toaster position="bottom-right" richColors />
    </>
  );
}

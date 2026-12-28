import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Home,
  Users,
  Box,
  ShoppingCart,
  Settings,
  LogOut,
  Tags,
  FolderTree,
  Bike,
  Truck,
  Database,
  LayoutTemplate,
  Globe,
  Layers,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Instagram,
  ShieldCheck,
  UserCheck,
  AlertTriangle,
  RefreshCw,
  MessageSquare,
  Search,
  Plus,
  BookOpen,
  FileText,
  CreditCard,
  Receipt,
  Star,
  Ticket,
  Info,
  Phone,
  Activity,
  CornerUpRight,
  Mail,
  Compass,
  XCircle,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useLogout } from "@/core/hooks/useAuth";
import { useRouter, usePathname, useSearchParams } from "next/navigation";

interface SubItem {
  name: string;
  href: string;
  icon: any;
}

interface NavItem {
  name: string;
  href?: string;
  icon: any;
  subItems?: SubItem[];
  allowedRoles?: string[];
}

const navItems: NavItem[] = [
  // 1. Dashboard (Top-level overview)
  { 
    name: "Dashboard", 
    href: "/admin", 
    icon: Home, 
    allowedRoles: ["super_admin", "admin"] 
  },
  // 2. Orders & Fulfillment
  { 
    name: "Orders", 
    icon: ShoppingCart, 
    allowedRoles: ["super_admin", "admin", "logistic", "order_manager"],
    subItems: [
      { name: "All Placed Orders", href: "/admin/orders", icon: ShoppingCart },
      { name: "Cancel Requests", href: "/admin/orders?status=cancel_requested", icon: XCircle },
      { name: "Cancelled Orders", href: "/admin/orders?status=cancelled", icon: XCircle },
      { name: "Failed Transactions", href: "/admin/orders/failed", icon: AlertTriangle },
      { name: "Exchange Requests", href: "/admin/orders/exchanges", icon: RefreshCw },
    ],
  },
  // 3. Shipping & Logistics
  { 
    name: "Logistics", 
    href: "/admin/shipping", 
    icon: Truck, 
    allowedRoles: ["super_admin", "admin", "logistic"] 
  },
  // 4. Products & Catalog
  { 
    name: "Products", 
    href: "/admin/products", 
    icon: Box, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Categories", 
    href: "/admin/categories", 
    icon: FolderTree, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Brands", 
    href: "/admin/brands", 
    icon: Tags, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Motorcycle Models", 
    href: "/admin/motorcycle-models", 
    icon: Bike, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Search Redirects", 
    href: "/admin/search-terms", 
    icon: Search, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Page Redirects", 
    href: "/admin/redirects", 
    icon: CornerUpRight, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Bulk Upload", 
    href: "/admin/products/migration", 
    icon: Database, 
    allowedRoles: ["super_admin", "admin"] 
  },
  // 5. Marketing & Promotions
  { 
    name: "Promo Coupons", 
    href: "/admin/coupons", 
    icon: Ticket, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "Newsletter", 
    href: "/admin/newsletter", 
    icon: Mail, 
    allowedRoles: ["super_admin", "admin"] 
  },
  // 6. Homepage Experience
  {
    name: "Homepage",
    icon: LayoutTemplate,
    allowedRoles: ["super_admin", "admin"],
    subItems: [
      { name: "Hero & SEO", href: "/admin/homepage/hero-seo", icon: Globe },
      { name: "Section Edit", href: "/admin/homepage/sections", icon: Layers },
      { name: "Store4Riders on Insta", href: "/admin/homepage/reels", icon: Instagram },
    ],
  },
  // 7. Blog & Editorial
  { 
    name: "Blog", 
    icon: BookOpen, 
    allowedRoles: ["super_admin", "admin"],
    subItems: [
      { name: "All Articles", href: "/admin/blog", icon: FileText },
      { name: "New Article", href: "/admin/blog/new", icon: Plus },
      { name: "Authors", href: "/admin/blog/authors", icon: UserCheck },
      { name: "Categories", href: "/admin/blog/categories", icon: FolderTree },
      { name: "Comments", href: "/admin/blog/comments", icon: MessageSquare },
    ],
  },
  // 8. Users & Access Control
  { 
    name: "Users", 
    icon: Users, 
    allowedRoles: ["super_admin", "admin"],
    subItems: [
      { name: "Staff & Team", href: "/admin/users?tab=staff", icon: ShieldCheck },
      { name: "Customers", href: "/admin/users?tab=customers", icon: UserCheck },
    ],
  },
  // 8.1 Security & Audit Trail
  {
    name: "Logs & Health",
    href: "/admin/audit-logs",
    icon: Activity,
    allowedRoles: ["super_admin", "admin"],
  },
  // 9. Customer Care & Support
  { 
    name: "Order Search", 
    href: "/admin", 
    icon: Search, 
    allowedRoles: ["customer_care", "customer_support"] 
  },
  { 
    name: "Contact Inquiries", 
    href: "/admin?tab=inquiries", 
    icon: MessageSquare, 
    allowedRoles: ["customer_care", "customer_support", "super_admin", "admin"] 
  },
  { 
    name: "Product Reviews", 
    href: "/admin/reviews", 
    icon: Star, 
    allowedRoles: ["super_admin", "admin"] 
  },
  { 
    name: "All Orders", 
    href: "/admin?tab=orders", 
    icon: ShoppingCart, 
    allowedRoles: ["customer_care", "customer_support"] 
  },
  { 
    name: "Failed Transactions", 
    href: "/admin/orders/failed", 
    icon: AlertTriangle, 
    allowedRoles: ["customer_care", "customer_support"] 
  },
  // 10. Store Settings
  { 
    name: "Settings", 
    icon: Settings, 
    allowedRoles: ["super_admin", "admin"],
    subItems: [
      { name: "Store Contact & SEO", href: "/admin/settings?tab=contact", icon: Globe },
      { name: "About Us Content", href: "/admin/settings?tab=policies&page=about-us", icon: Info },
      { name: "Contact Us Content", href: "/admin/settings?tab=policies&page=contact-us", icon: Phone },
      { name: "Policy & Page Content", href: "/admin/settings?tab=policies", icon: FileText },
      { name: "Navbar Navigation", href: "/admin/settings?tab=navbar", icon: Compass },
      { name: "Footer Navigation", href: "/admin/settings?tab=footer", icon: Layers },
      { name: "Shipping & Delivery", href: "/admin/settings?tab=shipping", icon: Truck },
      { name: "Payment & COD", href: "/admin/settings?tab=payments", icon: CreditCard },
      { name: "Tax & GST", href: "/admin/settings?tab=gst", icon: Receipt },
      { name: "Search & Discovery", href: "/admin/settings?tab=search", icon: Search },
      { name: "Google Reviews", href: "/admin/settings?tab=google-reviews", icon: Star },
      { name: "Integrations & Feeds", href: "/admin/settings?tab=integrations", icon: Globe },
    ]
  },
];

const getRoleBadge = (role?: string) => {
  switch (role) {
    case "super_admin":
      return { label: "Super Admin", className: "bg-red-500/20 text-red-400 border border-red-500/30" };
    case "admin":
      return { label: "Admin", className: "bg-blue-500/20 text-blue-400 border border-blue-500/30" };
    case "logistic":
      return { label: "Logistics", className: "bg-amber-500/20 text-amber-400 border border-amber-500/30" };
    case "customer_care":
    case "customer_support":
      return { label: "Customer Care", className: "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" };
    default:
      return { label: role?.replace("_", " ") || "Staff", className: "bg-slate-800 text-slate-300 border border-slate-700" };
  }
};

const PAGE_PARAM_ALIASES: Record<string, string> = {
  "about-us": "about-us-store4riders",
  "about-us-store4riders": "about-us",
  "contact-us": "contact-store4riders",
  "contact-store4riders": "contact-us",
};

function matchesQueryParam(key: string, expected: string, actual: string | null): boolean {
  if (actual === expected) return true;
  if (key === "page" && actual) {
    return PAGE_PARAM_ALIASES[expected] === actual;
  }
  return false;
}

export function isSidebarLinkActive(
  href: string,
  pathname: string,
  searchParams: { get: (key: string) => string | null },
  userRole?: string,
  allVisibleHrefs: string[] = []
): boolean {
  const currentTab = searchParams.get("tab");

  if (href === "/admin") {
    return pathname === "/admin" && !currentTab;
  }
  if (href === "/admin?tab=inquiries") {
    return pathname === "/admin" && currentTab === "inquiries";
  }
  if (href === "/admin?tab=orders") {
    return pathname === "/admin" && currentTab === "orders";
  }
  if (href === "/admin/orders") {
    const statusParam = searchParams.get("status");
    if (pathname === "/admin/orders" && (statusParam === "cancel_requested" || statusParam === "cancelled")) {
      return false;
    }
    return pathname === "/admin/orders" || /^\/admin\/orders\/[0-9a-fA-F-]+$/.test(pathname);
  }

  const [baseHref, queryString] = href.split("?");

  if (queryString) {
    if (pathname !== baseHref) return false;
    const targetParams = Array.from(new URLSearchParams(queryString).entries());
    const allMatch = targetParams.every(([key, val]) =>
      matchesQueryParam(key, val, searchParams.get(key))
    );
    if (!allMatch) return false;

    // Yield to any visible sibling link on the same path that matches more query params (e.g. ?tab=policies&page=about-us over ?tab=policies)
    const hasMoreSpecificSibling = allVisibleHrefs.some((otherHref) => {
      if (otherHref === href || !otherHref.includes("?")) return false;
      const [otherBase, otherQuery] = otherHref.split("?");
      if (otherBase !== baseHref || !otherQuery) return false;
      const otherParams = Array.from(new URLSearchParams(otherQuery).entries());
      if (otherParams.length <= targetParams.length) return false;
      return otherParams.every(([key, val]) =>
        matchesQueryParam(key, val, searchParams.get(key))
      );
    });

    return !hasMoreSpecificSibling;
  }

  const matchesPath = pathname === baseHref || pathname.startsWith(baseHref + "/");
  if (!matchesPath) return false;

  // Yield to any visible sibling link with a more specific path prefix (e.g. /admin/blog/new over /admin/blog, /admin/products/migration over /admin/products)
  const hasMoreSpecificPathSibling = allVisibleHrefs.some((otherHref) => {
    if (otherHref === href || otherHref.includes("?")) return false;
    const otherBase = otherHref.split("?")[0];
    if (otherBase === baseHref || !otherBase.startsWith(baseHref + "/")) return false;
    return pathname === otherBase || pathname.startsWith(otherBase + "/");
  });

  return !hasMoreSpecificPathSibling;
}

export function AdminSidebar() {
  const { user } = useAuthStore();
  const logoutMutation = useLogout();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({
    Orders: pathname.startsWith("/admin/orders"),
    Blog: pathname.startsWith("/admin/blog"),
    Homepage: pathname.startsWith("/admin/homepage"),
    Users: pathname.startsWith("/admin/users"),
    Settings: pathname.startsWith("/admin/settings"),
  });

  useEffect(() => {
    if (pathname.startsWith("/admin/orders")) {
      setOpenMenus(prev => ({ ...prev, Orders: true }));
    }
    if (pathname.startsWith("/admin/blog")) {
      setOpenMenus(prev => ({ ...prev, Blog: true }));
    }
    if (pathname.startsWith("/admin/homepage")) {
      setOpenMenus(prev => ({ ...prev, Homepage: true }));
    }
    if (pathname.startsWith("/admin/users")) {
      setOpenMenus(prev => ({ ...prev, Users: true }));
    }
    if (pathname.startsWith("/admin/settings")) {
      setOpenMenus(prev => ({ ...prev, Settings: true }));
    }
  }, [pathname]);

  const toggleMenu = (name: string) => {
    setOpenMenus((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const handleLogout = () => {
    logoutMutation.mutate();
  };

  const filteredNavItems = navItems.filter((item) => {
    if (!item.allowedRoles) return true;
    return user?.role && item.allowedRoles.includes(user.role);
  });

  const allVisibleHrefs = filteredNavItems.flatMap((item) =>
    item.subItems ? item.subItems.map((sub) => sub.href) : item.href ? [item.href] : []
  );

  const roleBadge = getRoleBadge(user?.role);

  return (
    <aside className="w-64 shrink-0 bg-[#0B0B0D] text-zinc-100 min-h-screen flex flex-col border-r border-white/[0.07] z-10 select-none">
      <div className="px-5 py-4 border-b border-white/[0.07] flex items-center">
        <Link
          href={user?.role === "logistic" ? "/admin/shipping" : "/admin"}
          className="hover:opacity-90 transition-opacity flex items-center justify-center w-full relative h-10 rounded-xl bg-white/[0.04] border border-white/[0.07] px-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
          <Image
            src="/Store4riders-Logo.webp"
            alt="Store4Riders"
            fill
            sizes="200px"
            className="object-contain p-1.5"
            priority
          />
        </Link>
      </div>
      
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto scrollbar-thin">
        {filteredNavItems.map((item) => {
          // If item has sub-items (like Orders, Blog, Homepage or Users)
          if (item.subItems) {
            const isSubActive = item.subItems.some((sub) => {
              const baseHref = sub.href.split("?")[0];
              return pathname === baseHref || pathname.startsWith(baseHref + "/");
            });
            const isOpen = openMenus[item.name] ?? isSubActive;

            return (
              <div key={item.name} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleMenu(item.name)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm transition-colors duration-200 ease-out ${
                    isSubActive
                      ? "bg-white/[0.07] text-white font-medium border border-white/[0.07]"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 border border-transparent"
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <item.icon size={16} className={isSubActive ? "text-emerald-400" : "text-zinc-500"} />
                    <span>{item.name}</span>
                  </div>
                  {isOpen ? (
                    <ChevronDown size={14} className="text-zinc-500" />
                  ) : (
                    <ChevronRight size={14} className="text-zinc-500" />
                  )}
                </button>

                {isOpen && (
                  <div className="pl-3 pr-1 py-1 space-y-0.5 border-l border-white/[0.08] ml-4">
                    {item.subItems.map((sub) => {
                      const isChildActive = isSidebarLinkActive(
                        sub.href,
                        pathname,
                        searchParams,
                        user?.role,
                        allVisibleHrefs
                      );
                      return (
                        <Link
                          key={sub.name}
                          href={sub.href}
                          className={`flex items-center space-x-2.5 px-3 py-2 rounded-lg text-[13.5px] border transition-colors duration-200 ease-out ${
                            isChildActive
                              ? "bg-brand text-white font-medium border-transparent"
                              : "text-zinc-400 border-transparent hover:bg-white/[0.06] hover:text-zinc-100"
                          }`}
                        >
                          <sub.icon size={14} className={isChildActive ? "text-white" : "text-zinc-500"} />
                          <span>{sub.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          const isActive = item.href
            ? isSidebarLinkActive(
                item.href,
                pathname,
                searchParams,
                user?.role,
                allVisibleHrefs
              )
            : false; 

          return (
            <Link
              key={item.name}
              href={item.href!}
              className={`flex items-center space-x-2.5 px-3 py-2.5 rounded-xl text-sm border transition-colors duration-200 ease-out ${
                isActive 
                  ? "bg-brand text-white font-medium border-transparent" 
                  : "text-zinc-400 border-transparent hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              <item.icon size={16} className={isActive ? "text-white" : "text-zinc-500"} />
              <span>{item.name}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/[0.07]">
        <div className="flex items-center px-2.5 py-2.5 mb-2 rounded-xl bg-white/[0.04] border border-white/[0.07]">
          <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-white/10 text-zinc-100 flex items-center justify-center text-xs font-semibold mr-2.5 shrink-0">
            {user?.firstName?.[0] || "A"}
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-sm font-medium truncate text-zinc-100">{user?.firstName} {user?.lastName}</span>
            <div className="mt-0.5">
              <span className={`inline-block px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold uppercase tracking-wider ${roleBadge.className}`}>
                {roleBadge.label}
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors text-[13px]"
        >
          <LogOut size={15} />
          <span className="font-medium">Logout</span>
        </button>
      </div>
    </aside>
  );
}

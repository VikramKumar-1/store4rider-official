"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { useRouter } from "next/navigation";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import { NavItem } from "../../types/homepage.types";

interface NavDesktopLinksProps {
  items: NavItem[];
  isLight: boolean;
  isDarkSolid?: boolean;
  hoveredNavId: string | null;
  hoveredMenuId: string | null;
  isNavSyncing?: boolean;
  isBrandsSyncing?: boolean;
  isCategoriesSyncing?: boolean;
  onNavEnter: (id: string, hasMega: boolean) => void;
  onNavLeave: () => void;
}

/**
 * Desktop navigation links with hardware-accelerated animations
 * and high-performance mega menu dropdowns.
 * Rendered only on lg+ screens (hidden on mobile).
 */
export const NavDesktopLinks: React.FC<NavDesktopLinksProps> = React.memo(({
  items,
  isLight,
  isDarkSolid = false,
  hoveredNavId,
  hoveredMenuId,
  isNavSyncing = false,
  isBrandsSyncing,
  isCategoriesSyncing,
  onNavEnter,
  onNavLeave,
}) => {
  const router = useRouter();
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeNestedLinkKey, setActiveNestedLinkKey] = useState<string | null>(null);

  useEffect(() => {
    setActiveNestedLinkKey(null);
  }, [hoveredMenuId]);

  const cancelPrefetch = useCallback(() => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  }, []);

  const schedulePrefetch = useCallback(
    (href?: string) => {
      cancelPrefetch();
      if (!href || href === "#") return;
      prefetchTimerRef.current = setTimeout(() => {
        router.prefetch(href);
      }, 25);
    },
    [cancelPrefetch, router]
  );

  useEffect(() => cancelPrefetch, [cancelPrefetch]);

  const isCompact = items.length >= 10;

  return (
    <div
      className="hidden lg:flex flex-1 items-center justify-center px-0.5 xl:px-1 pointer-events-auto whitespace-nowrap static min-w-0"
      onMouseLeave={() => {
        cancelPrefetch();
        onNavLeave();
      }}
    >
      <div
        className={`relative flex items-center rounded-full border ${
          isCompact
            ? "gap-0 xl:gap-0.5 2xl:gap-0.5 px-1 lg:px-1 xl:px-1.5 py-0.5 xl:py-1"
            : "gap-0 xl:gap-0.5 2xl:gap-1 px-1 lg:px-1.5 xl:px-2 py-0.5 xl:py-1"
        } ${
          isDarkSolid
            ? "border-transparent bg-transparent shadow-none"
            : isLight
            ? "border-transparent bg-transparent shadow-none"
            : "s4r-hero-pill bg-black/50 backdrop-blur-md border-white/20 shadow-[0_8px_28px_rgba(0,0,0,0.28)]"
        }`}
      >
        {items.map((item) => {
          const isHovered = hoveredNavId === item.id;
          const isMenuOpen = hoveredMenuId === item.id;

          return (
            <div
              key={item.id}
              className={`group ${(item.megaMenuItems?.length ?? 0) <= 2 ? "relative" : "static"} ${
                isMenuOpen ? "z-50" : "z-10"
              }`}
              onMouseEnter={() => onNavEnter(item.id, !!(item.megaMenuItems || item.megaMenuFeatured))}
            >
              <Link
                href={item.href}
                prefetch={false}
                data-hovered={isHovered ? "true" : undefined}
                onMouseEnter={() => schedulePrefetch(item.href)}
                onMouseLeave={cancelPrefetch}
                className={`relative flex items-center gap-0.5 font-sans font-semibold xl:font-bold leading-none uppercase py-1.5 rounded-full transition-[color,background-color,transform] duration-200 ease-out z-10 cursor-pointer select-none active:scale-95 antialiased after:content-[''] after:absolute after:bottom-0.5 after:left-2.5 after:right-2.5 after:h-[2px] after:rounded-full after:origin-center after:transition-transform after:duration-200 after:ease-out ${
                  isCompact
                    ? "text-[9px] lg:text-[9px] xl:text-[10px] 2xl:text-[10.5px] tracking-tight xl:tracking-normal 2xl:tracking-normal px-1.5 lg:px-1.5 xl:px-2 2xl:px-2.5"
                    : "text-[9px] lg:text-[9px] xl:text-[10px] 2xl:text-[11px] tracking-tight xl:tracking-normal 2xl:tracking-wide px-1.5 lg:px-1.5 xl:px-2.5"
                } ${
                  isDarkSolid
                    ? isHovered
                      ? "text-white bg-white/15 after:bg-banner after:scale-x-100"
                      : "text-white/90 hover:text-white hover:bg-white/10 after:bg-banner after:scale-x-0"
                    : isLight
                    ? isHovered
                      ? "text-neutral-950 bg-neutral-900/[0.06] after:bg-brand after:scale-x-100"
                      : "text-neutral-700 hover:text-neutral-950 hover:bg-neutral-900/[0.04] after:bg-brand after:scale-x-0"
                    : isHovered
                      ? "s4r-hero-link text-white bg-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] after:bg-banner after:scale-x-0"
                      : "s4r-hero-link text-white/90 hover:text-white hover:bg-white/15 after:scale-x-0"
                }`}
              >
                <span>{item.label}</span>
                {item.hasDropdown && (
                  <ChevronDownIcon
                    className={`hidden 2xl:inline-block w-2.5 h-2.5 stroke-[2.25] pointer-events-none ${
                      isMenuOpen
                        ? `rotate-180 ${isDarkSolid ? "text-white" : isLight ? "text-neutral-950" : "s4r-hero-chevron text-white"}`
                        : isDarkSolid
                        ? "text-white/70 group-hover:text-white transition-transform duration-200"
                        : isLight
                        ? "text-neutral-400 group-hover:text-neutral-700 transition-transform duration-200"
                        : "s4r-hero-chevron text-white/70 group-hover:text-white"
                    }`}
                  />
                )}
              </Link>

              {/* Mega Menu Dropdown — mounts strictly when isMenuOpen is true to prevent any possibility of overlapping submenus */}
              {item.hasDropdown && (item.megaMenuItems || item.megaMenuFeatured) && isMenuOpen && (() => {
                const isMenuSyncing =
                  item.id !== "guides" &&
                  !item.isCustom &&
                  !item.hasCustomSubmenu &&
                  (item.id === "shop-by-brand"
                    ? (isBrandsSyncing ?? isNavSyncing)
                    : (isCategoriesSyncing ?? isNavSyncing));
                // Pre-process mega menu groups: calculate visible items, headers, and column spans
                const processedGroups = (item.megaMenuItems || []).map((menuGroup) => {
                  const visibleItems = menuGroup.items.filter((link) => {
                    const cleanLabel = link.label.trim().toLowerCase();
                    const cleanGroup = menuGroup.group?.trim().toLowerCase();
                    const cleanParent = item.label.trim().toLowerCase();
                    const hasSubGroups = Array.isArray(link.subGroups) && link.subGroups.length > 0;

                    if (cleanGroup && (cleanLabel === cleanGroup || (!hasSubGroups && menuGroup.groupHref && link.href === menuGroup.groupHref))) {
                      return false;
                    }
                    if (cleanLabel === cleanParent || (!hasSubGroups && link.href === item.href)) {
                      return false;
                    }
                    return true;
                  });

                  const shouldShowHeader = Boolean(
                    menuGroup.group &&
                    menuGroup.group.trim().toLowerCase() !== item.label.trim().toLowerCase()
                  );

                  // A group is dense/wide if it has more than 7 items and total groups is 3 or less
                  const isWide = visibleItems.length > 7 && (item.megaMenuItems?.length ?? 0) <= 3;
                  const isDense = visibleItems.length > 7;

                  return {
                    menuGroup,
                    visibleItems,
                    shouldShowHeader,
                    isWide,
                    isDense,
                  };
                });

                const totalCols = processedGroups.reduce((acc, g) => acc + (g.isWide ? 2 : 1), 0);

                let widthClass = "w-[280px]";
                if (item.megaMenuFeatured) {
                  widthClass = totalCols >= 3 ? "w-[980px] xl:w-[1120px]" : "w-[860px] xl:w-[980px]";
                } else if (totalCols >= 5) {
                  widthClass = "w-[980px] xl:w-[1120px]";
                } else if (totalCols === 4) {
                  widthClass = "w-[940px] xl:w-[1060px]";
                } else if (totalCols === 3) {
                  widthClass = "w-[760px] xl:w-[860px]";
                } else if (totalCols === 2) {
                  widthClass = "w-[540px] xl:w-[620px]";
                }

                const gridColsClass =
                  totalCols === 1
                    ? "grid-cols-1"
                    : totalCols === 2
                    ? "grid-cols-2"
                    : totalCols === 3
                    ? "grid-cols-3"
                    : totalCols === 4
                    ? "grid-cols-4"
                    : "grid-cols-5";

                return (
                  <div
                    className={`absolute top-full pt-3 z-50 pointer-events-auto ${
                      item.id === "helmets"
                        ? "left-0"
                        : item.id === "guides"
                        ? "right-0"
                        : "left-1/2 -translate-x-1/2"
                    }`}
                    onMouseEnter={() => onNavEnter(item.id, true)}
                    onMouseLeave={onNavLeave}
                  >
                    <div
                      className={`${widthClass} max-w-[calc(100vw-2rem)] bg-white rounded-[20px] shadow-[0_24px_48px_-12px_rgba(15,23,42,0.18),0_0_0_1px_rgba(15,23,42,0.06)] overflow-hidden animate-mega-menu flex flex-col`}
                    >
                      <div className={`flex ${item.megaMenuFeatured ? "flex-row" : "flex-col"} max-h-[min(560px,calc(100vh-125px))] overflow-y-auto overscroll-contain scrollbar-thin`}>
                        {/* Left Side: Links */}
                        {item.megaMenuItems && (
                          <div className={`grid ${gridColsClass} ${
                            totalCols === 1 && !processedGroups[0]?.menuGroup.group
                              ? "gap-y-1 p-3"
                              : totalCols === 2
                              ? "gap-x-6 gap-y-6 p-6"
                              : "gap-x-6 gap-y-6 p-6 xl:p-8"
                          } ${item.megaMenuFeatured ? "w-[65%] border-r border-neutral-200/60" : "w-full"}`}>
                            {processedGroups.map((groupData, idx) => {
                              const { menuGroup, visibleItems, shouldShowHeader, isWide, isDense } = groupData;

                              const hasGroupSubGroups =
                                !isMenuSyncing &&
                                Array.isArray(menuGroup.subGroups) &&
                                menuGroup.subGroups.length > 0;
                              const groupHeaderNestedKey = `grp-${item.id}-${idx}`;
                              const isGroupHeaderNestedOpen =
                                hasGroupSubGroups && activeNestedLinkKey === groupHeaderNestedKey;

                              return (
                                <div key={idx} className={`min-w-0 w-full ${isWide ? "col-span-2" : "col-span-1"}`}>
                                  {shouldShowHeader ? (
                                    hasGroupSubGroups ? (
                                      <div
                                        className="mb-3.5 w-full"
                                        onMouseEnter={() => setActiveNestedLinkKey(groupHeaderNestedKey)}
                                        onMouseLeave={() =>
                                          setActiveNestedLinkKey((curr) =>
                                            curr === groupHeaderNestedKey ? null : curr
                                          )
                                        }
                                      >
                                        <div className="flex items-start justify-between gap-1 border-b border-neutral-200/60 pb-2">
                                          {menuGroup.groupHref ? (
                                            <Link
                                              href={menuGroup.groupHref}
                                              onMouseEnter={() => schedulePrefetch(menuGroup.groupHref)}
                                              onFocus={() => setActiveNestedLinkKey(groupHeaderNestedKey)}
                                              onMouseLeave={cancelPrefetch}
                                              className="flex-1 min-w-0 cursor-pointer"
                                            >
                                              <h4 className="text-[12.5px] font-bold text-neutral-900 uppercase tracking-widest flex items-start gap-2 leading-snug hover:text-brand transition-colors">
                                                <span className="w-1.5 h-1.5 rounded-full bg-banner shadow-xs shrink-0 mt-1.5" />
                                                <span className="flex-1 min-w-0 break-words whitespace-normal">{menuGroup.group}</span>
                                              </h4>
                                            </Link>
                                          ) : (
                                            <button
                                              type="button"
                                              aria-expanded={isGroupHeaderNestedOpen}
                                              onFocus={() => setActiveNestedLinkKey(groupHeaderNestedKey)}
                                              onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setActiveNestedLinkKey((curr) =>
                                                  curr === groupHeaderNestedKey ? null : groupHeaderNestedKey
                                                );
                                              }}
                                              className="flex-1 min-w-0 text-left cursor-pointer"
                                            >
                                              <h4 className="text-[12.5px] font-bold text-neutral-900 uppercase tracking-widest flex items-start gap-2 leading-snug hover:text-brand transition-colors">
                                                <span className="w-1.5 h-1.5 rounded-full bg-banner shadow-xs shrink-0 mt-1.5" />
                                                <span className="flex-1 min-w-0 break-words whitespace-normal">{menuGroup.group}</span>
                                              </h4>
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            aria-label={`Toggle ${menuGroup.group} submenu`}
                                            aria-expanded={isGroupHeaderNestedOpen}
                                            onClick={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setActiveNestedLinkKey((curr) =>
                                                curr === groupHeaderNestedKey ? null : groupHeaderNestedKey
                                              );
                                            }}
                                            className="p-0.5 rounded-md text-neutral-400 hover:text-brand hover:bg-neutral-100 transition-colors shrink-0 cursor-pointer mt-0.5"
                                          >
                                            <ChevronDownIcon
                                              className={`w-3.5 h-3.5 stroke-[2.25] transition-transform duration-200 ease-out ${
                                                isGroupHeaderNestedOpen ? "rotate-180 text-brand" : ""
                                              }`}
                                            />
                                          </button>
                                        </div>

                                        {isGroupHeaderNestedOpen && (
                                          <div
                                            data-testid="nav-group-nested-submenu-panel"
                                            className="ml-2 pl-2.5 mt-2 mb-1 border-l-2 border-neutral-200/90 space-y-1.5"
                                          >
                                            {(menuGroup.subGroups || []).map((subGroup, sgIdx) => (
                                              <div key={sgIdx} className="min-w-0">
                                                {subGroup.group ? (
                                                  subGroup.groupHref ? (
                                                    <Link
                                                      href={subGroup.groupHref}
                                                      onMouseEnter={() => schedulePrefetch(subGroup.groupHref)}
                                                      onMouseLeave={cancelPrefetch}
                                                      className="px-2 pt-1 pb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500 hover:text-brand transition-colors"
                                                    >
                                                      <span className="w-1 h-1 rounded-full bg-banner shrink-0" />
                                                      <span>{subGroup.group}</span>
                                                    </Link>
                                                  ) : (
                                                    <div className="px-2 pt-1 pb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                                                      <span className="w-1 h-1 rounded-full bg-banner shrink-0" />
                                                      <span>{subGroup.group}</span>
                                                    </div>
                                                  )
                                                ) : null}
                                                <ul className="flex flex-col gap-0.5">
                                                  {subGroup.items.map((nestedLink, nlIdx) => (
                                                    <li key={nlIdx} className="w-full">
                                                      <Link
                                                        href={nestedLink.href}
                                                        onMouseEnter={() => schedulePrefetch(nestedLink.href)}
                                                        onMouseLeave={cancelPrefetch}
                                                        className="text-[11.5px] font-medium text-neutral-600 hover:text-brand hover:bg-neutral-100/80 rounded-lg px-2 py-1 transition-colors duration-150 ease-out flex items-center gap-1.5 group/nested w-full"
                                                      >
                                                        <span className="group-hover/nested:translate-x-0.5 transition-transform duration-150 ease-out flex-1 min-w-0 break-words whitespace-normal leading-snug flex items-center gap-1.5">
                                                          <span>{nestedLink.label}</span>
                                                          {nestedLink.badge && (
                                                            <span className={`inline-flex items-center text-[8px] font-medium px-1.5 py-0.5 rounded-full uppercase tracking-wide text-white leading-none shrink-0 ${nestedLink.badgeColor || "bg-brand"}`}>
                                                              {nestedLink.badge}
                                                            </span>
                                                          )}
                                                        </span>
                                                      </Link>
                                                    </li>
                                                  ))}
                                                </ul>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    ) : menuGroup.groupHref ? (
                                      <Link
                                        href={menuGroup.groupHref}
                                        onMouseEnter={() => schedulePrefetch(menuGroup.groupHref)}
                                        onMouseLeave={cancelPrefetch}
                                        className="mb-3.5 block cursor-pointer"
                                      >
                                        <h4 className="text-[12.5px] font-bold text-neutral-900 uppercase tracking-widest border-b border-neutral-200/60 pb-2 flex items-start gap-2 leading-snug hover:text-brand transition-colors">
                                          <span className="w-1.5 h-1.5 rounded-full bg-banner shadow-xs shrink-0 mt-1.5" />
                                          <span className="flex-1 min-w-0 break-words whitespace-normal">{menuGroup.group}</span>
                                        </h4>
                                      </Link>
                                    ) : (
                                      <h4 className="text-[12.5px] font-bold text-neutral-900 uppercase tracking-widest mb-3.5 border-b border-neutral-200/60 pb-2 flex items-start gap-2 leading-snug">
                                        <span className="w-1.5 h-1.5 rounded-full bg-banner shadow-xs shrink-0 mt-1.5" />
                                        <span className="flex-1 min-w-0 break-words whitespace-normal">{menuGroup.group}</span>
                                      </h4>
                                    )
                                  ) : hasGroupSubGroups ? (
                                    <div className="mb-2 space-y-1.5">
                                      {(menuGroup.subGroups || []).map((subGroup, sgIdx) => (
                                        <div key={sgIdx} className="min-w-0">
                                          {subGroup.group && (
                                            <div className="px-2 pt-1 pb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                                              <span className="w-1 h-1 rounded-full bg-banner shrink-0" />
                                              <span>{subGroup.group}</span>
                                            </div>
                                          )}
                                          <ul className="flex flex-col gap-0.5">
                                            {subGroup.items.map((nestedLink, nlIdx) => (
                                              <li key={nlIdx} className="w-full">
                                                <Link
                                                  href={nestedLink.href}
                                                  onMouseEnter={() => schedulePrefetch(nestedLink.href)}
                                                  onMouseLeave={cancelPrefetch}
                                                  className="text-[12px] font-medium text-neutral-600 hover:text-brand hover:bg-neutral-100/80 rounded-lg px-2 py-1 transition-colors duration-150 ease-out flex items-center gap-1.5 group/nested w-full"
                                                >
                                                  <span className="group-hover/nested:translate-x-0.5 transition-transform duration-150 ease-out flex-1 min-w-0 break-words whitespace-normal leading-snug">
                                                    {nestedLink.label}
                                                  </span>
                                                </Link>
                                              </li>
                                            ))}
                                          </ul>
                                        </div>
                                      ))}
                                    </div>
                                  ) : null}
                                  <ul className={isWide ? "grid grid-cols-2 gap-x-5 gap-y-0.5 w-full" : "flex flex-col gap-1 w-full"}>
                                    {isMenuSyncing
                                      ? Array.from({ length: Math.min(Math.max(visibleItems.length, 2), 6) }).map((_, skIdx) => (
                                          <li key={`sk-${skIdx}`} className="w-full px-2 py-1.5" data-testid="nav-submenu-skeleton">
                                            <div className="h-4 w-4/5 rounded bg-neutral-100 animate-pulse" />
                                          </li>
                                        ))
                                      : visibleItems.map((link, lIdx) => {
                                        const nestedKey = `${item.id}-${idx}-${lIdx}`;
                                        const hasSubGroups = Array.isArray(link.subGroups) && link.subGroups.length > 0;
                                        const isNestedOpen = hasSubGroups && activeNestedLinkKey === nestedKey;
                                        return (
                                      <li
                                        key={lIdx}
                                        className="w-full"
                                        onMouseEnter={() => {
                                          if (hasSubGroups) setActiveNestedLinkKey(nestedKey);
                                        }}
                                        onMouseLeave={() => {
                                          if (hasSubGroups) setActiveNestedLinkKey((curr) => (curr === nestedKey ? null : curr));
                                        }}
                                      >
                                        <div className="flex items-center gap-0.5 w-full">
                                          <Link
                                            href={link.href}
                                            onMouseEnter={() => schedulePrefetch(link.href)}
                                            onFocus={() => {
                                              if (hasSubGroups) setActiveNestedLinkKey(nestedKey);
                                            }}
                                            onMouseLeave={cancelPrefetch}
                                            className={`cursor-pointer ${
                                              !shouldShowHeader
                                                ? "text-[13px] font-medium text-neutral-700 hover:text-brand hover:bg-neutral-100/80 rounded-xl px-3 py-2 transition-colors duration-150 ease-out flex items-start gap-2 group flex-1 min-w-0"
                                                : isDense
                                                ? "text-[12px] xl:text-[12.5px] font-medium text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100/80 rounded-lg px-2 py-1 transition-colors duration-150 ease-out flex items-start gap-2 group flex-1 min-w-0"
                                                : "text-[13px] font-medium text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100/80 rounded-xl px-2 py-1.5 transition-colors duration-150 ease-out flex items-start gap-2.5 group flex-1 min-w-0"
                                            } ${isNestedOpen ? "bg-neutral-100/80 text-neutral-950 font-semibold" : ""}`}
                                          >
                                            {link.logoUrl ? (
                                              <div className="w-11 h-6 flex items-center justify-center shrink-0 mt-0.5">
                                                <CdnImage 
                                                  src={link.logoUrl} 
                                                  alt={link.label} 
                                                  width={44} 
                                                  height={24} 
                                                  unoptimized
                                                  className="object-contain max-h-full max-w-full group-hover:scale-105 transition-transform duration-150"
                                                />
                                              </div>
                                            ) : link.imageUrl ? (
                                              <div className="relative w-6 h-6 rounded-md overflow-hidden shrink-0 mt-0.5 border border-neutral-200/80 bg-neutral-100">
                                                <CdnImage 
                                                  src={link.imageUrl} 
                                                  alt={link.label} 
                                                  fill 
                                                  sizes="24px" 
                                                  unoptimized
                                                  className="object-cover group-hover:scale-105 transition-transform duration-150" 
                                                />
                                              </div>
                                            ) : null}
                                            <span className="group-hover:translate-x-0.5 transition-transform duration-150 ease-out flex-1 min-w-0 break-words whitespace-normal leading-snug flex items-center gap-1.5">
                                              <span>{link.label}</span>
                                              {link.badge && (
                                                <span className={`inline-flex items-center text-[8.5px] font-medium px-1.5 py-0.5 rounded-full uppercase tracking-wide text-white shadow-2xs leading-none shrink-0 ${link.badgeColor || "bg-brand"}`}>
                                                  {link.badge}
                                                </span>
                                              )}
                                            </span>
                                          </Link>
                                          {hasSubGroups && (
                                            <button
                                              type="button"
                                              aria-label={`Toggle ${link.label} submenu`}
                                              aria-expanded={isNestedOpen}
                                              onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setActiveNestedLinkKey((curr) =>
                                                  curr === nestedKey ? null : nestedKey
                                                );
                                              }}
                                              className="p-1.5 rounded-lg text-neutral-400 hover:text-brand hover:bg-neutral-100 transition-colors shrink-0 cursor-pointer"
                                            >
                                              <ChevronDownIcon
                                                className={`w-3.5 h-3.5 stroke-[2.25] transition-transform duration-200 ease-out ${
                                                  isNestedOpen ? "rotate-180 text-brand" : ""
                                                }`}
                                              />
                                            </button>
                                          )}
                                        </div>

                                        {/* Compact inline nested submenu — collapsed by default, opens directly below parent link */}
                                        {hasSubGroups && isNestedOpen && (
                                          <div
                                            data-testid="nav-nested-submenu-panel"
                                            className="ml-3 pl-2.5 mt-1 mb-1.5 border-l-2 border-neutral-200/90 space-y-1.5"
                                          >
                                            {(link.subGroups || []).map((subGroup, sgIdx) => (
                                              <div key={sgIdx} className="min-w-0">
                                                {subGroup.group ? (
                                                  subGroup.groupHref ? (
                                                    <Link
                                                      href={subGroup.groupHref}
                                                      onMouseEnter={() => schedulePrefetch(subGroup.groupHref)}
                                                      onMouseLeave={cancelPrefetch}
                                                      className="px-2 pt-1 pb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500 hover:text-brand transition-colors"
                                                    >
                                                      <span className="w-1 h-1 rounded-full bg-banner shrink-0" />
                                                      <span>{subGroup.group}</span>
                                                    </Link>
                                                  ) : (
                                                    <div className="px-2 pt-1 pb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                                                      <span className="w-1 h-1 rounded-full bg-banner shrink-0" />
                                                      <span>{subGroup.group}</span>
                                                    </div>
                                                  )
                                                ) : null}
                                                <ul className="flex flex-col gap-0.5">
                                                  {subGroup.items.map((nestedLink, nlIdx) => (
                                                    <li key={nlIdx} className="w-full">
                                                      <Link
                                                        href={nestedLink.href}
                                                        onMouseEnter={() => schedulePrefetch(nestedLink.href)}
                                                        onMouseLeave={cancelPrefetch}
                                                        className="text-[11.5px] font-medium text-neutral-600 hover:text-brand hover:bg-neutral-100/80 rounded-lg px-2 py-1 transition-colors duration-150 ease-out flex items-center gap-1.5 group/nested w-full"
                                                      >
                                                        <span className="group-hover/nested:translate-x-0.5 transition-transform duration-150 ease-out flex-1 min-w-0 break-words whitespace-normal leading-snug flex items-center gap-1.5">
                                                          <span>{nestedLink.label}</span>
                                                          {nestedLink.badge && (
                                                            <span className={`inline-flex items-center text-[8px] font-medium px-1.5 py-0.5 rounded-full uppercase tracking-wide text-white leading-none shrink-0 ${nestedLink.badgeColor || "bg-brand"}`}>
                                                              {nestedLink.badge}
                                                            </span>
                                                          )}
                                                        </span>
                                                      </Link>
                                                    </li>
                                                  ))}
                                                </ul>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </li>
                                        );
                                      })}
                                  </ul>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Right Side: Featured / Trending Products / Banner */}
                        {item.megaMenuFeatured && (
                          <div className="w-[35%] p-6 bg-neutral-50 flex flex-col h-full">
                            {item.megaMenuFeatured.title && (
                              <h4 className="text-xs font-bold text-neutral-900 uppercase tracking-widest mb-4 flex items-center gap-1.5 shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-banner" />
                                {item.megaMenuFeatured.title}
                              </h4>
                            )}
                            
                            {item.megaMenuFeatured.bannerImage ? (
                              <Link 
                                href={item.megaMenuFeatured.bannerImage.href}
                                className="relative w-full h-full min-h-[250px] rounded-xl overflow-hidden group flex-1 cursor-pointer"
                              >
                                <CdnImage
                                  src={item.megaMenuFeatured.bannerImage.imageUrl}
                                  alt={item.megaMenuFeatured.bannerImage.altText || "Promotional Banner"}
                                  fill
                                  className="object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                              </Link>
                            ) : item.megaMenuFeatured.items ? (
                              <div className="grid grid-cols-2 gap-4">
                                {item.megaMenuFeatured.items.map((feat, fIdx) => (
                                  <Link 
                                    key={fIdx} 
                                    href={feat.href}
                                    className="group flex flex-col gap-2 p-2 bg-white rounded-xl shadow-sm border border-neutral-100 hover:shadow-md hover:border-neutral-200 transition-[border-color,box-shadow,transform] duration-200 ease-out cursor-pointer"
                                  >
                                    <div className="relative w-full aspect-square bg-neutral-100 rounded-lg overflow-hidden flex items-center justify-center">
                                      {feat.imageUrl ? (
                                        <CdnImage 
                                          src={feat.imageUrl}
                                          alt={feat.name}
                                          fill
                                          sizes="120px"
                                          className="object-contain group-hover:scale-105 transition-transform duration-300 p-1"
                                        />
                                      ) : (
                                        <span className="text-xs text-neutral-400">No Image</span>
                                      )}
                                    </div>
                                    <div className="flex flex-col">
                                      <span className="text-[11px] font-semibold text-neutral-800 leading-tight line-clamp-2">
                                        {feat.name}
                                      </span>
                                      {feat.priceFormatted && (
                                        <span className="text-xs font-bold text-neutral-900 mt-1">
                                          {feat.priceFormatted}
                                        </span>
                                      )}
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>
                      {item.id === "shop-by-brand" && (
                        <div className="w-full bg-neutral-50/90 border-t border-neutral-200/70 px-8 py-3 flex items-center justify-between">
                          <span className="text-xs text-neutral-500 font-medium">
                            Looking for all riding gear & accessory brands?
                          </span>
                          <Link 
                            href="/brands" 
                            className="text-xs font-bold text-brand hover:text-red-700 flex items-center gap-1.5 transition-colors group cursor-pointer"
                          >
                            <span>Explore All Brands (A–Z Directory)</span>
                            <span className="group-hover:translate-x-1 transition-transform">→</span>
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    </div>
  );
});

NavDesktopLinks.displayName = "NavDesktopLinks";

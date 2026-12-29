"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  ShieldCheck,
  ExternalLink,
  AlertTriangle,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { resolveActiveSpecialPrice } from "@store4riders/shared-utils";
import { MultiCategorySelect } from "@/components/ui/ModernCategorySelect";
import { areCategorySlugsEquivalent } from "@/core/utils/navCategories";
import { useProductFormContext } from "../ProductFormContext";
import {
  computeStorefrontCategoryVisibility,
  StorefrontCategoryVisibilityEntry,
} from "../storefrontVisibility.utils";

export function StorefrontCategoryVisibilityPanel() {
  const [isExpanded, setIsExpanded] = useState(false);

  const {
    mode,
    name,
    categoryId,
    categorySlugs,
    hiddenCategorySlugs,
    setHiddenCategorySlugs,
    forcedCategorySlugs = [],
    setForcedCategorySlugs,
    updateHiddenCategorySlugs,
    updateForcedCategorySlugs,
    updateCategoryVisibilityOverrides,
    isSavingCategoryVisibility = false,
    categoryTree,
    status,
    visibility,
    basePrice,
    specialPrice,
    specialPriceFromDate,
    specialPriceToDate,
  } = useProductFormContext();

  const effectivePrice = useMemo(() => {
    const parsedBase = Number(basePrice);
    const activeSpecial = resolveActiveSpecialPrice({
      basePrice: Number.isFinite(parsedBase) ? parsedBase : undefined,
      specialPrice: specialPrice === "" ? undefined : Number(specialPrice),
      specialPriceFromDate: specialPriceFromDate || undefined,
      specialPriceToDate: specialPriceToDate || undefined,
    });
    if (activeSpecial !== undefined) return activeSpecial;
    return Number.isFinite(parsedBase) && parsedBase > 0 ? parsedBase : null;
  }, [basePrice, specialPrice, specialPriceFromDate, specialPriceToDate]);

  const entries = useMemo(
    () =>
      computeStorefrontCategoryVisibility({
        productName: name,
        categoryId,
        categorySlugs,
        hiddenCategorySlugs,
        forcedCategorySlugs,
        dbCategories: categoryTree,
        effectivePrice,
      }),
    [name, categoryId, categorySlugs, hiddenCategorySlugs, forcedCategorySlugs, categoryTree, effectivePrice]
  );

  const visibleEntries = useMemo(
    () => entries.filter((e) => e.status === "visible"),
    [entries]
  );
  const forcedVisibleEntries = useMemo(
    () => visibleEntries.filter((e) => e.isForcedVisible),
    [visibleEntries]
  );
  const hiddenEntries = useMemo(
    () => entries.filter((e) => e.status === "hidden_by_admin"),
    [entries]
  );
  const autoBlockedEntries = useMemo(
    () => entries.filter((e) => e.status === "auto_blocked"),
    [entries]
  );

  const isStorefrontUnlisted =
    status !== "published" ||
    visibility === "1" ||
    visibility === "Not Visible Individually" ||
    visibility === "Search";

  const cleanSlugList = (list: string[]) =>
    Array.from(new Set(list.map((s) => s.toLowerCase().trim()).filter(Boolean)));

  const applyOverridesUpdate = async (
    next: { hiddenCategorySlugs?: string[]; forcedCategorySlugs?: string[] },
    feedbackText?: string
  ) => {
    const cleaned: { hiddenCategorySlugs?: string[]; forcedCategorySlugs?: string[] } = {};
    if (next.hiddenCategorySlugs !== undefined) {
      cleaned.hiddenCategorySlugs = cleanSlugList(next.hiddenCategorySlugs);
    }
    if (next.forcedCategorySlugs !== undefined) {
      cleaned.forcedCategorySlugs = cleanSlugList(next.forcedCategorySlugs);
    }

    if (updateCategoryVisibilityOverrides) {
      await updateCategoryVisibilityOverrides(cleaned, feedbackText);
      return;
    }

    if (cleaned.hiddenCategorySlugs !== undefined) {
      if (updateHiddenCategorySlugs) {
        await updateHiddenCategorySlugs(cleaned.hiddenCategorySlugs, feedbackText);
      } else {
        setHiddenCategorySlugs(cleaned.hiddenCategorySlugs);
      }
    }
    if (cleaned.forcedCategorySlugs !== undefined) {
      if (updateForcedCategorySlugs) {
        await updateForcedCategorySlugs(cleaned.forcedCategorySlugs, feedbackText);
      } else if (setForcedCategorySlugs) {
        setForcedCategorySlugs(cleaned.forcedCategorySlugs);
      }
    }
  };

  const applyHiddenUpdate = (nextSlugs: string[], feedbackText?: string) =>
    applyOverridesUpdate({ hiddenCategorySlugs: nextSlugs }, feedbackText);

  const handleHideFromCategory = async (entry: StorefrontCategoryVisibilityEntry) => {
    const clean = entry.slug.toLowerCase().trim();
    if (!clean || isSavingCategoryVisibility) return;
    if (
      hiddenCategorySlugs.some(
        (p) => p.toLowerCase().trim() === clean || areCategorySlugsEquivalent(p, clean)
      )
    ) {
      return;
    }
    const nextHidden = [...hiddenCategorySlugs, clean];
    const nextForced = forcedCategorySlugs.filter(
      (p) => p.toLowerCase().trim() !== clean && !areCategorySlugsEquivalent(p, clean)
    );
    await applyOverridesUpdate(
      {
        hiddenCategorySlugs: nextHidden,
        ...(nextForced.length !== forcedCategorySlugs.length
          ? { forcedCategorySlugs: nextForced }
          : {}),
      },
      `Hidden from "${entry.name}" (${entry.linkUrl})`
    );
  };

  const handleRestoreCategory = async (entry: StorefrontCategoryVisibilityEntry) => {
    const targetSlug = (entry.hiddenByParentSlug || entry.slug).toLowerCase().trim();
    if (isSavingCategoryVisibility || !targetSlug) return;
    const nextSlugs = hiddenCategorySlugs.filter(
      (p) => p.toLowerCase().trim() !== targetSlug && !areCategorySlugsEquivalent(p, targetSlug)
    );
    const msg = entry.hiddenByParentSlug
      ? `Unhidden parent "${entry.hiddenByParentSlug}" — "${entry.name}" is visible again`
      : `Visible again on "${entry.name}" (${entry.linkUrl})`;
    await applyHiddenUpdate(nextSlugs, msg);
  };

  const handleForceShowCategory = async (entry: StorefrontCategoryVisibilityEntry) => {
    const clean = entry.slug.toLowerCase().trim();
    if (!clean || isSavingCategoryVisibility) return;
    const nextForced = forcedCategorySlugs.some(
      (p) => p.toLowerCase().trim() === clean || areCategorySlugsEquivalent(p, clean)
    )
      ? forcedCategorySlugs
      : [...forcedCategorySlugs, clean];
    const nextHidden = hiddenCategorySlugs.filter(
      (p) => p.toLowerCase().trim() !== clean && !areCategorySlugsEquivalent(p, clean)
    );
    await applyOverridesUpdate(
      {
        forcedCategorySlugs: nextForced,
        ...(nextHidden.length !== hiddenCategorySlugs.length
          ? { hiddenCategorySlugs: nextHidden }
          : {}),
      },
      `Guardrail overridden — now live on "${entry.name}" (${entry.linkUrl})`
    );
  };

  const handleRestoreGuardCategory = async (entry: StorefrontCategoryVisibilityEntry) => {
    const clean = entry.slug.toLowerCase().trim();
    if (isSavingCategoryVisibility) return;
    const nextForced = forcedCategorySlugs.filter(
      (p) => p.toLowerCase().trim() !== clean && !areCategorySlugsEquivalent(p, clean)
    );
    await applyOverridesUpdate(
      { forcedCategorySlugs: nextForced },
      `Auto-guard restored on "${entry.name}" (${entry.linkUrl})`
    );
  };

  const renderRow = (entry: StorefrontCategoryVisibilityEntry) => {
    const isHidden = entry.status === "hidden_by_admin";
    const isGuardBlocked = entry.status === "auto_blocked";
    const isForcedLive = entry.status === "visible" && Boolean(entry.isForcedVisible);

    return (
      <div
        key={entry.slug}
        className={`flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-l-4 px-3 py-2.5 text-xs transition-all ${
          isHidden
            ? "border-red-300 border-l-red-600 bg-red-50/85"
            : isGuardBlocked
              ? "border-amber-200 border-l-amber-400 bg-amber-50/50"
              : isForcedLive
                ? "border-indigo-200 border-l-indigo-500 bg-indigo-50/30"
                : "border-emerald-200 border-l-emerald-500 bg-white"
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {isHidden ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold uppercase tracking-wide">
                <EyeOff size={10} />
                <span>Hidden on Storefront</span>
              </span>
            ) : isGuardBlocked ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold uppercase tracking-wide">
                <ShieldCheck size={10} />
                <span>Auto-Guard Blocked</span>
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold uppercase tracking-wide">
                  <CheckCircle2 size={10} />
                  <span>Live on Page</span>
                </span>
                {isForcedLive && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold uppercase tracking-wide">
                    <ShieldCheck size={10} />
                    <span>Guard Overridden</span>
                  </span>
                )}
              </>
            )}

            <span className={`font-bold truncate ${isHidden ? "text-red-950" : "text-slate-900"}`}>
              {entry.name}
            </span>

            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
              {entry.source === "primary"
                ? "Primary"
                : entry.source === "additional"
                  ? "Tagged"
                  : entry.source === "price_rule"
                    ? "Via Price Rule"
                    : "Via Parent"}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href={entry.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 text-[11px] font-mono transition-colors ${
                isHidden
                  ? "text-red-700/80 hover:text-red-900"
                  : "text-slate-500 hover:text-brand"
              }`}
              title={`Open ${entry.linkUrl} in new tab`}
            >
              <span>{entry.linkUrl}</span>
              <ExternalLink size={10} />
            </Link>
            <span className="text-[10px] text-slate-400">•</span>
            <span
              className={`text-[11px] ${
                isHidden
                  ? "text-red-700 font-medium"
                  : isForcedLive
                    ? "text-indigo-700 font-medium"
                    : "text-slate-500"
              }`}
            >
              {isHidden
                ? entry.hiddenByParentSlug
                  ? `Hidden via parent (${entry.hiddenByParentSlug}) — click Unhide parent to restore`
                  : "Customers cannot see this product here"
                : isGuardBlocked
                  ? "Blocked by automatic leak guard — click Show anyway to override"
                  : isForcedLive
                    ? "Guardrail overridden by Admin — customers can see this product here"
                    : entry.source === "price_rule"
                      ? entry.reason
                      : "Customers can see this product here"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isHidden ? (
            <button
              type="button"
              disabled={isSavingCategoryVisibility}
              onClick={() => handleRestoreCategory(entry)}
              title={
                entry.hiddenByParentSlug
                  ? `Unhide parent category "${entry.hiddenByParentSlug}"`
                  : `Restore visibility on "${entry.name}"`
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-50 shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSavingCategoryVisibility ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Eye size={12} />
              )}
              <span>{entry.hiddenByParentSlug ? "Unhide parent" : "Unhide"}</span>
            </button>
          ) : isGuardBlocked ? (
            <button
              type="button"
              disabled={isSavingCategoryVisibility}
              onClick={() => handleForceShowCategory(entry)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              title={`Override auto-guard and show this product on ${entry.linkUrl}`}
            >
              {isSavingCategoryVisibility ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Eye size={12} />
              )}
              <span>Show anyway</span>
            </button>
          ) : (
            <>
              {isForcedLive && (
                <button
                  type="button"
                  disabled={isSavingCategoryVisibility}
                  onClick={() => handleRestoreGuardCategory(entry)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-white border border-amber-300 text-amber-800 hover:bg-amber-50 shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Remove override and re-enable automatic guardrail protection"
                >
                  {isSavingCategoryVisibility ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <ShieldCheck size={12} />
                  )}
                  <span>Restore guard</span>
                </button>
              )}
              <button
                type="button"
                disabled={isSavingCategoryVisibility}
                onClick={() => handleHideFromCategory(entry)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-white border border-slate-300 text-slate-700 hover:bg-red-600 hover:text-white hover:border-red-600 shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSavingCategoryVisibility ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <EyeOff size={12} />
                )}
                <span>Hide from page</span>
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="pt-2 border-t border-slate-100">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center justify-between w-full text-xs font-semibold text-slate-700 hover:text-brand transition-colors cursor-pointer py-1"
      >
        <span className="flex items-center gap-1.5 flex-wrap">
          <Eye size={14} className="text-brand shrink-0" />
          <span>Storefront Category Visibility</span>
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
            {visibleEntries.length} visible
          </span>
          {forcedVisibleEntries.length > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
              {forcedVisibleEntries.length} forced
            </span>
          )}
          {hiddenCategorySlugs.length > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-red-600 text-white">
              {hiddenCategorySlugs.length} hidden
            </span>
          )}
          {autoBlockedEntries.length > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-50 text-amber-700 border border-amber-200">
              {autoBlockedEntries.length} guard-blocked
            </span>
          )}
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {mode === "edit" && isSavingCategoryVisibility && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
              <Loader2 size={10} className="animate-spin" />
              <span>Saving...</span>
            </span>
          )}
          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {isExpanded && (
        <div className="mt-2.5 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-600 leading-relaxed">
            See every storefront page where this product appears.{" "}
            {mode === "edit" ? (
              <span>
                Clicking <strong className="text-slate-800">Hide from page</strong>,{" "}
                <strong className="text-slate-800">Unhide</strong>,{" "}
                <strong className="text-slate-800">Show anyway</strong>, or{" "}
                <strong className="text-slate-800">Restore guard</strong> updates the live store immediately.
              </span>
            ) : (
              <span>Your choices will save when you create the product.</span>
            )}
          </p>

          {isStorefrontUnlisted && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
              <span>
                Product status is <strong>{status !== "published" ? status : visibility}</strong> — not visible publicly until Published with Catalog visibility.
              </span>
            </div>
          )}

          {entries.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-3 text-center text-xs text-slate-400">
              Select a Primary Category above to preview where this product will appear on the storefront.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleEntries.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 px-0.5">
                    Currently Visible to Customers ({visibleEntries.length})
                  </div>
                  {visibleEntries.map(renderRow)}
                </div>
              )}

              {hiddenEntries.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-red-700 px-0.5">
                    Hidden by Admin Override ({hiddenEntries.length})
                  </div>
                  {hiddenEntries.map(renderRow)}
                </div>
              )}

              {autoBlockedEntries.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 px-0.5">
                    Auto-Blocked by Category Guardrail ({autoBlockedEntries.length})
                  </div>
                  {autoBlockedEntries.map(renderRow)}
                </div>
              )}
            </div>
          )}

          {/* Extra Hide Override Dropdown for any other category */}
          <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-700">
              Also hide from any other category page
            </label>
            <MultiCategorySelect
              values={hiddenCategorySlugs}
              onChange={(next) => {
                const prevSet = new Set(hiddenCategorySlugs.map((s) => s.toLowerCase().trim()));
                const nextClean = next.map((s) => s.toLowerCase().trim()).filter(Boolean);
                const added = nextClean.find((s) => !prevSet.has(s));
                const msg = added
                  ? `Hidden from "${added}" on storefront`
                  : "Category visibility updated";
                void applyHiddenUpdate(nextClean, msg);
              }}
              dbCategories={categoryTree}
              placeholder="Search any category to hide this product from..."
              emptyText="No manual category hide overrides set."
              chipTone="danger"
            />
          </div>

          {hiddenEntries.some((h) => h.source === "primary") && (
            <p className="text-[11px] text-amber-700 font-medium">
              Note: Hidden from Primary category page too. Click Unhide (Show) anytime to restore it.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

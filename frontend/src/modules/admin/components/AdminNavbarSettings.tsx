"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import { revalidateStorefrontPaths } from "@/core/utils/revalidateStorefront";
import { useCategoryTree, ICategoryTree } from "@/core/hooks/useCategories";
import {
  CORE_PRODUCT_PARENTS,
  getStoreNavbarCategoryTree,
  getUnmappedLegacyCategories,
  IStoreCategoryNode,
} from "@/core/utils/navCategories";
import { DEFAULT_NAV_ITEMS } from "@/modules/homepage/components/navbar/nav.constants";
import {
  INavbarConfig,
  INavbarGroupConfig,
  INavbarNestedGroupConfig,
  INavbarSlotConfig,
  INavbarSubItemConfig,
} from "@store4riders/shared-types";
import { slugify } from "@store4riders/shared-utils";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { SearchableSelect, Option } from "@/components/ui/SearchableSelect";
import { toast } from "sonner";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Save,
  Eye,
  EyeOff,
  Edit2,
  Compass,
  AlertTriangle,
  FolderPlus,
  Layers,
  ExternalLink,
  ChevronDown,
  ChevronRight,
} from "lucide-react";

const BADGE_COLOR_OPTIONS: Option[] = [
  { label: "Default (Red - Brand)", value: "", badge: "Red", badgeColor: "bg-brand text-white" },
  { label: "Green (Emerald)", value: "bg-emerald-600", badge: "Green", badgeColor: "bg-emerald-600 text-white" },
  { label: "Blue", value: "bg-blue-600", badge: "Blue", badgeColor: "bg-blue-600 text-white" },
  { label: "Amber / Orange", value: "bg-amber-500", badge: "Orange", badgeColor: "bg-amber-500 text-white" },
  { label: "Purple", value: "bg-purple-600", badge: "Purple", badgeColor: "bg-purple-600 text-white" },
  { label: "Dark Slate", value: "bg-slate-800", badge: "Dark", badgeColor: "bg-slate-800 text-white" },
];

interface ResolvedCategoryChoice {
  key: string;
  id: string;
  name: string;
  slug: string;
  href: string;
  isUnmapped: boolean;
  depth: number;
  rawNode: any;
  activeChildren: any[];
}

interface EditableSlot extends INavbarSlotConfig {
  isCustom: boolean;
  isVisible: boolean;
  sortOrder: number;
  label: string;
  href: string;
  hasCustomSubmenu?: boolean;
  megaMenuGroups: INavbarGroupConfig[];
}

function mapRawSubGroups(rawSubGroups: any): INavbarNestedGroupConfig[] {
  if (!Array.isArray(rawSubGroups)) return [];
  return rawSubGroups.map((ng: any, ngIdx: number) => ({
    group: String(ng?.group || ""),
    groupHref: ng?.groupHref || "",
    isVisible: ng?.isVisible !== false,
    sortOrder:
      typeof ng?.sortOrder === "number" && Number.isFinite(ng.sortOrder)
        ? ng.sortOrder
        : ngIdx + 1,
    items: Array.isArray(ng?.items)
      ? ng.items.map((leaf: any, lIdx: number) => ({
          label: String(leaf?.label || ""),
          href: String(leaf?.href || ""),
          isVisible: leaf?.isVisible !== false,
          sortOrder:
            typeof leaf?.sortOrder === "number" && Number.isFinite(leaf.sortOrder)
              ? leaf.sortOrder
              : lIdx + 1,
          badge: leaf?.badge || "",
          badgeColor: leaf?.badgeColor || "",
          categorySlug: leaf?.categorySlug || "",
        }))
      : [],
  }));
}

function mapRawGroups(rawGroups: any): INavbarGroupConfig[] {
  if (!Array.isArray(rawGroups)) return [];
  return rawGroups.map((g: any, gIdx: number) => ({
    group: String(g?.group || ""),
    groupHref: g?.groupHref || "",
    isVisible: g?.isVisible !== false,
    sortOrder:
      typeof g?.sortOrder === "number" && Number.isFinite(g.sortOrder)
        ? g.sortOrder
        : gIdx + 1,
    subGroups: mapRawSubGroups(g?.subGroups),
    items: Array.isArray(g?.items)
      ? g.items.map((sub: any, sIdx: number) => ({
          label: String(sub?.label || ""),
          href: String(sub?.href || ""),
          isVisible: sub?.isVisible !== false,
          sortOrder:
            typeof sub?.sortOrder === "number" && Number.isFinite(sub.sortOrder)
              ? sub.sortOrder
              : sIdx + 1,
          badge: sub?.badge || "",
          badgeColor: sub?.badgeColor || "",
          categorySlug: sub?.categorySlug || "",
          subGroups: mapRawSubGroups(sub?.subGroups),
        }))
      : [],
  }));
}

function groupHasContent(group: INavbarGroupConfig): boolean {
  if (group.items.length > 0) return true;
  return Boolean(
    Array.isArray(group.subGroups) &&
      group.subGroups.some((ng) => Array.isArray(ng.items) && ng.items.length > 0)
  );
}

function buildGroupsFromDefaultNav(navId: string): INavbarGroupConfig[] {
  const def = DEFAULT_NAV_ITEMS.find((d) => d.id.toLowerCase() === navId.toLowerCase());
  if (!def || !Array.isArray(def.megaMenuItems)) return [];
  return mapRawGroups(def.megaMenuItems);
}

function normalizeInternalPath(raw?: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return trimmed; // Let validation reject protocol-relative or external URLs
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function isValidInternalPath(path?: string): boolean {
  const p = String(path || "").trim();
  return (
    p.startsWith("/") &&
    !p.startsWith("//") &&
    !/\s/.test(p) &&
    !/[\u0000-\u001f\u007f]/.test(p)
  );
}

function buildDefaultSlots(): EditableSlot[] {
  return DEFAULT_NAV_ITEMS.map((item, idx) => ({
    id: item.id,
    isCustom: false,
    isVisible: true,
    sortOrder: idx + 1,
    label: item.label,
    href: item.href,
    hasDropdown: Boolean(item.hasDropdown),
    megaMenuGroups: [],
  }));
}

function sortAndReindexSlots(
  slots: EditableSlot[],
  explicitIds?: Set<string>
): EditableSlot[] {
  return [...slots]
    .map((slot, origIdx) => ({
      slot,
      origIdx,
      order: Number.isFinite(slot.sortOrder) ? slot.sortOrder : 1000 + origIdx,
      explicitRank: explicitIds && !explicitIds.has(slot.id.toLowerCase()) ? 1 : 0,
    }))
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.explicitRank - b.explicitRank ||
        a.origIdx - b.origIdx
    )
    .map(({ slot }, idx) => ({
      ...slot,
      sortOrder: idx + 1,
    }));
}

function mergeSavedNavbarConfig(saved?: INavbarConfig): EditableSlot[] {
  const defaults = buildDefaultSlots();
  if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) {
    return defaults;
  }

  const defaultIdSet = new Set(DEFAULT_NAV_ITEMS.map((d) => d.id.toLowerCase()));
  const savedMap = new Map<string, INavbarSlotConfig>();
  for (const s of saved.items) {
    const key = String(s?.id || "").trim().toLowerCase();
    if (key && !savedMap.has(key)) {
      savedMap.set(key, s);
    }
  }

  const mergedDefaults: EditableSlot[] = defaults.map((def, idx) => {
    const savedSlot = savedMap.get(def.id.toLowerCase());
    if (!savedSlot) return def;
    const savedGroups = mapRawGroups(savedSlot.megaMenuGroups);
    const hasCustomSubmenu = savedGroups.length > 0;
    return {
      ...def,
      isVisible: savedSlot.isVisible !== false,
      sortOrder:
        typeof savedSlot.sortOrder === "number" && Number.isFinite(savedSlot.sortOrder)
          ? savedSlot.sortOrder
          : idx + 1,
      hasCustomSubmenu,
      hasDropdown: hasCustomSubmenu ? savedGroups.some(groupHasContent) : def.hasDropdown,
      megaMenuGroups: savedGroups,
    };
  });

  const seenCustomIds = new Set<string>();
  const customSlots: EditableSlot[] = [];
  saved.items.forEach((slot, idx) => {
    if (!slot?.isCustom) return;
    const cleanId = String(slot.id || "").trim().toLowerCase();
    if (!cleanId || defaultIdSet.has(cleanId) || seenCustomIds.has(cleanId)) return;
    seenCustomIds.add(cleanId);

    const groups = mapRawGroups(slot.megaMenuGroups);

    customSlots.push({
      id: cleanId,
      isCustom: true,
      isVisible: slot.isVisible !== false,
      sortOrder:
        typeof slot.sortOrder === "number" && Number.isFinite(slot.sortOrder)
          ? slot.sortOrder
          : 1000 + idx,
      label: String(slot.label || "").trim(),
      href: String(slot.href || "").trim(),
      categorySlug: slot.categorySlug || "",
      categoryId: slot.categoryId || "",
      hasDropdown: groups.length > 0,
      megaMenuGroups: groups,
    });
  });

  const explicitSavedIds = new Set(
    saved.items
      .filter((s) => typeof s?.sortOrder === "number" && Number.isFinite(s.sortOrder))
      .map((s) => String(s.id || "").trim().toLowerCase())
      .filter(Boolean)
  );
  return sortAndReindexSlots([...mergedDefaults, ...customSlots], explicitSavedIds);
}

function buildUniqueCustomSlotId(
  baseLabelOrSlug: string,
  existingIds: Set<string>
): string {
  const rawSlug = slugify(baseLabelOrSlug || "category") || "category";
  let candidate = rawSlug.startsWith("custom-") ? rawSlug : `custom-${rawSlug}`;
  candidate = candidate.replace(/[^a-z0-9-]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  if (!candidate) candidate = "custom-category";

  if (!existingIds.has(candidate)) return candidate;
  let counter = 2;
  while (existingIds.has(`${candidate}-${counter}`)) {
    counter += 1;
  }
  return `${candidate}-${counter}`;
}

export function AdminNavbarSettings() {
  const queryClient = useQueryClient();
  const { data: categoryTree = [] } = useCategoryTree();

  const [slots, setSlots] = useState<EditableSlot[]>(() => buildDefaultSlots());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingSlotId, setTogglingSlotId] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  // Modal state for adding / editing a custom or default slot
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [draftSlot, setDraftSlot] = useState<EditableSlot | null>(null);
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string>("");
  const [expandedNestedKey, setExpandedNestedKey] = useState<string | null>(null);

  const {
    confirmState,
    isConfirmLoading,
    askConfirm,
    closeConfirm,
    handleConfirm,
  } = useConfirmDialog();

  const fetchSettings = useCallback(async () => {
    try {
      const res = await apiClient.get("/admin/settings");
      const fetchedNavbar: INavbarConfig | undefined = res.data?.data?.navbarConfig;
      setSlots(mergeSavedNavbarConfig(fetchedNavbar));
      setIsDirty(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load navbar settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  // Build comprehensive category choices (canonical menu categories + unmapped legacy categories)
  const { categoryChoices, categoryChoiceMap, hiddenDefaultIds } = useMemo(() => {
    const rawTree = Array.isArray(categoryTree) ? categoryTree : [];
    const menuTree = getStoreNavbarCategoryTree(rawTree);
    const unmappedList = getUnmappedLegacyCategories(rawTree, menuTree);

    // Map raw DB id/slug -> full node + ancestor path for accurate unmapped URL resolution
    const rawById = new Map<string, any>();
    const rawBySlug = new Map<string, any>();
    const rawParentChainHref = new Map<string, string>();
    const hiddenDbSlugs = new Set<string>();

    const walkRaw = (nodes: ICategoryTree[], ancestorSlugs: string[]) => {
      for (const node of nodes) {
        if (!node) continue;
        const id = String(node._id || "");
        const slug = String(node.slug || "").trim().toLowerCase();
        if (id) rawById.set(id, node);
        if (slug) rawBySlug.set(slug, node);

        const nextChain = slug ? [...ancestorSlugs, slug] : ancestorSlugs;
        const fullHref = nextChain.length > 0 ? `/${nextChain.join("/")}` : "";
        if (id && fullHref) rawParentChainHref.set(id, fullHref);
        if (slug && fullHref) rawParentChainHref.set(slug, fullHref);

        if (node.isDeleted === true || node.includeInMenu === false || String(node.includeInMenu).toLowerCase() === "false") {
          if (slug) hiddenDbSlugs.add(slug);
        }

        if (Array.isArray(node.children) && node.children.length > 0) {
          walkRaw(node.children, nextChain);
        }
      }
    };
    walkRaw(rawTree, []);

    const getActiveChildren = (node: any): any[] => {
      if (!node) return [];
      const direct = Array.isArray(node.children) ? node.children : [];
      return direct.filter((c: any) => c && !c.isDeleted);
    };

    const choices: ResolvedCategoryChoice[] = [];
    const map = new Map<string, ResolvedCategoryChoice>();
    const seenSlugs = new Set<string>();

    const addFromMenuTree = (nodes: IStoreCategoryNode[], depth = 0) => {
      for (const node of nodes) {
        if (!node || node.isDeleted) continue;
        const slug = String(node.slug || "").trim().toLowerCase();
        if (!slug || seenSlugs.has(slug)) continue;
        seenSlugs.add(slug);

        const href = isValidInternalPath(node.linkUrl) ? node.linkUrl : `/${slug}`;
        const rawMatch = (node._id && rawById.get(String(node._id))) || rawBySlug.get(slug);
        const choice: ResolvedCategoryChoice = {
          key: slug,
          id: node._id ? String(node._id) : "",
          name: node.name || slug,
          slug,
          href,
          isUnmapped: false,
          depth,
          rawNode: rawMatch || node,
          activeChildren: getActiveChildren(rawMatch || node),
        };
        choices.push(choice);
        map.set(choice.key, choice);

        if (Array.isArray(node.children) && node.children.length > 0) {
          addFromMenuTree(node.children, depth + 1);
        }
      }
    };
    addFromMenuTree(menuTree, 0);

    for (const cat of unmappedList) {
      if (!cat || cat.isDeleted) continue;
      const slug = String(cat.slug || "").trim().toLowerCase();
      if (!slug || seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);

      const id = cat._id ? String(cat._id) : "";
      const rawMatch = (id && rawById.get(id)) || rawBySlug.get(slug) || cat;
      const href =
        (id && rawParentChainHref.get(id)) ||
        rawParentChainHref.get(slug) ||
        `/${slug}`;
      const choice: ResolvedCategoryChoice = {
        key: slug,
        id,
        name: cat.name || slug,
        slug,
        href,
        isUnmapped: true,
        depth: typeof cat.depth === "number" ? cat.depth : 0,
        rawNode: rawMatch,
        activeChildren: getActiveChildren(rawMatch),
      };
      choices.push(choice);
      map.set(choice.key, choice);
    }

    // Detect default navbar slots whose matching DB category is hidden in Admin -> Categories
    const hiddenDefaults = new Set<string>();
    for (const nav of DEFAULT_NAV_ITEMS) {
      if (nav.id === "shop-by-brand" || nav.id === "guides") continue;
      const topLeaf = nav.href.split("?")[0].split("/").filter(Boolean).pop()?.toLowerCase() || "";
      const coreSlug = CORE_PRODUCT_PARENTS[nav.id]?.slug?.toLowerCase() || "";
      if ((topLeaf && hiddenDbSlugs.has(topLeaf)) || (coreSlug && hiddenDbSlugs.has(coreSlug))) {
        hiddenDefaults.add(nav.id);
      }
    }

    return {
      categoryChoices: choices,
      categoryChoiceMap: map,
      hiddenDefaultIds: hiddenDefaults,
    };
  }, [categoryTree]);

  const categorySelectOptions: Option[] = useMemo(() => {
    return [
      { label: "-- None / Enter manually --", value: "", description: "Type any custom label & internal URL" },
      ...categoryChoices.map((c) => ({
        label: `${c.depth > 0 ? "— ".repeat(Math.min(c.depth, 3)) : ""}${c.name}`,
        value: c.key,
        description: c.href,
        badge: c.isUnmapped ? "Other / DB" : "Menu",
      })),
    ];
  }, [categoryChoices]);

  const visibleSlots = useMemo(() => {
    return [...slots]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter((s) => s.isVisible && !hiddenDefaultIds.has(s.id));
  }, [slots, hiddenDefaultIds]);

  const handleToggleVisible = async (id: string) => {
    if (saving || togglingSlotId) return;
    const prevSlots = slots;
    const target = slots.find((s) => s.id === id);
    if (!target) return;

    const nextVisible = !target.isVisible;
    const nextSlots = sortAndReindexSlots(
      slots.map((s) => (s.id === id ? { ...s, isVisible: nextVisible } : s))
    );

    const applyToggleSave = async () => {
      setTogglingSlotId(id);
      setSlots(nextSlots);
      const ok = await persistNavbarConfig(nextSlots, {
        successMessage: nextVisible
          ? `"${target.label}" is now visible in the storefront navbar!`
          : `"${target.label}" is now hidden from the storefront navbar!`,
      });
      if (!ok) {
        setSlots(prevSlots);
      }
      setTogglingSlotId(null);
    };

    if (!nextVisible && !nextSlots.some((s) => s.isVisible)) {
      askConfirm({
        title: "Hide Last Visible Navbar Item?",
        message: `"${target.label}" is the last visible link. Hiding it will leave the storefront top bar empty. Continue?`,
        confirmLabel: "Hide Anyway",
        onConfirm: () => {
          void applyToggleSave();
        },
      });
      return;
    }

    await applyToggleSave();
  };

  const handleOrderChange = (id: string, value: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setIsDirty(true);
    setSlots((prev) =>
      prev.map((s) => (s.id === id ? { ...s, sortOrder: parsed } : s))
    );
  };

  const handleApplySort = () => {
    setSlots((prev) => sortAndReindexSlots(prev));
  };

  const handleMoveSlot = (index: number, direction: -1 | 1) => {
    setIsDirty(true);
    setSlots((prev) => {
      const sorted = sortAndReindexSlots(prev);
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= sorted.length) return sorted;
      const next = [...sorted];
      const temp = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temp;
      return next.map((s, idx) => ({ ...s, sortOrder: idx + 1 }));
    });
  };

  const openAddCustomModal = () => {
    const existingIds = new Set(slots.map((s) => s.id.toLowerCase()));
    const newId = buildUniqueCustomSlotId(`slot-${slots.length + 1}`, existingIds);
    setEditingSlotId(null);
    setSelectedCategoryKey("");
    setExpandedNestedKey(null);
    setDraftSlot({
      id: newId,
      isCustom: true,
      isVisible: true,
      sortOrder: slots.length + 1,
      label: "",
      href: "",
      categorySlug: "",
      categoryId: "",
      hasDropdown: false,
      megaMenuGroups: [],
    });
    setIsModalOpen(true);
  };

  const openEditSlotModal = (slot: EditableSlot) => {
    const initialGroups =
      slot.isCustom || (slot.hasCustomSubmenu && slot.megaMenuGroups.length > 0)
        ? mapRawGroups(slot.megaMenuGroups)
        : buildGroupsFromDefaultNav(slot.id);

    let firstNestedKey: string | null = null;
    for (let gIdx = 0; gIdx < initialGroups.length && !firstNestedKey; gIdx += 1) {
      if ((initialGroups[gIdx].subGroups || []).length > 0) {
        firstNestedKey = `group-${gIdx}`;
        break;
      }
      for (let sIdx = 0; sIdx < initialGroups[gIdx].items.length; sIdx += 1) {
        if ((initialGroups[gIdx].items[sIdx].subGroups || []).length > 0) {
          firstNestedKey = `${gIdx}-${sIdx}`;
          break;
        }
      }
    }

    setEditingSlotId(slot.id);
    setSelectedCategoryKey(slot.categorySlug || "");
    setExpandedNestedKey(firstNestedKey);
    setDraftSlot({
      ...slot,
      megaMenuGroups: initialGroups,
    });
    setIsModalOpen(true);
  };

  const handlePickCategoryForDraft = (key: string) => {
    setSelectedCategoryKey(key);
    if (!draftSlot) return;
    if (!key) return;
    const choice = categoryChoiceMap.get(key);
    if (!choice) return;

    setDraftSlot((prev) =>
      prev
        ? {
            ...prev,
            label: choice.name,
            href: choice.href,
            categorySlug: choice.slug,
            categoryId: choice.id,
          }
        : prev
    );
  };

  const handleImportChildrenIntoDraft = () => {
    if (!draftSlot || !selectedCategoryKey) return;
    const choice = categoryChoiceMap.get(selectedCategoryKey);
    if (!choice || choice.activeChildren.length === 0) {
      toast.info("This category has no subcategories to import.");
      return;
    }

    const parentBase = choice.href.replace(/\/+$/, "");
    const resolveChildHref = (child: any, fallbackBase: string): string => {
      if (typeof child.linkUrl === "string" && isValidInternalPath(child.linkUrl)) {
        return child.linkUrl;
      }
      const cSlug = String(child.slug || "").trim().toLowerCase();
      return cSlug ? `${fallbackBase}/${cSlug}` : fallbackBase;
    };

    const hasGrandchildren = choice.activeChildren.some(
      (c: any) => Array.isArray(c.children) && c.children.some((gc: any) => gc && !gc.isDeleted)
    );

    const importedGroups: INavbarGroupConfig[] = hasGrandchildren
      ? choice.activeChildren.map((child: any, gIdx: number) => {
          const childHref = resolveChildHref(child, parentBase);
          const grandChildren = (Array.isArray(child.children) ? child.children : []).filter(
            (gc: any) => gc && !gc.isDeleted
          );
          return {
            group: String(child.name || child.slug || ""),
            groupHref: childHref,
            isVisible: true,
            sortOrder: gIdx + 1,
            items: grandChildren.map((gc: any, sIdx: number) => ({
              label: String(gc.name || gc.slug || ""),
              href: resolveChildHref(gc, childHref),
              isVisible: true,
              sortOrder: sIdx + 1,
              badge: "",
              badgeColor: "",
              categorySlug: String(gc.slug || ""),
            })),
          };
        }).filter((g) => g.items.length > 0)
      : [
          {
            group: "",
            groupHref: "",
            isVisible: true,
            sortOrder: 1,
            items: choice.activeChildren.map((child: any, sIdx: number) => ({
              label: String(child.name || child.slug || ""),
              href: resolveChildHref(child, parentBase),
              isVisible: true,
              sortOrder: sIdx + 1,
              badge: "",
              badgeColor: "",
              categorySlug: String(child.slug || ""),
            })),
          },
        ];

    if (importedGroups.length === 0) {
      toast.info("No active subcategories found to import.");
      return;
    }

    const existingHrefs = new Set(
      draftSlot.megaMenuGroups.flatMap((g) => g.items.map((it) => it.href.trim().toLowerCase()))
    );
    const dedupedGroups = importedGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => {
          const key = it.href.trim().toLowerCase();
          if (existingHrefs.has(key)) return false;
          existingHrefs.add(key);
          return true;
        }),
      }))
      .filter((g) => g.items.length > 0);

    if (dedupedGroups.length === 0) {
      toast.info("All subcategories are already added.");
      return;
    }

    const addedCount = dedupedGroups.reduce((sum, g) => sum + g.items.length, 0);
    setDraftSlot((prev) =>
      prev
        ? {
            ...prev,
            hasDropdown: true,
            megaMenuGroups: [...prev.megaMenuGroups, ...dedupedGroups],
          }
        : prev
    );
    toast.success(`Imported ${addedCount} submenu links!`);
  };

  const handleAddGroup = () => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      if (prev.megaMenuGroups.length >= 8) {
        toast.error("Maximum 8 submenu groups allowed per slot.");
        return prev;
      }
      return {
        ...prev,
        hasDropdown: true,
        megaMenuGroups: [
          ...prev.megaMenuGroups,
          {
            group: "",
            groupHref: "",
            isVisible: true,
            sortOrder: prev.megaMenuGroups.length + 1,
            items: [],
          },
        ],
      };
    });
  };

  const handleRemoveGroup = (gIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      const next = prev.megaMenuGroups.filter((_, i) => i !== gIdx);
      return {
        ...prev,
        hasDropdown: next.length > 0,
        megaMenuGroups: next.map((g, idx) => ({ ...g, sortOrder: idx + 1 })),
      };
    });
  };

  const handleMoveGroup = (gIdx: number, direction: -1 | 1) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      const target = gIdx + direction;
      if (target < 0 || target >= prev.megaMenuGroups.length) return prev;
      const next = [...prev.megaMenuGroups];
      const temp = next[gIdx];
      next[gIdx] = next[target];
      next[target] = temp;
      return {
        ...prev,
        megaMenuGroups: next.map((g, idx) => ({ ...g, sortOrder: idx + 1 })),
      };
    });
  };

  const handleUpdateGroup = (gIdx: number, patch: Partial<INavbarGroupConfig>) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, idx) =>
          idx === gIdx ? { ...g, ...patch } : g
        ),
      };
    });
  };

  const handleAddSubItem = (gIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, idx) => {
          if (idx !== gIdx) return g;
          if (g.items.length >= 60) {
            toast.error("Maximum 60 links per submenu group.");
            return g;
          }
          return {
            ...g,
            items: [
              ...g.items,
              {
                label: "",
                href: "",
                isVisible: true,
                sortOrder: g.items.length + 1,
                badge: "",
                badgeColor: "",
                categorySlug: "",
              },
            ],
          };
        }),
      };
    });
  };

  const handleUpdateSubItem = (
    gIdx: number,
    sIdx: number,
    patch: Partial<INavbarSubItemConfig>
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, idx) => {
          if (idx !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((item, i) =>
              i === sIdx ? { ...item, ...patch } : item
            ),
          };
        }),
      };
    });
  };

  const handleRemoveSubItem = (gIdx: number, sIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, idx) => {
          if (idx !== gIdx) return g;
          return {
            ...g,
            items: g.items
              .filter((_, i) => i !== sIdx)
              .map((it, i) => ({ ...it, sortOrder: i + 1 })),
          };
        }),
      };
    });
  };

  const handleMoveSubItem = (gIdx: number, sIdx: number, direction: -1 | 1) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, idx) => {
          if (idx !== gIdx) return g;
          const target = sIdx + direction;
          if (target < 0 || target >= g.items.length) return g;
          const nextItems = [...g.items];
          const temp = nextItems[sIdx];
          nextItems[sIdx] = nextItems[target];
          nextItems[target] = temp;
          return {
            ...g,
            items: nextItems.map((it, i) => ({ ...it, sortOrder: i + 1 })),
          };
        }),
      };
    });
  };

  const handleAddNestedGroup = (gIdx: number, sIdx: number) => {
    setExpandedNestedKey(`${gIdx}-${sIdx}`);
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              const current = Array.isArray(it.subGroups) ? it.subGroups : [];
              if (current.length >= 4) {
                toast.error("Maximum 4 nested groups allowed per link.");
                return it;
              }
              return {
                ...it,
                subGroups: [
                  ...current,
                  {
                    group: "",
                    groupHref: "",
                    isVisible: true,
                    sortOrder: current.length + 1,
                    items: [],
                  },
                ],
              };
            }),
          };
        }),
      };
    });
  };

  const handleUpdateNestedGroup = (
    gIdx: number,
    sIdx: number,
    ngIdx: number,
    patch: Partial<INavbarNestedGroupConfig>
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              const current = Array.isArray(it.subGroups) ? it.subGroups : [];
              return {
                ...it,
                subGroups: current.map((ng, ni) => (ni === ngIdx ? { ...ng, ...patch } : ng)),
              };
            }),
          };
        }),
      };
    });
  };

  const handleRemoveNestedGroup = (gIdx: number, sIdx: number, ngIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              const next = (it.subGroups || [])
                .filter((_, ni) => ni !== ngIdx)
                .map((ng, ni) => ({ ...ng, sortOrder: ni + 1 }));
              return { ...it, subGroups: next };
            }),
          };
        }),
      };
    });
  };

  const handleAddNestedItem = (gIdx: number, sIdx: number, ngIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              return {
                ...it,
                subGroups: (it.subGroups || []).map((ng, ni) => {
                  if (ni !== ngIdx) return ng;
                  if (ng.items.length >= 40) {
                    toast.error("Maximum 40 links per nested group.");
                    return ng;
                  }
                  return {
                    ...ng,
                    items: [
                      ...ng.items,
                      {
                        label: "",
                        href: "",
                        isVisible: true,
                        sortOrder: ng.items.length + 1,
                        badge: "",
                        badgeColor: "",
                        categorySlug: "",
                      },
                    ],
                  };
                }),
              };
            }),
          };
        }),
      };
    });
  };

  const handleUpdateNestedItem = (
    gIdx: number,
    sIdx: number,
    ngIdx: number,
    lIdx: number,
    patch: Partial<INavbarSubItemConfig>
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              return {
                ...it,
                subGroups: (it.subGroups || []).map((ng, ni) => {
                  if (ni !== ngIdx) return ng;
                  return {
                    ...ng,
                    items: ng.items.map((leaf, li) =>
                      li === lIdx ? { ...leaf, ...patch } : leaf
                    ),
                  };
                }),
              };
            }),
          };
        }),
      };
    });
  };

  const handleRemoveNestedItem = (
    gIdx: number,
    sIdx: number,
    ngIdx: number,
    lIdx: number
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              return {
                ...it,
                subGroups: (it.subGroups || []).map((ng, ni) => {
                  if (ni !== ngIdx) return ng;
                  return {
                    ...ng,
                    items: ng.items
                      .filter((_, li) => li !== lIdx)
                      .map((leaf, li) => ({ ...leaf, sortOrder: li + 1 })),
                  };
                }),
              };
            }),
          };
        }),
      };
    });
  };

  const handleMoveNestedItem = (
    gIdx: number,
    sIdx: number,
    ngIdx: number,
    lIdx: number,
    direction: -1 | 1
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            items: g.items.map((it, si) => {
              if (si !== sIdx) return it;
              return {
                ...it,
                subGroups: (it.subGroups || []).map((ng, ni) => {
                  if (ni !== ngIdx) return ng;
                  const target = lIdx + direction;
                  if (target < 0 || target >= ng.items.length) return ng;
                  const nextItems = [...ng.items];
                  const temp = nextItems[lIdx];
                  nextItems[lIdx] = nextItems[target];
                  nextItems[target] = temp;
                  return {
                    ...ng,
                    items: nextItems.map((leaf, li) => ({ ...leaf, sortOrder: li + 1 })),
                  };
                }),
              };
            }),
          };
        }),
      };
    });
  };

  const handleAddGroupNestedGroup = (gIdx: number) => {
    setExpandedNestedKey(`group-${gIdx}`);
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          const current = Array.isArray(g.subGroups) ? g.subGroups : [];
          if (current.length >= 4) {
            toast.error("Maximum 4 nested groups allowed per column.");
            return g;
          }
          return {
            ...g,
            subGroups: [
              ...current,
              {
                group: "",
                groupHref: "",
                isVisible: true,
                sortOrder: current.length + 1,
                items: [],
              },
            ],
          };
        }),
      };
    });
  };

  const handleUpdateGroupNestedGroup = (
    gIdx: number,
    ngIdx: number,
    patch: Partial<INavbarNestedGroupConfig>
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          const current = Array.isArray(g.subGroups) ? g.subGroups : [];
          return {
            ...g,
            subGroups: current.map((ng, ni) => (ni === ngIdx ? { ...ng, ...patch } : ng)),
          };
        }),
      };
    });
  };

  const handleRemoveGroupNestedGroup = (gIdx: number, ngIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          const next = (g.subGroups || [])
            .filter((_, ni) => ni !== ngIdx)
            .map((ng, ni) => ({ ...ng, sortOrder: ni + 1 }));
          return { ...g, subGroups: next };
        }),
      };
    });
  };

  const handleAddGroupNestedItem = (gIdx: number, ngIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            subGroups: (g.subGroups || []).map((ng, ni) => {
              if (ni !== ngIdx) return ng;
              if (ng.items.length >= 40) {
                toast.error("Maximum 40 links per nested group.");
                return ng;
              }
              return {
                ...ng,
                items: [
                  ...ng.items,
                  {
                    label: "",
                    href: "",
                    isVisible: true,
                    sortOrder: ng.items.length + 1,
                    badge: "",
                    badgeColor: "",
                    categorySlug: "",
                  },
                ],
              };
            }),
          };
        }),
      };
    });
  };

  const handleUpdateGroupNestedItem = (
    gIdx: number,
    ngIdx: number,
    lIdx: number,
    patch: Partial<INavbarSubItemConfig>
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            subGroups: (g.subGroups || []).map((ng, ni) => {
              if (ni !== ngIdx) return ng;
              return {
                ...ng,
                items: ng.items.map((leaf, li) =>
                  li === lIdx ? { ...leaf, ...patch } : leaf
                ),
              };
            }),
          };
        }),
      };
    });
  };

  const handleRemoveGroupNestedItem = (gIdx: number, ngIdx: number, lIdx: number) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            subGroups: (g.subGroups || []).map((ng, ni) => {
              if (ni !== ngIdx) return ng;
              return {
                ...ng,
                items: ng.items
                  .filter((_, li) => li !== lIdx)
                  .map((leaf, li) => ({ ...leaf, sortOrder: li + 1 })),
              };
            }),
          };
        }),
      };
    });
  };

  const handleMoveGroupNestedItem = (
    gIdx: number,
    ngIdx: number,
    lIdx: number,
    direction: -1 | 1
  ) => {
    setDraftSlot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        megaMenuGroups: prev.megaMenuGroups.map((g, gi) => {
          if (gi !== gIdx) return g;
          return {
            ...g,
            subGroups: (g.subGroups || []).map((ng, ni) => {
              if (ni !== ngIdx) return ng;
              const target = lIdx + direction;
              if (target < 0 || target >= ng.items.length) return ng;
              const nextItems = [...ng.items];
              const temp = nextItems[lIdx];
              nextItems[lIdx] = nextItems[target];
              nextItems[target] = temp;
              return {
                ...ng,
                items: nextItems.map((leaf, li) => ({ ...leaf, sortOrder: li + 1 })),
              };
            }),
          };
        }),
      };
    });
  };

  const validateAndCleanNestedGroups = (
    rawSubGroups: INavbarNestedGroupConfig[] | undefined,
    contextLabel: string
  ): INavbarNestedGroupConfig[] | null => {
    const cleanedNestedGroups: INavbarNestedGroupConfig[] = [];
    const list = Array.isArray(rawSubGroups) ? rawSubGroups : [];
    for (let ngIdx = 0; ngIdx < list.length; ngIdx += 1) {
      const ng = list[ngIdx];
      const cleanNgHref = ng.groupHref ? normalizeInternalPath(ng.groupHref) : "";
      if (cleanNgHref && !isValidInternalPath(cleanNgHref)) {
        toast.error(`${contextLabel}, Nested #${ngIdx + 1}: Heading URL must start with /.`);
        return null;
      }
      const cleanedLeafItems: INavbarSubItemConfig[] = [];
      for (let lIdx = 0; lIdx < ng.items.length; lIdx += 1) {
        const leaf = ng.items[lIdx];
        const lLabel = String(leaf.label || "").trim();
        const lHref = normalizeInternalPath(leaf.href);
        if (!lLabel) {
          toast.error(`${contextLabel}, Nested #${ngIdx + 1}, Link #${lIdx + 1}: label is required.`);
          return null;
        }
        if (!isValidInternalPath(lHref)) {
          toast.error(`${contextLabel}, Nested #${ngIdx + 1}, Link #${lIdx + 1}: URL must start with /.`);
          return null;
        }
        cleanedLeafItems.push({
          label: lLabel,
          href: lHref,
          isVisible: leaf.isVisible !== false,
          sortOrder: lIdx + 1,
          badge: leaf.badge?.trim() || "",
          badgeColor: leaf.badgeColor?.trim() || "",
          categorySlug: leaf.categorySlug?.trim() || "",
        });
      }
      cleanedNestedGroups.push({
        group: String(ng.group || "").trim(),
        groupHref: cleanNgHref,
        isVisible: ng.isVisible !== false,
        sortOrder: ngIdx + 1,
        items: cleanedLeafItems,
      });
    }
    return cleanedNestedGroups;
  };

  const handleResetDefaultSubmenu = async (slot: EditableSlot) => {
    const nextSlots = sortAndReindexSlots(
      slots.map((s) =>
        s.id === slot.id
          ? {
              ...s,
              hasCustomSubmenu: false,
              megaMenuGroups: [],
              hasDropdown: Boolean(
                DEFAULT_NAV_ITEMS.find((d) => d.id.toLowerCase() === s.id.toLowerCase())?.hasDropdown
              ),
            }
          : s
      )
    );
    const ok = await persistNavbarConfig(nextSlots, {
      successMessage: `"${slot.label}" submenu reset to defaults and published!`,
    });
    if (ok) {
      setIsModalOpen(false);
      setDraftSlot(null);
      setEditingSlotId(null);
      setExpandedNestedKey(null);
    }
  };

  const handleCommitDraftSlot = async () => {
    if (!draftSlot) return;

    const label = draftSlot.label.trim();
    const href = normalizeInternalPath(draftSlot.href);
    if (!label) {
      toast.error("Please enter a Menu Label for this slot.");
      return;
    }
    if (!isValidInternalPath(href)) {
      toast.error("URL must be an internal path starting with / (e.g. /riding-gear-for-women).");
      return;
    }

    const cleanedGroups: INavbarGroupConfig[] = [];
    for (let gIdx = 0; gIdx < draftSlot.megaMenuGroups.length; gIdx += 1) {
      const grp = draftSlot.megaMenuGroups[gIdx];
      const cleanGroupHref = grp.groupHref ? normalizeInternalPath(grp.groupHref) : "";
      if (cleanGroupHref && !isValidInternalPath(cleanGroupHref)) {
        toast.error(`Group #${gIdx + 1} Heading URL must start with /`);
        return;
      }

      const cleanedGroupNestedGroups = validateAndCleanNestedGroups(
        grp.subGroups,
        `Group #${gIdx + 1}${grp.group.trim() ? ` "${grp.group.trim()}"` : ""}`
      );
      if (cleanedGroupNestedGroups === null) return;

      const cleanedItems: INavbarSubItemConfig[] = [];
      for (let sIdx = 0; sIdx < grp.items.length; sIdx += 1) {
        const sub = grp.items[sIdx];
        const sLabel = String(sub.label || "").trim();
        const sHref = normalizeInternalPath(sub.href);
        if (!sLabel) {
          toast.error(`Group #${gIdx + 1}, Link #${sIdx + 1}: label is required.`);
          return;
        }
        if (!isValidInternalPath(sHref)) {
          toast.error(`Group #${gIdx + 1}, Link #${sIdx + 1}: URL must start with /.`);
          return;
        }

        const cleanedNestedGroups = validateAndCleanNestedGroups(
          sub.subGroups,
          `Group #${gIdx + 1}, "${sLabel}"`
        );
        if (cleanedNestedGroups === null) return;

        cleanedItems.push({
          label: sLabel,
          href: sHref,
          isVisible: sub.isVisible !== false,
          sortOrder: sIdx + 1,
          badge: sub.badge?.trim() || "",
          badgeColor: sub.badgeColor?.trim() || "",
          categorySlug: sub.categorySlug?.trim() || "",
          subGroups: cleanedNestedGroups.length > 0 ? cleanedNestedGroups : undefined,
        });
      }

      cleanedGroups.push({
        group: grp.group.trim(),
        groupHref: cleanGroupHref,
        isVisible: grp.isVisible !== false,
        sortOrder: gIdx + 1,
        subGroups: cleanedGroupNestedGroups.length > 0 ? cleanedGroupNestedGroups : undefined,
        items: cleanedItems,
      });
    }

    const existingOtherIds = new Set(
      slots
        .filter((s) => s.id !== editingSlotId)
        .map((s) => s.id.toLowerCase())
    );
    const isEditingDefault = Boolean(editingSlotId && !draftSlot.isCustom);
    const finalId = editingSlotId
      ? editingSlotId
      : buildUniqueCustomSlotId(draftSlot.categorySlug || label, existingOtherIds);

    const committed: EditableSlot = isEditingDefault
      ? {
          ...draftSlot,
          id: finalId,
          isCustom: false,
          hasCustomSubmenu: cleanedGroups.length > 0,
          hasDropdown: cleanedGroups.some(groupHasContent),
          megaMenuGroups: cleanedGroups,
        }
      : {
          ...draftSlot,
          id: finalId,
          isCustom: true,
          label,
          href,
          hasDropdown: cleanedGroups.some(groupHasContent),
          megaMenuGroups: cleanedGroups,
        };

    const nextSlots = sortAndReindexSlots(
      editingSlotId
        ? slots.map((s) => (s.id === editingSlotId ? committed : s))
        : [...slots, committed]
    );

    const ok = await persistNavbarConfig(nextSlots, {
      successMessage: editingSlotId
        ? `"${label}" updated and published to the storefront!`
        : `"${label}" added and published to the storefront!`,
    });

    if (ok) {
      setIsModalOpen(false);
      setDraftSlot(null);
      setEditingSlotId(null);
      setExpandedNestedKey(null);
    }
  };

  const handleDeleteCustomSlot = (slot: EditableSlot) => {
    askConfirm({
      title: "Delete Custom Navbar Slot",
      message: `Remove "${slot.label}" from the storefront navbar immediately? The underlying category in your database will NOT be deleted.`,
      confirmLabel: "Remove & Publish",
      onConfirm: async () => {
        const nextSlots = sortAndReindexSlots(slots.filter((s) => s.id !== slot.id));
        await persistNavbarConfig(nextSlots, {
          successMessage: `"${slot.label}" removed from the storefront navbar!`,
        });
      },
    });
  };

  const handleResetDefaults = () => {
    askConfirm({
      title: "Reset Navbar to Defaults",
      message:
        "Reset all menu order and visibility back to the original 9 Store4Riders items and remove custom slots immediately?",
      confirmLabel: "Reset & Publish",
      onConfirm: async () => {
        await persistNavbarConfig(buildDefaultSlots(), {
          successMessage: "Navbar reset to defaults and published!",
        });
      },
    });
  };

  const persistNavbarConfig = async (
    normalizedSlots: EditableSlot[],
    options?: { successMessage?: string }
  ): Promise<boolean> => {
    setSaving(true);
    try {
      const serializeNestedGroups = (subGroups?: INavbarNestedGroupConfig[]) =>
        Array.isArray(subGroups) && subGroups.length > 0
          ? {
              subGroups: subGroups.map((ng, ngIdx) => ({
                group: String(ng.group || "").trim(),
                groupHref: ng.groupHref ? normalizeInternalPath(ng.groupHref) : "",
                isVisible: ng.isVisible !== false,
                sortOrder: ngIdx + 1,
                items: ng.items.map((leaf, lIdx) => ({
                  label: String(leaf.label || "").trim(),
                  href: normalizeInternalPath(leaf.href),
                  isVisible: leaf.isVisible !== false,
                  sortOrder: lIdx + 1,
                  badge: leaf.badge?.trim() || "",
                  badgeColor: leaf.badgeColor?.trim() || "",
                  categorySlug: leaf.categorySlug || "",
                })),
              })),
            }
          : {};

      const serializeGroups = (groups: INavbarGroupConfig[]) =>
        groups.map((g, gIdx) => ({
          group: g.group.trim(),
          groupHref: g.groupHref ? normalizeInternalPath(g.groupHref) : "",
          isVisible: g.isVisible !== false,
          sortOrder: gIdx + 1,
          ...serializeNestedGroups(g.subGroups),
          items: g.items.map((sub, sIdx) => ({
            label: sub.label.trim(),
            href: normalizeInternalPath(sub.href),
            isVisible: sub.isVisible !== false,
            sortOrder: sIdx + 1,
            badge: sub.badge?.trim() || "",
            badgeColor: sub.badgeColor?.trim() || "",
            categorySlug: sub.categorySlug || "",
            ...serializeNestedGroups(sub.subGroups),
          })),
        }));

      const payloadItems: INavbarSlotConfig[] = normalizedSlots.map((s, idx) => {
        if (!s.isCustom) {
          if (s.hasCustomSubmenu && s.megaMenuGroups.length > 0) {
            return {
              id: s.id,
              isVisible: s.isVisible,
              sortOrder: idx + 1,
              isCustom: false,
              hasDropdown: s.megaMenuGroups.some(groupHasContent),
              megaMenuGroups: serializeGroups(s.megaMenuGroups),
            };
          }
          return {
            id: s.id,
            isVisible: s.isVisible,
            sortOrder: idx + 1,
            isCustom: false,
          };
        }
        return {
          id: s.id,
          isVisible: s.isVisible,
          sortOrder: idx + 1,
          isCustom: true,
          label: s.label.trim(),
          href: normalizeInternalPath(s.href),
          categorySlug: s.categorySlug || "",
          categoryId: s.categoryId || "",
          hasDropdown: s.megaMenuGroups.some(groupHasContent),
          megaMenuGroups: serializeGroups(s.megaMenuGroups),
        };
      });

      await apiClient.put("/admin/settings", {
        navbarConfig: { items: payloadItems },
      });
      setSlots(normalizedSlots);
      setIsDirty(false);
      await queryClient.invalidateQueries({ queryKey: ["publicSettings"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      revalidateStorefrontPaths(["/"]);
      toast.success(options?.successMessage || "Navbar navigation saved and published!");
      return true;
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          err?.message ||
          "Failed to save navbar settings"
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    const normalized = sortAndReindexSlots(slots);
    const anyVisible = normalized.some((s) => s.isVisible);
    if (!anyVisible) {
      askConfirm({
        title: "Hide All Navbar Items?",
        message:
          "Every menu item is currently hidden. Your storefront top bar will have no links. Are you sure?",
        confirmLabel: "Save Anyway",
        onConfirm: () => {
          void persistNavbarConfig(normalized);
        },
      });
      return;
    }
    void persistNavbarConfig(normalized);
  };

  const selectedChoice = selectedCategoryKey
    ? categoryChoiceMap.get(selectedCategoryKey)
    : undefined;

  const renderNestedSectionEditor = (params: {
    nestedKey: string;
    keyPrefix: string;
    nestedGroups: INavbarNestedGroupConfig[];
    ownerLabel: string;
    toggleAriaLabel?: string;
    buttonLabelWhenEmpty: string;
    onAddSection: () => void;
    onUpdateSection: (ngIdx: number, patch: Partial<INavbarNestedGroupConfig>) => void;
    onRemoveSection: (ngIdx: number) => void;
    onAddItem: (ngIdx: number) => void;
    onUpdateItem: (ngIdx: number, lIdx: number, patch: Partial<INavbarSubItemConfig>) => void;
    onRemoveItem: (ngIdx: number, lIdx: number) => void;
    onMoveItem: (ngIdx: number, lIdx: number, dir: -1 | 1) => void;
  }) => {
    const {
      nestedKey,
      keyPrefix,
      nestedGroups,
      ownerLabel,
      toggleAriaLabel,
      buttonLabelWhenEmpty,
      onAddSection,
      onUpdateSection,
      onRemoveSection,
      onAddItem,
      onUpdateItem,
      onRemoveItem,
      onMoveItem,
    } = params;
    const nestedLinkCount = nestedGroups.reduce((sum, ng) => sum + ng.items.length, 0);
    const isExpanded = expandedNestedKey === nestedKey;

    return (
      <div className="pt-2 border-t border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-label={toggleAriaLabel}
            aria-expanded={isExpanded}
            onClick={() => setExpandedNestedKey(isExpanded ? null : nestedKey)}
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-1 rounded-md border transition-colors cursor-pointer ${
              nestedGroups.length > 0
                ? "bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100"
                : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
            }`}
          >
            {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            <span>
              {nestedGroups.length > 0
                ? `Nested Menu (${nestedGroups.length} section${nestedGroups.length > 1 ? "s" : ""} · ${nestedLinkCount} links)`
                : buttonLabelWhenEmpty}
            </span>
          </button>
          {isExpanded && (
            <button
              type="button"
              onClick={onAddSection}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Add Nested Section
            </button>
          )}
        </div>

        {isExpanded && (
          <div className="mt-2.5 ml-2 pl-3 border-l-2 border-indigo-200 space-y-2.5">
            {nestedGroups.length === 0 ? (
              <div className="text-[11px] text-slate-400 py-1">
                No nested section yet. Click &ldquo;Add Nested Section&rdquo; to show sub-options inside &ldquo;{ownerLabel}&rdquo;.
              </div>
            ) : (
              nestedGroups.map((ng, ngIdx) => (
                <div
                  key={`${keyPrefix}-ng-${ngIdx}`}
                  className="p-2.5 bg-indigo-50/40 border border-indigo-100 rounded-lg space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                      Nested Section #{ngIdx + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateSection(ngIdx, { isVisible: ng.isVisible === false })}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                          ng.isVisible !== false
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}
                      >
                        {ng.isVisible !== false ? "Show" : "Hide"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveSection(ngIdx)}
                        className="p-0.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Delete nested section"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600">
                        Section Heading
                      </label>
                      <Input
                        value={ng.group}
                        onChange={(e) => onUpdateSection(ngIdx, { group: e.target.value })}
                        placeholder="e.g. Shop by Budget"
                        className="text-xs bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600">
                        Heading URL (Optional)
                      </label>
                      <Input
                        value={ng.groupHref || ""}
                        onChange={(e) => onUpdateSection(ngIdx, { groupHref: e.target.value })}
                        placeholder="e.g. /riding-gear/riding-pants"
                        className="text-xs bg-white font-mono"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {ng.items.map((leaf, lIdx) => (
                      <div
                        key={`${keyPrefix}-leaf-${ngIdx}-${lIdx}`}
                        className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-500">
                            Sub-link #{lIdx + 1}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onMoveItem(ngIdx, lIdx, -1)}
                              disabled={lIdx === 0}
                              className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                              title="Move up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onMoveItem(ngIdx, lIdx, 1)}
                              disabled={lIdx === ng.items.length - 1}
                              className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                              title="Move down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateItem(ngIdx, lIdx, { isVisible: leaf.isVisible === false })
                              }
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${
                                leaf.isVisible !== false
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-500 border-slate-200"
                              }`}
                            >
                              {leaf.isVisible !== false ? "Show" : "Hide"}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveItem(ngIdx, lIdx)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              title="Delete sub-link"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                          <div className="md:col-span-5 space-y-1">
                            <label className="text-[11px] font-medium text-slate-500">
                              Display Label *
                            </label>
                            <Input
                              value={leaf.label}
                              onChange={(e) => onUpdateItem(ngIdx, lIdx, { label: e.target.value })}
                              placeholder="e.g. Riding Pants Below Rs.7000"
                              className="text-xs"
                            />
                          </div>
                          <div className="md:col-span-7 space-y-1">
                            <label className="text-[11px] font-medium text-slate-500">
                              URL Path *
                            </label>
                            <Input
                              value={leaf.href}
                              onChange={(e) => onUpdateItem(ngIdx, lIdx, { href: e.target.value })}
                              placeholder="/category/subcategory/..."
                              className="text-xs font-mono"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-500">
                            Quick-Pick Category from Database (Auto-fills Label &amp; URL)
                          </label>
                          <SearchableSelect
                            options={categorySelectOptions}
                            value={leaf.categorySlug || ""}
                            onChange={(val) => {
                              const choice = categoryChoiceMap.get(val);
                              if (choice) {
                                onUpdateItem(ngIdx, lIdx, {
                                  label: choice.name,
                                  href: choice.href,
                                  categorySlug: choice.slug,
                                });
                              } else {
                                onUpdateItem(ngIdx, lIdx, { categorySlug: "" });
                              }
                            }}
                            placeholder="Pick category from database..."
                            className="w-full text-xs"
                          />
                        </div>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => onAddItem(ngIdx)}
                      className="w-full py-1 border border-dashed border-indigo-300 rounded-md text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Add Nested Link
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Loading navbar configuration...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Compass className="w-5 h-5 text-brand" />
            <span>Storefront Navbar Slots</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Show or hide top-level slots, change display order using numbers or arrows, and add existing DB categories with submenus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleResetDefaults}
            disabled={saving}
            className="text-xs flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={openAddCustomModal}
            disabled={saving}
            className="text-xs flex items-center gap-1.5 border-brand/40 text-brand hover:bg-brand/5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Category Slot</span>
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="text-xs flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? "Saving..." : "Save Navbar"}</span>
          </Button>
        </div>
      </div>

      {/* Unsaved Changes Banner */}
      {isDirty && (
        <div className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            You have unsaved slot order changes. Click &ldquo;Save Navbar&rdquo; to publish them to the storefront.
          </span>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="text-xs py-1 px-3"
          >
            {saving ? "Saving..." : "Save Now"}
          </Button>
        </div>
      )}

      {/* Live Preview Strip */}
      <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Live Desktop Order Preview ({visibleSlots.length} visible)
          </span>
          {visibleSlots.length > 9 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-3 h-3" />
              More than 9 visible slots may feel tight on 1024px–1280px screens
            </span>
          )}
        </div>
        <div className="bg-[#161616] px-4 py-3 flex items-center gap-2 overflow-x-auto scrollbar-thin">
          <span className="text-[11px] font-black text-white/60 uppercase tracking-wider shrink-0 pr-2 border-r border-white/15">
            Logo
          </span>
          {visibleSlots.length === 0 ? (
            <span className="text-xs text-red-400 font-medium">
              No visible items — top bar will be empty
            </span>
          ) : (
            visibleSlots.map((slot, idx) => (
              <span
                key={slot.id}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 ${
                  slot.isCustom
                    ? "bg-brand/25 text-white border border-brand/50"
                    : "bg-white/10 text-white/90"
                }`}
              >
                <span className="text-white/45 mr-1 font-mono">{idx + 1}.</span>
                {slot.label}
              </span>
            ))
          )}
        </div>
      </div>

      {/* Slots Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <div className="col-span-3 sm:col-span-2">Order</div>
          <div className="col-span-5 sm:col-span-5">Menu Slot</div>
          <div className="col-span-2 sm:col-span-2 text-center">Status</div>
          <div className="col-span-2 sm:col-span-3 text-right">Actions</div>
        </div>

        <div className="divide-y divide-slate-100">
          {slots.map((slot, index) => {
            const isHiddenInCategories =
              !slot.isCustom && hiddenDefaultIds.has(slot.id);
            const totalSubLinks = slot.megaMenuGroups.reduce((sum, g) => {
              const direct = g.items.filter((i) => i.isVisible !== false).length;
              const groupNested = (g.subGroups || [])
                .filter((ng) => ng.isVisible !== false)
                .reduce((ns, ng) => ns + ng.items.filter((i) => i.isVisible !== false).length, 0);
              const itemNested = g.items
                .filter((i) => i.isVisible !== false)
                .reduce(
                  (isum, i) =>
                    isum +
                    (i.subGroups || [])
                      .filter((ng) => ng.isVisible !== false)
                      .reduce((ns, ng) => ns + ng.items.filter((l) => l.isVisible !== false).length, 0),
                  0
                );
              return sum + direct + groupNested + itemNested;
            }, 0);

            return (
              <div
                key={slot.id}
                className={`grid grid-cols-12 gap-3 px-4 py-3 items-center transition-colors ${
                  slot.isVisible ? "bg-white" : "bg-slate-50/70 opacity-75"
                }`}
              >
                {/* Order Input + Up/Down */}
                <div className="col-span-3 sm:col-span-2 flex items-center gap-1.5">
                  <input
                    type="number"
                    value={slot.sortOrder}
                    onChange={(e) => handleOrderChange(slot.id, e.target.value)}
                    onBlur={handleApplySort}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.currentTarget.blur();
                      }
                    }}
                    aria-label={`Order for ${slot.label}`}
                    className="w-14 px-2 py-1 text-xs font-mono font-bold text-center border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => handleMoveSlot(index, -1)}
                      disabled={index === 0}
                      className="p-0.5 text-slate-400 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                      title="Move up"
                      aria-label={`Move ${slot.label} up`}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveSlot(index, 1)}
                      disabled={index === slots.length - 1}
                      className="p-0.5 text-slate-400 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                      title="Move down"
                      aria-label={`Move ${slot.label} down`}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Slot Label & Info */}
                <div className="col-span-5 sm:col-span-5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 truncate">
                      {slot.label}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase ${
                        slot.isCustom
                          ? "bg-indigo-100 text-indigo-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {slot.isCustom ? "Custom" : "Default"}
                    </span>
                    {!slot.isCustom && slot.hasCustomSubmenu && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Custom menu · {totalSubLinks} links
                      </span>
                    )}
                    {slot.isCustom && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {totalSubLinks > 0
                          ? `${slot.megaMenuGroups.length} group · ${totalSubLinks} links`
                          : "Direct link"}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="text-[11px] font-mono text-slate-500 truncate">
                      {slot.href}
                    </span>
                    {isHiddenInCategories && (
                      <Link
                        href="/admin/categories"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded hover:bg-amber-100"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        Hidden in Categories
                      </Link>
                    )}
                  </div>
                </div>

                {/* Show / Hide Toggle (auto-saves immediately, matching Admin Categories) */}
                <div className="col-span-2 sm:col-span-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => void handleToggleVisible(slot.id)}
                    disabled={saving || togglingSlotId === slot.id}
                    aria-label={`${slot.isVisible ? "Hide" : "Show"} ${slot.label}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
                      slot.isVisible
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                        : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                    }`}
                  >
                    {togglingSlotId === slot.id ? (
                      <span className="text-[11px]">Saving...</span>
                    ) : slot.isVisible ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Visible</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Hidden</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Actions */}
                <div className="col-span-2 sm:col-span-3 flex items-center justify-end gap-1.5">
                  {slot.isCustom ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditSlotModal(slot)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                        title="Edit slot and submenu"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Edit Submenu</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomSlot(slot)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        title="Remove custom slot"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : slot.id === "shop-by-brand" ? (
                    <Link
                      href="/admin/brands"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-brand px-2 py-1 rounded hover:bg-slate-100 transition-colors"
                    >
                      <span className="hidden sm:inline">Manage Brands</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditSlotModal(slot)}
                        aria-label={`Edit ${slot.label} menu`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                        title={`Edit ${slot.label} submenu & nested menus`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Edit Menu</span>
                      </button>
                      <Link
                        href="/admin/categories"
                        className="p-1.5 text-slate-400 hover:text-brand rounded-lg hover:bg-slate-100 transition-colors"
                        title="Open Categories Manager"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add / Edit Custom or Default Slot Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setDraftSlot(null);
          setEditingSlotId(null);
        }}
        maxWidth="max-w-5xl"
        title={
          editingSlotId
            ? `Edit Navbar Slot: ${draftSlot?.label || ""}`
            : "Add Custom Category Slot to Navbar"
        }
      >
        {draftSlot && (
          <div className="space-y-5">
            {editingSlotId && !draftSlot.isCustom ? (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                    <span>Editing Default Menu: {draftSlot.label}</span>
                    <span className="text-[10px] font-mono font-normal text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                      {draftSlot.href}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Edit columns, links, or click &ldquo;Nested Menu&rdquo; on any column heading (e.g. Riding Pants) or link (e.g. Full Face Helmets) to manage sections like Shop by Budget.
                  </p>
                </div>
                {draftSlot.hasCustomSubmenu && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void handleResetDefaultSubmenu(draftSlot)}
                    className="text-[11px] py-1.5 px-2.5 border-amber-300 text-amber-800 hover:bg-amber-50 shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 mr-1 inline" />
                    Reset Menu to Default
                  </Button>
                )}
              </div>
            ) : (
              <>
                {/* Existing DB Category Picker */}
                <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                        <FolderPlus className="w-4 h-4 text-indigo-600" />
                        Pick an Existing Category from Database (Optional)
                      </label>
                      <p className="text-[11px] text-indigo-800/80 mt-0.5">
                        Shows all menu &amp; unmapped/legacy categories. Auto-fills name and URL without creating duplicates.
                      </p>
                    </div>
                    {selectedChoice && selectedChoice.activeChildren.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleImportChildrenIntoDraft}
                        className="text-[11px] py-1.5 px-2.5 bg-white border-indigo-300 text-indigo-700 hover:bg-indigo-100 shrink-0"
                      >
                        + Import Subcategories ({selectedChoice.activeChildren.length})
                      </Button>
                    )}
                  </div>
                  <SearchableSelect
                    options={categorySelectOptions}
                    value={selectedCategoryKey}
                    onChange={handlePickCategoryForDraft}
                    placeholder="Search existing categories..."
                    className="w-full text-xs"
                  />
                </div>

                {/* Label & URL */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">
                      Menu Label *
                    </label>
                    <Input
                      value={draftSlot.label}
                      onChange={(e) =>
                        setDraftSlot((prev) =>
                          prev ? { ...prev, label: e.target.value } : prev
                        )
                      }
                      placeholder="e.g. Women Gear"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">
                      Internal URL Path *
                    </label>
                    <Input
                      value={draftSlot.href}
                      onChange={(e) =>
                        setDraftSlot((prev) =>
                          prev ? { ...prev, href: e.target.value } : prev
                        )
                      }
                      placeholder="e.g. /riding-gear-for-women"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Submenu Groups Builder */}
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-brand" />
                    Submenu Groups &amp; Links ({draftSlot.megaMenuGroups.length})
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Leave Group Heading empty for a simple single-column dropdown list.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleAddGroup}
                  className="text-xs py-1.5 px-2.5 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Group
                </Button>
              </div>

              {draftSlot.megaMenuGroups.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl bg-slate-50">
                  No submenu yet. Clicking this slot will link directly to{" "}
                  <code className="font-mono text-slate-600">{draftSlot.href || "/your-slug"}</code>.
                </div>
              ) : (
                <div className="space-y-3">
                  {draftSlot.megaMenuGroups.map((group, gIdx) => (
                    <div
                      key={`grp-${gIdx}`}
                      className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded">
                            Group #{gIdx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleMoveGroup(gIdx, -1)}
                            disabled={gIdx === 0}
                            className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                            title="Move group up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveGroup(gIdx, 1)}
                            disabled={gIdx === draftSlot.megaMenuGroups.length - 1}
                            className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                            title="Move group down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateGroup(gIdx, {
                                isVisible: group.isVisible === false,
                              })
                            }
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${
                              group.isVisible !== false
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-slate-200 text-slate-600 border-slate-300"
                            }`}
                          >
                            {group.isVisible !== false ? "Visible" : "Hidden"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveGroup(gIdx)}
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            title="Delete group"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-600">
                            Section Heading (e.g. Types, Apparel)
                          </label>
                          <Input
                            value={group.group}
                            onChange={(e) =>
                              handleUpdateGroup(gIdx, { group: e.target.value })
                            }
                            placeholder="e.g. Types (leave empty to hide heading)"
                            className="text-xs bg-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-600">
                            Heading Link URL (Optional)
                          </label>
                          <Input
                            value={group.groupHref || ""}
                            onChange={(e) =>
                              handleUpdateGroup(gIdx, { groupHref: e.target.value })
                            }
                            placeholder="e.g. /merchandise"
                            className="text-xs bg-white"
                          />
                        </div>
                      </div>

                      {/* Group-level Nested Menu Editor (e.g. Riding Pants -> Shop by Budget) */}
                      <div className="bg-white/80 border border-slate-200/80 rounded-lg px-2.5 pb-2">
                        {renderNestedSectionEditor({
                          nestedKey: `group-${gIdx}`,
                          keyPrefix: `grp-${gIdx}`,
                          nestedGroups: Array.isArray(group.subGroups) ? group.subGroups : [],
                          ownerLabel: group.group.trim() || `Group #${gIdx + 1}`,
                          toggleAriaLabel: `Group ${group.group.trim() || `#${gIdx + 1}`} nested menu`,
                          buttonLabelWhenEmpty: "Nested Menu on this heading (e.g. Shop by Budget)",
                          onAddSection: () => handleAddGroupNestedGroup(gIdx),
                          onUpdateSection: (ngIdx, patch) =>
                            handleUpdateGroupNestedGroup(gIdx, ngIdx, patch),
                          onRemoveSection: (ngIdx) => handleRemoveGroupNestedGroup(gIdx, ngIdx),
                          onAddItem: (ngIdx) => handleAddGroupNestedItem(gIdx, ngIdx),
                          onUpdateItem: (ngIdx, lIdx, patch) =>
                            handleUpdateGroupNestedItem(gIdx, ngIdx, lIdx, patch),
                          onRemoveItem: (ngIdx, lIdx) =>
                            handleRemoveGroupNestedItem(gIdx, ngIdx, lIdx),
                          onMoveItem: (ngIdx, lIdx, dir) =>
                            handleMoveGroupNestedItem(gIdx, ngIdx, lIdx, dir),
                        })}
                      </div>

                      {/* Submenu Items inside Group */}
                      <div className="space-y-2">
                        {group.items.map((sub, sIdx) => (
                          <div
                            key={`sub-${gIdx}-${sIdx}`}
                            className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] font-bold text-slate-400 uppercase">
                                Link #{sIdx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleMoveSubItem(gIdx, sIdx, -1)}
                                  disabled={sIdx === 0}
                                  className="p-0.5 text-slate-400 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                                  title="Move link up"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveSubItem(gIdx, sIdx, 1)}
                                  disabled={sIdx === group.items.length - 1}
                                  className="p-0.5 text-slate-400 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                                  title="Move link down"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateSubItem(gIdx, sIdx, {
                                      isVisible: sub.isVisible === false,
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                                    sub.isVisible !== false
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : "bg-slate-100 text-slate-500 border-slate-200"
                                  }`}
                                >
                                  {sub.isVisible !== false ? "Show" : "Hide"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSubItem(gIdx, sIdx)}
                                  className="p-0.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                  title="Delete link"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <Input
                                value={sub.label}
                                onChange={(e) =>
                                  handleUpdateSubItem(gIdx, sIdx, {
                                    label: e.target.value,
                                  })
                                }
                                placeholder="Link Label *"
                                className="text-xs"
                              />
                              <Input
                                value={sub.href}
                                onChange={(e) =>
                                  handleUpdateSubItem(gIdx, sIdx, {
                                    href: e.target.value,
                                  })
                                }
                                placeholder="/category/subcategory *"
                                className="text-xs"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <SearchableSelect
                                options={categorySelectOptions}
                                value={sub.categorySlug || ""}
                                onChange={(val) => {
                                  const choice = categoryChoiceMap.get(val);
                                  if (choice) {
                                    handleUpdateSubItem(gIdx, sIdx, {
                                      label: choice.name,
                                      href: choice.href,
                                      categorySlug: choice.slug,
                                    });
                                  } else {
                                    handleUpdateSubItem(gIdx, sIdx, {
                                      categorySlug: "",
                                    });
                                  }
                                }}
                                placeholder="Quick-pick category..."
                                className="text-xs"
                              />
                              <Input
                                value={sub.badge || ""}
                                onChange={(e) =>
                                  handleUpdateSubItem(gIdx, sIdx, {
                                    badge: e.target.value,
                                  })
                                }
                                placeholder="Badge (e.g. NEW)"
                                className="text-xs"
                              />
                              <SearchableSelect
                                options={BADGE_COLOR_OPTIONS}
                                value={sub.badgeColor || ""}
                                onChange={(val) =>
                                  handleUpdateSubItem(gIdx, sIdx, {
                                    badgeColor: val,
                                  })
                                }
                                placeholder="Badge color"
                                className="text-xs"
                              />
                            </div>

                            {/* Nested 3rd-level Submenu Editor (e.g. Full Face Helmets -> Shop by Budget) */}
                            {renderNestedSectionEditor({
                              nestedKey: `${gIdx}-${sIdx}`,
                              keyPrefix: `sub-${gIdx}-${sIdx}`,
                              nestedGroups: Array.isArray(sub.subGroups) ? sub.subGroups : [],
                              ownerLabel: sub.label || "this item",
                              buttonLabelWhenEmpty: "Nested Menu (e.g. Shop by Budget)",
                              onAddSection: () => handleAddNestedGroup(gIdx, sIdx),
                              onUpdateSection: (ngIdx, patch) =>
                                handleUpdateNestedGroup(gIdx, sIdx, ngIdx, patch),
                              onRemoveSection: (ngIdx) =>
                                handleRemoveNestedGroup(gIdx, sIdx, ngIdx),
                              onAddItem: (ngIdx) => handleAddNestedItem(gIdx, sIdx, ngIdx),
                              onUpdateItem: (ngIdx, lIdx, patch) =>
                                handleUpdateNestedItem(gIdx, sIdx, ngIdx, lIdx, patch),
                              onRemoveItem: (ngIdx, lIdx) =>
                                handleRemoveNestedItem(gIdx, sIdx, ngIdx, lIdx),
                              onMoveItem: (ngIdx, lIdx, dir) =>
                                handleMoveNestedItem(gIdx, sIdx, ngIdx, lIdx, dir),
                            })}
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => handleAddSubItem(gIdx)}
                          className="w-full py-1.5 border border-dashed border-slate-300 rounded-lg text-xs font-semibold text-slate-600 hover:text-brand hover:border-brand/50 hover:bg-brand/5 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Submenu Link
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => {
                  setIsModalOpen(false);
                  setDraftSlot(null);
                  setEditingSlotId(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={() => void handleCommitDraftSlot()}
              >
                {saving
                  ? "Saving..."
                  : editingSlotId
                  ? "Save & Publish"
                  : "Add & Publish"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onConfirm={handleConfirm}
        onClose={closeConfirm}
      />
    </div>
  );
}

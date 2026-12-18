"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CartItemImage } from "@/components/ui/CartItemImage";
import { useQueries } from "@tanstack/react-query";
import { formatPrice, isVariantInStock, resolveActiveSpecialPrice } from "@store4riders/shared-utils";
import { IOrder } from "@store4riders/shared-types";
import { apiClient } from "@/core/api/client";
import { IBackendProduct, useAdminProducts } from "@/core/hooks/useProducts";
import { useAdminEditOrderItems } from "@/core/hooks/useAdminOrders";
import {
  XMarkIcon,
  TrashIcon,
  PlusIcon,
  MagnifyingGlassIcon,
  MinusIcon,
  ExclamationTriangleIcon,
  ChevronDownIcon,
  CheckIcon,
} from "@heroicons/react/24/outline";

type ProductVariant = NonNullable<IBackendProduct["variants"]>[number];

interface EditableLineItem {
  key: string;
  productId: string;
  variantId?: string;
  name: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  image?: string;
  slug?: string;
}

interface EditOrderItemsModalProps {
  order: IOrder;
  isOpen: boolean;
  onClose: () => void;
}

const getVariantDisplayAttrs = (variant: ProductVariant): string => {
  if (!variant.attributes) return variant.sku || variant.id || "Default";
  const parts = Object.entries(variant.attributes)
    .filter(([, val]) => Boolean(val))
    .map(([k, val]) => `${k.charAt(0).toUpperCase() + k.slice(1)}: ${val}`);
  return parts.length > 0 ? parts.join(" • ") : variant.sku || variant.id || "Default";
};

const getVariantPrice = (
  variant: ProductVariant,
  parentDates?: { specialPriceFromDate?: Date | string | null; specialPriceToDate?: Date | string | null }
): number => {
  const activeSpecial = resolveActiveSpecialPrice(
    {
      basePrice: variant.price,
      specialPrice: variant.specialPrice,
      specialPriceFromDate: variant.specialPriceFromDate,
      specialPriceToDate: variant.specialPriceToDate,
    },
    undefined,
    parentDates
  );
  return activeSpecial ?? Number(variant.price || 0);
};

interface VariantDropdownProps {
  variants: ProductVariant[];
  value: string;
  fallbackSku?: string;
  allowBackorders?: boolean;
  parentDates?: { specialPriceFromDate?: Date | string | null; specialPriceToDate?: Date | string | null };
  onChange: (variantId: string) => void;
  placeholder?: string;
}

const matchesVariantValue = (v: ProductVariant, value: string, fallbackSku?: string): boolean => {
  const val = String(v.id || v.sku || "").trim();
  const target = (value || "").trim();
  if (target && (val === target || (v.sku && v.sku.trim().toLowerCase() === target.toLowerCase()))) {
    return true;
  }
  const skuTarget = (fallbackSku || "").trim().toLowerCase();
  return Boolean(skuTarget && v.sku && v.sku.trim().toLowerCase() === skuTarget);
};

const VariantDropdown = ({
  variants,
  value,
  fallbackSku,
  allowBackorders = false,
  parentDates,
  onChange,
  placeholder = "Select variant / size...",
}: VariantDropdownProps) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedVariant = useMemo(
    () => variants.find((v) => matchesVariantValue(v, value, fallbackSku)),
    [variants, value, fallbackSku]
  );

  const filteredVariants = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return variants;
    return variants.filter((v) => {
      const attrs = getVariantDisplayAttrs(v).toLowerCase();
      const sku = (v.sku || "").toLowerCase();
      return attrs.includes(q) || sku.includes(q);
    });
  }, [variants, filter]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(280, Math.max(140, openUpward ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 280), window.innerWidth - 24);
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);

    setMenuStyle({
      position: "fixed",
      left,
      width,
      maxHeight,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
      zIndex: 140,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    window.addEventListener("resize", handleScrollOrResize);
    window.addEventListener("scroll", handleScrollOrResize, true);
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setFilter("");
          setOpen((prev) => !prev);
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs rounded-lg border transition-colors cursor-pointer bg-white ${
          open
            ? "border-brand ring-2 ring-brand/15"
            : "border-neutral-300 hover:border-neutral-400"
        }`}
      >
        {selectedVariant ? (
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="font-semibold text-neutral-900 truncate">
              {getVariantDisplayAttrs(selectedVariant)}
            </span>
            <span className="text-neutral-400 shrink-0">•</span>
            <span className="font-mono font-bold text-neutral-700 shrink-0">
              {formatPrice(getVariantPrice(selectedVariant, parentDates))}
            </span>
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                (selectedVariant.stock || 0) > 0 || allowBackorders
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-red-50 text-red-700 border border-red-200"
              }`}
            >
              Stock: {selectedVariant.stock ?? 0}
            </span>
          </div>
        ) : (
          <span className="text-neutral-400 truncate">{placeholder}</span>
        )}
        <ChevronDownIcon
          className={`w-4 h-4 text-neutral-500 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="bg-white border border-neutral-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
          >
            {variants.length > 5 && (
              <div className="p-2 border-b border-neutral-100 bg-neutral-50 shrink-0">
                <div className="relative">
                  <MagnifyingGlassIcon className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Filter size, color, or SKU..."
                    autoFocus
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-neutral-200 rounded-md bg-white focus:outline-none focus:border-brand"
                  />
                </div>
              </div>
            )}

            <div className="overflow-y-auto divide-y divide-neutral-100 flex-1">
              {filteredVariants.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-neutral-500">
                  No matching variants found
                </div>
              ) : (
                filteredVariants.map((v) => {
                  const val = String(v.id || v.sku);
                  const isSelected = matchesVariantValue(v, value, fallbackSku);
                  const stockNum = Number(v.stock ?? 0);
                  const hasAvailableStock = isVariantInStock({ allowBackorders }, v);
                  const isOutOfStock = !hasAvailableStock;
                  // Legacy Magento imports can leave status="disabled" on restocked variants;
                  // never block selection when stock > 0 or backorders are enabled.
                  const isDisabled = v.status === "disabled" && isOutOfStock;

                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        onChange(val);
                        setOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                        isDisabled
                          ? "opacity-40 cursor-not-allowed bg-neutral-50"
                          : isSelected
                          ? "bg-brand/5 hover:bg-brand/10 cursor-pointer"
                          : "hover:bg-neutral-50 cursor-pointer"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs truncate ${
                              isSelected ? "font-bold text-brand" : "font-medium text-neutral-900"
                            }`}
                          >
                            {getVariantDisplayAttrs(v)}
                          </span>
                        </div>
                        {v.sku && (
                          <div className="text-[10px] font-mono text-neutral-400 truncate">
                            {v.sku}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono font-bold text-neutral-800">
                          {formatPrice(getVariantPrice(v, parentDates))}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                            isOutOfStock
                              ? "bg-red-50 text-red-700 border border-red-200"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          }`}
                        >
                          {isOutOfStock ? "Out of stock" : `Stock: ${stockNum}`}
                        </span>
                        {isSelected && <CheckIcon className="w-3.5 h-3.5 text-brand shrink-0" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const EditOrderItemsModal = ({ order, isOpen, onClose }: EditOrderItemsModalProps) => {
  const orderId = String((order as any)._id || order.id || order.orderNumber);
  const editItemsMutation = useAdminEditOrderItems();

  const [draftItems, setDraftItems] = useState<EditableLineItem[]>([]);
  const [reason, setReason] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedAddProduct, setSelectedAddProduct] = useState<IBackendProduct | null>(null);
  const [selectedAddVariantId, setSelectedAddVariantId] = useState<string>("");
  const [selectedAddQty, setSelectedAddQty] = useState<number>(1);
  const [pickedProducts, setPickedProducts] = useState<Record<string, IBackendProduct>>({});

  // Sync draft items whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    const initial: EditableLineItem[] = (order.items || []).map((it, idx) => ({
      key: `${it.productId}::${it.variantId || ""}::${idx}`,
      productId: String(it.productId),
      variantId: it.variantId ? String(it.variantId) : undefined,
      name: it.name,
      sku: it.sku,
      unitPrice: Number(it.unitPrice || 0),
      quantity: Math.max(1, Number(it.quantity || 1)),
      image: it.image,
      slug: it.slug,
    }));
    setDraftItems(initial);
    setReason("");
    setSearchTerm("");
    setDebouncedSearch("");
    setSelectedAddProduct(null);
    setSelectedAddVariantId("");
    setSelectedAddQty(1);
    setPickedProducts({});
  }, [isOpen, order]);

  // Debounce product search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Fetch full product details (with variants) for current draft items.
  // Prefer immutable productId over slug so renamed product slugs on old orders never 404.
  const uniqueProductLookups = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of draftItems) {
      if (!seen.has(item.productId)) {
        seen.set(item.productId, item.productId || item.slug || "");
      }
    }
    return Array.from(seen.entries());
  }, [draftItems]);

  const productQueries = useQueries({
    queries: uniqueProductLookups.map(([productId, lookupKey]) => ({
      queryKey: ["admin-order-edit-product", productId],
      queryFn: async () => {
        const res = await apiClient.get<{ data: IBackendProduct }>(
          `/products/${encodeURIComponent(lookupKey)}?scope=admin`
        );
        return res.data.data;
      },
      enabled: isOpen && Boolean(lookupKey),
      staleTime: 0,
      refetchOnMount: "always" as const,
    })),
  });

  // Always derive live product map directly from refetched queries (never freeze stale data)
  const productCache = useMemo(() => {
    const merged: Record<string, IBackendProduct> = { ...pickedProducts };
    uniqueProductLookups.forEach(([productId], idx) => {
      const data = productQueries[idx]?.data;
      if (data) {
        merged[productId] = data;
      }
    });
    return merged;
  }, [pickedProducts, uniqueProductLookups, productQueries]);

  const { data: searchData, isFetching: isSearchingProducts } = useAdminProducts(
    debouncedSearch.length >= 2
      ? { search: debouncedSearch, limit: 8, page: 1 }
      : undefined
  );

  const searchResults: IBackendProduct[] = useMemo(() => {
    if (debouncedSearch.length < 2) return [];
    return (searchData?.items || []) as IBackendProduct[];
  }, [searchData, debouncedSearch]);

  if (!isOpen) return null;

  const handleQtyChange = (index: number, nextQty: number) => {
    const clamped = Math.max(1, Math.min(99, Math.floor(nextQty || 1)));
    setDraftItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, quantity: clamped } : item))
    );
  };

  const handleVariantChange = (index: number, newVariantId: string) => {
    setDraftItems((prev) => {
      const current = prev[index];
      if (!current) return prev;
      const product = productCache[current.productId];
      const matchedVariant = product?.variants?.find((v) =>
        matchesVariantValue(v, newVariantId)
      );
      const origOrderItem = (order.items || []).find(
        (it) =>
          String(it.productId) === current.productId &&
          String(it.variantId || "") === String(newVariantId || "")
      );
      const nextPrice =
        origOrderItem && typeof origOrderItem.unitPrice === "number" && origOrderItem.unitPrice >= 0
          ? origOrderItem.unitPrice
          : matchedVariant
          ? getVariantPrice(matchedVariant, {
              specialPriceFromDate: product?.specialPriceFromDate,
              specialPriceToDate: product?.specialPriceToDate,
            })
          : current.unitPrice;
      const nextSku = matchedVariant?.sku || current.sku;
      const nextImage = matchedVariant?.imageUrl || current.image;

      return prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              variantId: newVariantId || undefined,
              sku: nextSku,
              unitPrice: nextPrice,
              image: nextImage,
            }
          : item
      );
    });
  };

  const handleRemoveItem = (index: number) => {
    if (draftItems.length <= 1) return;
    setDraftItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handlePickSearchProduct = (product: IBackendProduct) => {
    setPickedProducts((prev) => ({ ...prev, [product._id]: product }));
    setSelectedAddProduct(product);
    const firstVariant =
      product.variants?.find((v) => v.status !== "disabled" && isVariantInStock(product, v)) ||
      product.variants?.find((v) => isVariantInStock(product, v)) ||
      product.variants?.[0];
    setSelectedAddVariantId(firstVariant ? String(firstVariant.id || firstVariant.sku) : "");
    setSelectedAddQty(1);
  };

  const handleAddItemToOrder = () => {
    if (!selectedAddProduct) return;
    const hasVariants = Array.isArray(selectedAddProduct.variants) && selectedAddProduct.variants.length > 0;
    const chosenVariant = hasVariants
      ? selectedAddProduct.variants?.find(
          (v) => (v.id || v.sku) === selectedAddVariantId || v.sku === selectedAddVariantId
        )
      : undefined;

    const unitPrice = chosenVariant
      ? getVariantPrice(chosenVariant, {
          specialPriceFromDate: selectedAddProduct.specialPriceFromDate,
          specialPriceToDate: selectedAddProduct.specialPriceToDate,
        })
      : resolveActiveSpecialPrice(selectedAddProduct) ?? Number(selectedAddProduct.basePrice || 0);

    const resolvedVariantId = chosenVariant ? String(chosenVariant.id || chosenVariant.sku) : undefined;
    const resolvedImage =
      chosenVariant?.imageUrl ||
      selectedAddProduct.images?.[0]?.url ||
      "";

    setDraftItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) =>
          it.productId === String(selectedAddProduct._id) &&
          (it.variantId || "") === (resolvedVariantId || "")
      );
      if (existingIdx >= 0) {
        return prev.map((it, idx) =>
          idx === existingIdx
            ? { ...it, quantity: Math.min(99, it.quantity + selectedAddQty) }
            : it
        );
      }
      return [
        ...prev,
        {
          key: `${selectedAddProduct._id}::${resolvedVariantId || ""}::${Date.now()}`,
          productId: String(selectedAddProduct._id),
          variantId: resolvedVariantId,
          name: selectedAddProduct.name,
          sku: chosenVariant?.sku || selectedAddProduct.sku,
          unitPrice,
          quantity: selectedAddQty,
          image: resolvedImage,
          slug: selectedAddProduct.slug,
        },
      ];
    });

    setSelectedAddProduct(null);
    setSelectedAddVariantId("");
    setSelectedAddQty(1);
    setSearchTerm("");
    setDebouncedSearch("");
  };

  const estimatedSubtotal = draftItems.reduce(
    (sum, item) => sum + Number(item.unitPrice || 0) * Number(item.quantity || 1),
    0
  );
  const couponDiscount = Math.min(Number(order.pricing?.couponDiscount || 0), estimatedSubtotal);
  const shipping = Number(order.pricing?.shipping || 0);
  const codHandlingFee = Number(order.pricing?.codHandlingFee || 0);
  const estimatedTotal = Math.max(0, estimatedSubtotal - couponDiscount + shipping + codHandlingFee);
  const prevTotal = Number(order.pricing?.total || 0);
  const totalDiff = Math.round((estimatedTotal - prevTotal) * 100) / 100;
  const isCod = String(order.paymentMethod || "").toLowerCase() === "cod";

  const handleSave = async () => {
    if (draftItems.length === 0) return;
    await editItemsMutation.mutateAsync({
      orderId,
      items: draftItems.map((it) => ({
        productId: it.productId,
        ...(it.variantId ? { variantId: it.variantId } : {}),
        quantity: it.quantity,
      })),
      reason: reason.trim() || undefined,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[110] bg-slate-900/75 flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-xl border border-neutral-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between bg-neutral-50">
          <div>
            <h3 className="text-base font-black uppercase tracking-tight text-neutral-900">
              Edit Order Items — #{order.orderNumber}
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Add/remove items, switch sizes or variants, or update quantities. Stock & totals adjust automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/70 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Existing / Draft Items */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-neutral-700">
                Current Order Items ({draftItems.length})
              </h4>
            </div>

            <div className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg bg-white">
              {draftItems.map((item, idx) => {
                const product = productCache[item.productId];
                const variants = product?.variants || [];
                return (
                  <div
                    key={item.key}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-12 h-12 bg-neutral-50 border border-neutral-200 rounded-md relative overflow-hidden shrink-0">
                        <CartItemImage
                          item={item}
                          src={item.image || "/no-image.svg"}
                          alt={item.name}
                          className="object-contain p-0.5"
                          sizes="48px"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-neutral-900 truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-neutral-500 font-mono">
                          SKU: {item.sku} • {formatPrice(item.unitPrice)} each
                        </div>

                        {variants.length > 0 && (
                          <div className="mt-2 max-w-md">
                            <VariantDropdown
                              variants={variants}
                              value={item.variantId || ""}
                              fallbackSku={item.sku}
                              allowBackorders={Boolean(product?.allowBackorders)}
                              parentDates={{
                                specialPriceFromDate: product?.specialPriceFromDate,
                                specialPriceToDate: product?.specialPriceToDate,
                              }}
                              onChange={(newVal) => handleVariantChange(idx, newVal)}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="flex items-center border border-neutral-300 rounded-md overflow-hidden">
                        <button
                          type="button"
                          onClick={() => handleQtyChange(idx, item.quantity - 1)}
                          disabled={item.quantity <= 1}
                          className="px-2 py-1 bg-neutral-50 hover:bg-neutral-100 disabled:opacity-40 text-neutral-700 cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          <MinusIcon className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={item.quantity}
                          onChange={(e) => handleQtyChange(idx, Number(e.target.value))}
                          className="w-11 text-center text-xs font-bold text-neutral-900 py-1 focus:outline-none tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleQtyChange(idx, item.quantity + 1)}
                          disabled={item.quantity >= 99}
                          className="px-2 py-1 bg-neutral-50 hover:bg-neutral-100 disabled:opacity-40 text-neutral-700 cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          <PlusIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="w-20 text-right font-mono text-sm font-bold text-neutral-900">
                        {formatPrice(item.unitPrice * item.quantity)}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        disabled={draftItems.length <= 1}
                        title={
                          draftItems.length <= 1
                            ? "Order must contain at least 1 item (cancel the order instead)"
                            : "Remove item"
                        }
                        className="p-1.5 rounded text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        aria-label="Remove item"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Add New Product / Size */}
          <div className="border border-dashed border-neutral-300 rounded-lg p-4 bg-neutral-50/70 space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-neutral-700">
              Add Product / Size to Order
            </h4>

            <div className="relative">
              <MagnifyingGlassIcon className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search product by name or SKU (min 2 chars)..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
              />
            </div>

            {isSearchingProducts && (
              <p className="text-xs text-neutral-500">Searching products...</p>
            )}

            {searchResults.length > 0 && !selectedAddProduct && (
              <div className="max-h-48 overflow-y-auto border border-neutral-200 rounded-md bg-white divide-y divide-neutral-100">
                {searchResults.map((prod) => (
                  <button
                    key={prod._id}
                    type="button"
                    onClick={() => handlePickSearchProduct(prod)}
                    className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-neutral-50 border border-neutral-200 rounded relative overflow-hidden shrink-0">
                        <CartItemImage
                          item={{ product: prod, image: prod.images?.[0]?.url }}
                          src={prod.images?.[0]?.url || "/no-image.svg"}
                          alt={prod.name}
                          className="object-contain p-0.5"
                          sizes="36px"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-neutral-900 truncate">{prod.name}</div>
                        <div className="text-[11px] text-neutral-500 font-mono">
                          SKU: {prod.sku}
                          {prod.variants?.length ? ` • ${prod.variants.length} variants` : ""}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-bold font-mono text-neutral-800 shrink-0">
                      {formatPrice(resolveActiveSpecialPrice(prod) ?? prod.basePrice)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {selectedAddProduct && (
              <div className="p-3 bg-white border border-neutral-200 rounded-md space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-neutral-900">
                    Selected: {selectedAddProduct.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAddProduct(null)}
                    className="text-xs text-neutral-500 hover:text-neutral-900 underline cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  {Array.isArray(selectedAddProduct.variants) && selectedAddProduct.variants.length > 0 && (
                    <div className="flex-1 min-w-0">
                      <VariantDropdown
                        variants={selectedAddProduct.variants}
                        value={selectedAddVariantId}
                        allowBackorders={Boolean(selectedAddProduct.allowBackorders)}
                        parentDates={{
                          specialPriceFromDate: selectedAddProduct.specialPriceFromDate,
                          specialPriceToDate: selectedAddProduct.specialPriceToDate,
                        }}
                        onChange={(newVal) => setSelectedAddVariantId(newVal)}
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <label className="text-xs text-neutral-600 font-medium">Qty:</label>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={selectedAddQty}
                      onChange={(e) => setSelectedAddQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                      className="w-16 text-xs font-bold border border-neutral-300 rounded-md px-2 py-1.5 text-center"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleAddItemToOrder}
                    className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider rounded-md flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <PlusIcon className="w-3.5 h-3.5" />
                    Add to Order
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Reason / Packing Note */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-neutral-700 mb-1.5">
              Edit Reason / Packing Note (Optional)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder="e.g. Customer requested size L instead of M during packing"
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
            />
          </div>

          {/* Summary & Payment Impact Notice */}
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 space-y-2 text-xs">
            <div className="flex justify-between text-neutral-600">
              <span>Previous Order Total</span>
              <span className="font-mono font-bold">{formatPrice(prevTotal)}</span>
            </div>
            <div className="flex justify-between text-neutral-900 font-bold text-sm">
              <span>Estimated New Total</span>
              <span className="font-mono">{formatPrice(estimatedTotal)}</span>
            </div>
            {totalDiff !== 0 && (
              <div className="pt-2 border-t border-neutral-200 flex items-start gap-2 text-amber-800">
                <ExclamationTriangleIcon className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  {isCod
                    ? `COD collection amount will automatically adjust by ${totalDiff > 0 ? "+" : ""}${formatPrice(totalDiff)}.`
                    : totalDiff < 0
                    ? `New total is ${formatPrice(Math.abs(totalDiff))} lower than paid amount. You can issue a partial refund from the Payment Summary card after saving.`
                    : `New total is ${formatPrice(totalDiff)} higher than prepaid amount. Collect the balance difference from the customer before dispatch.`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-neutral-200 bg-neutral-50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={editItemsMutation.isPending}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-700 bg-white border border-neutral-300 rounded-md hover:bg-neutral-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={editItemsMutation.isPending || draftItems.length === 0}
            className="px-5 py-2 text-xs font-bold uppercase tracking-wider text-white bg-brand hover:bg-brand/90 disabled:opacity-50 rounded-md cursor-pointer transition-colors"
          >
            {editItemsMutation.isPending ? "Saving Changes..." : "Save Order Items"}
          </button>
        </div>
      </div>
    </div>
  );
};

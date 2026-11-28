import type { CheckoutAddress, StorefrontTheme } from "./types";

export const DEFAULT_STOREFRONT_THEME: StorefrontTheme = {
  hero_style: "banner",
  catalog_layout: "grid",
  card_style: "soft",
  contrast_color: "#1f2937",
  show_logo: true,
  show_reviews: true,
  show_banners: true,
  show_featured_badge: false,
  show_promo_badge: true,
  category_style: "underline",
  highlight_badge: "",
  promo_text: "Promo do dia",
  banner_product_links: {},
  background_color: "#f5f6f7",
  banner_size: "auto",
  banner_show_text: true,
  banner_show_action: true,
  banner_category_id: "",
  show_featured_section: false,
  show_promotion_discovery: true,
  show_benefits_discovery: true,
};

export const EMPTY_ADDRESS: CheckoutAddress = {
  cep: "",
  street: "",
  number: "",
  neighborhood: "",
  city: "",
  state: "",
  complement: "",
};

/** Retain unknown legacy keys and validate understood presentation options. */
export function normalizeStorefrontTheme(value: unknown): StorefrontTheme {
  const raw = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const merged = { ...DEFAULT_STOREFRONT_THEME, ...raw } as StorefrontTheme;
  const choice = <const T extends string>(input: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(input as T) ? input as T : fallback;
  const color = (input: unknown, fallback: string) =>
    typeof input === "string" && /^#[0-9a-f]{6}$/i.test(input) ? input : fallback;
  const bool = (input: unknown, fallback: boolean) => typeof input === "boolean" ? input : fallback;
  return {
    ...merged,
    hero_style: choice(raw.hero_style, ["banner", "split", "spotlight"], "banner"),
    catalog_layout: choice(raw.catalog_layout, ["grid", "list", "adaptive"], "grid"),
    card_style: choice(raw.card_style, ["soft", "outline", "elevated"], "soft"),
    category_style: choice(raw.category_style, ["underline", "pill"], "underline"),
    contrast_color: color(raw.contrast_color, "#1f2937"),
    background_color: color(raw.background_color, "#f5f6f7"),
    banner_size: choice(raw.banner_size, ["auto", "compact", "standard", "large"], "auto"),
    show_logo: bool(raw.show_logo, true),
    show_reviews: bool(raw.show_reviews, true),
    show_banners: bool(raw.show_banners, true),
    show_featured_badge: bool(raw.show_featured_badge, false),
    show_promo_badge: bool(raw.show_promo_badge, true),
    banner_show_text: bool(raw.banner_show_text, true),
    banner_show_action: bool(raw.banner_show_action, true),
    banner_category_id: typeof raw.banner_category_id === "string" ? raw.banner_category_id : "",
    show_featured_section: bool(raw.show_featured_section, false),
    show_promotion_discovery: bool(raw.show_promotion_discovery, true),
    show_benefits_discovery: bool(raw.show_benefits_discovery, true),
    highlight_badge: typeof raw.highlight_badge === "string" ? raw.highlight_badge : "",
    promo_text: typeof raw.promo_text === "string" ? raw.promo_text : "Promo do dia",
    banner_product_links: raw.banner_product_links && typeof raw.banner_product_links === "object" && !Array.isArray(raw.banner_product_links)
      ? Object.fromEntries(Object.entries(raw.banner_product_links).filter(([, link]) => typeof link === "string"))
      : {},
  };
}

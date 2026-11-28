"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Clock3,
  CreditCard,
  ImageIcon,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Star,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Phone,
  UserRound,
  Gift,
  Utensils,
} from "lucide-react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import { useToast } from "@/components/ui/toast-provider";
import { CheckoutDrawer } from "@/features/storefront/CheckoutDrawer";
import { ProductPicker } from "@/features/storefront/ProductPicker";
import { ProductImage } from "@/features/storefront/ProductImage";
import { EMPTY_ADDRESS } from "@/features/storefront/constants";
import { formatMoney, getContrastTextColor, getReadableBrandColor, hexToRgba } from "@/features/storefront/format";
import {
  filterAvailableStorefrontProducts,
  getBestSellerProductId,
  isHomologationCategory,
  productMatchesSearch,
} from "@/features/storefront/catalog-navigation";
import {
  formatDeliveryEstimate,
  formatServiceRegion,
  formatTodayHours,
  getStoreStatus,
} from "@/features/storefront/store-summary";
import type { CheckoutStep, DeliveryInfo, FulfillmentType, OrderResponse } from "@/features/storefront/types";
import { useCart } from "@/features/storefront/use-cart";
import { useStorefront } from "@/features/storefront/use-storefront";
import StorefrontBridges from "@/features/storefront/StorefrontBridges";
import StorefrontPromotionDiscoveryBridge, { useStorefrontPromotions } from "@/features/storefront/StorefrontPromotionDiscoveryBridge";
import { useCheckoutAnalytics } from "@/features/storefront/use-checkout-analytics";
import { useCheckoutRewards } from "@/features/storefront/use-checkout-rewards";
import {
  formatCep,
  formatPhone,
  getChangeForError,
  isCompleteCheckoutAddress,
  isValidCep,
  isValidPhone,
  onlyDigits,
  type StorefrontPaymentMethod,
} from "@/features/storefront/checkout-format";
import { getFriendlyStorefrontError, getOrderApiErrorMessage } from "@/features/storefront/errors";

export default function StorePage() {
  const params = useParams<{ slug: string | string[] }>();
  const pathname = usePathname();
  const router = useRouter();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const { showToast } = useToast();
  const promotions = useStorefrontPromotions(slug || "");
  const [usingSavedAddress, setUsingSavedAddress] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState("");
  const [isCatalogNavCompact, setIsCatalogNavCompact] = useState(false);
  const [storeClock, setStoreClock] = useState(() => new Date());
  const categoryNavRef = useRef<HTMLElement>(null);
  const bannerTouchStartXRef = useRef<number | null>(null);
  const bannerIgnoreClickUntilRef = useRef(0);

  const [step, setStep] = useState<CheckoutStep>("cart");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [calculatingFee, setCalculatingFee] = useState(false);
  const [deliveryInfo, setDeliveryInfo] = useState<DeliveryInfo | null>(null);
  const [deliveryError, setDeliveryError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<StorefrontPaymentMethod | "">("");
  const [changeFor, setChangeFor] = useState("");
  const [cashNeedsChange, setCashNeedsChange] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [couponError, setCouponError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<OrderResponse | null>(null);
  const orderAttemptKeyRef = useRef<string | null>(null);
  const [scheduledFor, setScheduledFor] = useState("");
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>("delivery");

  useEffect(() => {
    if (!pathname) return;
    window.sessionStorage.setItem("shifuh:last-storefront-path", pathname);
  }, [pathname]);

  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    value: number;
    type: string;
  } | null>(null);
  const [verifyingCoupon, setVerifyingCoupon] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setStoreClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const updateCatalogNavDensity = () => setIsCatalogNavCompact(window.scrollY > 240);
    updateCatalogNavDensity();
    window.addEventListener("scroll", updateCatalogNavDensity, { passive: true });
    return () => window.removeEventListener("scroll", updateCatalogNavDensity);
  }, []);

  const handleCustomerLoaded = useCallback((profile: { name: string; phone: string }) => {
    setCustomerName(profile.name);
    setCustomerPhone(formatPhone(profile.phone));
  }, []);

  const handleMissingStore = useCallback(() => {}, []);

  const {
    supabase,
    currentUser,
    savedAddresses,
    restaurant,
    primaryColor,
    banners,
    currentBanner,
    setCurrentBanner,
    storefrontHeadline,
    storefrontSubheadline,
    storefrontTheme,
    categories,
    products,
    deliveryTiers,
    loading,
    catalogReady,
    activeCategory,
    setActiveCategory,
  } = useStorefront({
    slug,
    onCustomerLoaded: handleCustomerLoaded,
    onMissingStore: handleMissingStore,
  });

  useEffect(() => {
    if (!activeCategory) return;
    const container = categoryNavRef.current;
    const tab = container?.querySelector<HTMLElement>(`[data-category-tab="${activeCategory}"]`);
    if (!container || !tab) return;

    container.scrollTo({
      left: Math.max(0, tab.offsetLeft - (container.clientWidth - tab.offsetWidth) / 2),
      behavior: "smooth",
    });
  }, [activeCategory]);

  const navigateToCategory = useCallback((categoryId: string) => {
    const section = document.getElementById(`cat-${categoryId}`);
    if (!section) return;

    setActiveCategory(categoryId);
    const stickyNavigationHeight = (
      categoryNavRef.current?.closest("[data-catalog-nav]") as HTMLElement | null
    )?.offsetHeight || 88;
    const targetTop = section.getBoundingClientRect().top + window.scrollY - stickyNavigationHeight - 16;
    window.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
  }, [setActiveCategory]);

  const {
    selectedProduct,
    addonSelections,
    quantity,
    observation,
    editingCartItemId,
    cart,
    cartNotice,
    dismissCartNotice,
    cartSubtotal,
    setQuantity,
    setObservation,
    openProduct,
    editCartItem,
    closeProduct,
    toggleAddon,
    calculateProductTotal,
    addToCart,
    removeFromCart,
    setCart,
    clearCart,
    cartQuantity,
    updateCartItemQuantity,
  } = useCart(`gestor-delivery:cart:${slug || "store"}`, catalogReady ? products : null);
  const { markCompleted, trackError } = useCheckoutAnalytics({
    restaurantId: restaurant?.id,
    isOpen: isCartOpen,
    step,
    cartQuantity,
  });

  const calculateDeliveryForAddress = async (addressData: typeof EMPTY_ADDRESS) => {
    if (!isCompleteCheckoutAddress(addressData)) {
      setDeliveryInfo(null);
      setDeliveryError("Complete CEP, rua, número, bairro, cidade e UF para calcular a entrega.");
      return;
    }
    if (!restaurant?.id) {
      setDeliveryInfo(null);
      setDeliveryError("A loja não conseguiu calcular a entrega agora. Tente novamente em instantes.");
      return;
    }

    setCalculatingFee(true);
    setDeliveryError("");

    try {
      const response = await fetch("/api/storefront/delivery-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId: restaurant.id, address: addressData }),
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setDeliveryInfo(null);
        trackError(
          typeof result.code === "string"
            ? result.code.toLowerCase()
            : "delivery_quote_failed",
        );
        setDeliveryError(
          result.error || "Não foi possível calcular a rota de entrega agora. Tente novamente.",
        );
        return;
      }

      setDeliveryInfo({
        price: Number(result.price) || 0,
        time: Number(result.time) || 0,
        distance: Number(result.distance) || 0,
        valid: result.valid === true,
        addressValidated: result.addressValidated === true,
      });
    } catch (error) {
      console.error(error);
      setDeliveryInfo(null);
      trackError("routing_unavailable");
      setDeliveryError(getFriendlyStorefrontError("delivery"));
    } finally {
      setCalculatingFee(false);
    }
  };

  const handleBlurCep = async () => {
    const cepLimpo = address.cep.replace(/\D/g, "");
    if (cepLimpo.length < 8) return;

    setDeliveryInfo(null);
    setDeliveryError("");

    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await res.json();

      if (!data.erro) {
        setAddress((prev) => ({
          ...prev,
          street: data.logradouro,
          neighborhood: data.bairro,
          city: data.localidade,
          state: data.uf,
        }));
      } else {
        setDeliveryError(getFriendlyStorefrontError("cep"));
      }
    } catch (error) {
      console.error(error);
      setDeliveryError(getFriendlyStorefrontError("cep"));
    }
  };

  const isPickup = fulfillmentType === "pickup";
  const feeValue = isPickup ? 0 : deliveryInfo?.valid ? deliveryInfo.price : 0;
  const hasAddressMinimum = isPickup || isCompleteCheckoutAddress(address);
  const {
    rewards: checkoutRewards,
    selectedReward,
    selectedRewardId,
    discountAmount: rewardDiscountAmount,
    loading: rewardsLoading,
    error: rewardsError,
    optedOut: rewardsOptedOut,
    selectReward,
    skipRewards,
    enableAutomaticReward,
    consumeSelectedRewardLocally,
    refresh: refreshRewards,
  } = useCheckoutRewards({
    restaurantId: restaurant?.id,
    isCheckoutOpen: isCartOpen,
    subtotal: cartSubtotal,
    deliveryFee: feeValue,
    fulfillmentType,
    hasCoupon: Boolean(appliedCoupon),
  });
  const handleAddressChange = (nextAddress: typeof EMPTY_ADDRESS) => {
    const deliveryAddressChanged =
      nextAddress.cep !== address.cep ||
      nextAddress.street !== address.street ||
      nextAddress.number !== address.number ||
      nextAddress.neighborhood !== address.neighborhood ||
      nextAddress.city !== address.city ||
      nextAddress.state !== address.state;

    setAddress(nextAddress);
    setCheckoutError("");
    if (deliveryAddressChanged) {
      setDeliveryInfo(null);
      setDeliveryError("");
    }
  };

  let couponDiscountAmount = 0;
  if (appliedCoupon) {
    if (appliedCoupon.type === "percent") {
      couponDiscountAmount = cartSubtotal * (appliedCoupon.value / 100);
    } else {
      couponDiscountAmount = appliedCoupon.value;
    }
  }
  if (couponDiscountAmount > cartSubtotal) couponDiscountAmount = cartSubtotal;

  const discountAmount = appliedCoupon ? couponDiscountAmount : rewardDiscountAmount;
  const finalTotal = cartSubtotal + feeValue - discountAmount;

  const handleSelectReward = (rewardId: string) => {
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponError("");
    setCheckoutError("");
    selectReward(rewardId);
  };

  const handleSkipRewards = () => {
    skipRewards();
  };

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) {
      setCouponError("Digite o código do cupom.");
      return;
    }

    setCouponError("");
    setVerifyingCoupon(true);
    try {
      const { data, error } = await supabase
        .from("coupons")
        .select("*")
        .eq("code", couponCode.toUpperCase().trim())
        .eq("restaurant_id", restaurant.id)
        .eq("active", true)
        .single();

      if (error || !data) {
        showToast({
          title: "Cupom inválido",
          description: "Revise o código informado.",
          tone: "error",
        });
        setAppliedCoupon(null);
        setCouponError("Cupom não encontrado ou indisponível.");
      } else {
        setAppliedCoupon({
          code: data.code,
          value: data.value,
          type: data.discount_type,
        });
        skipRewards();
        setCouponError("");
      }
    } catch (error) {
      console.error(error);
      setCouponError("Não foi possível validar o cupom agora. Tente novamente.");
    } finally {
      setVerifyingCoupon(false);
    }
  };

  const handlePlaceOrder = async () => {
    setCheckoutError("");
    if (!customerName || !customerPhone || (!isPickup && (!address.street || !address.number))) {
      showToast({
        title: "Dados incompletos",
        description: isPickup ? "Preencha nome e WhatsApp para continuar." : "Preencha nome, WhatsApp e endereço para continuar.",
        tone: "error",
      });
      return;
    }
    if (!isValidPhone(customerPhone)) {
      showToast({ title: "WhatsApp inválido", description: "Informe um telefone com DDD.", tone: "error" });
      return;
    }
    if (!isPickup && !isValidCep(address.cep)) {
      showToast({ title: "CEP inválido", description: "Informe os 8 números do CEP.", tone: "error" });
      return;
    }
    if (!isPickup && !hasAddressMinimum) {
      showToast({
        title: "Endereço incompleto",
        description: "Complete CEP, rua, número, bairro, cidade e UF.",
        tone: "error",
      });
      return;
    }
    if (!isPickup && (!deliveryInfo?.valid || !deliveryInfo.addressValidated)) {
      setStep("address");
      setDeliveryError("Calcule novamente a taxa e o prazo para continuar.");
      showToast({
        title: "Entrega ainda não validada",
        description: "Confira o endereço e calcule a entrega antes de confirmar.",
        tone: "error",
      });
      return;
    }
    if (cartSubtotal < minimumOrderAmount) {
      showToast({
        title: "Pedido mínimo não atingido",
        description: `Adicione mais ${formatMoney(minimumOrderAmount - cartSubtotal)} para continuar.`,
        tone: "error",
      });
      return;
    }
    if (storeStatus.tone === "closed" && !scheduledOrdersEnabled) {
      showToast({
        title: "Loja fechada",
        description: "Sua sacola foi mantida. Volte quando a loja estiver aberta.",
        tone: "error",
      });
      return;
    }
    if (storeStatus.tone === "closed" && scheduledOrdersEnabled && !scheduledFor) {
      showToast({
        title: "Escolha um horário",
        description: "A loja está fechada agora, mas aceita pedidos agendados.",
        tone: "error",
      });
      return;
    }
    if (paymentMethod === "cash" && cashNeedsChange) {
      const changeError = getChangeForError(changeFor, finalTotal);
      if (changeError) {
        setCheckoutError(changeError);
        return;
      }
    }

    setIsSubmitting(true);
    const idempotencyKey = orderAttemptKeyRef.current || crypto.randomUUID();
    orderAttemptKeyRef.current = idempotencyKey;

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          restaurantId: restaurant.id,
          customerName,
          customerPhone: onlyDigits(customerPhone),
          address,
          fulfillmentType,
          paymentMethod,
          changeFor: paymentMethod === "cash" && cashNeedsChange ? changeFor : "",
          couponCode: appliedCoupon?.code || null,
          rewardId: appliedCoupon ? null : selectedReward?.id || null,
          usingSavedAddress,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
          cart: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            selectedAddons: item.selectedAddons,
            observation: item.observation,
          })),
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        const message = getOrderApiErrorMessage(result?.code);
        trackError(String(result?.code || "order_rejected").toLowerCase());

        if (result?.code === "ITEM_UNAVAILABLE" && Array.isArray(result.unavailableProductIds)) {
          const unavailableIds = new Set(
            result.unavailableProductIds.filter((id: unknown): id is string => typeof id === "string"),
          );
          setCart((current) => current.filter((item) => !unavailableIds.has(item.product.id)));
          orderAttemptKeyRef.current = null;
          setAppliedCoupon(null);
          setCouponCode("");
          setStep("cart");
          setCheckoutError(message);
          showToast({
            title: "Sacola atualizada",
            description: message,
            tone: "error",
          });
          return;
        }

        if (["REWARD_ALREADY_REDEEMED", "REWARD_EXPIRED", "REWARD_UNAVAILABLE"].includes(result?.code)) {
          orderAttemptKeyRef.current = null;
          void refreshRewards();
        }

        setCheckoutError(message);
        if (["INCOMPLETE_ADDRESS", "ADDRESS_NOT_FOUND", "OUTSIDE_DELIVERY_AREA", "DELIVERY_CALCULATION_UNAVAILABLE"].includes(result?.code)) {
          if (result?.code === "OUTSIDE_DELIVERY_AREA") {
            setDeliveryInfo({
              price: 0,
              time: 0,
              distance: Number(result?.distance) || 0,
              valid: false,
              addressValidated: true,
            });
            setDeliveryError("");
          } else {
            setDeliveryInfo(null);
            setDeliveryError(message);
          }
          setStep("address");
        }
        showToast({
          title: "Não foi possível finalizar o pedido",
          description: message,
          tone: "error",
        });
        return;
      }

      const completedOrder = result as OrderResponse;
      markCompleted();
      setCheckoutError("");
      setCompletedOrder(completedOrder);
      if (selectedReward && !appliedCoupon) consumeSelectedRewardLocally();
      window.localStorage.setItem(
        `gestor-delivery:last-order:${slug || restaurant.id}`,
        JSON.stringify({
          orderId: completedOrder.orderId,
          displayNumber: completedOrder.displayNumber,
          trackingPath: completedOrder.trackingPath,
          trackingUrl: completedOrder.trackingUrl,
          savedAt: new Date().toISOString(),
        }),
      );
      setStep("success");
    } catch (error: any) {
      trackError("order_request_failed");
      setCheckoutError(getFriendlyStorefrontError("order"));
      showToast({
        title: "Não foi possível finalizar o pedido",
        description: getFriendlyStorefrontError("order"),
        tone: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const finishCompletedOrder = () => {
    clearCart();
    setAppliedCoupon(null);
    setCouponCode("");
    setScheduledFor("");
    setCompletedOrder(null);
    orderAttemptKeyRef.current = null;
    enableAutomaticReward();
  };

  const handleTrackCompletedOrder = () => {
    if (!completedOrder) return;
    const trackingPath = completedOrder.trackingPath;
    finishCompletedOrder();
    router.replace(trackingPath);
  };

  const handleFinishCompletedOrder = () => {
    finishCompletedOrder();
    setStep("cart");
    setIsCartOpen(false);
  };

  const selectSavedAddress = async (savedAddr: any) => {
    const nextAddress = {
      cep: formatCep(savedAddr.cep || ""),
      street: savedAddr.street,
      number: savedAddr.number,
      neighborhood: savedAddr.neighborhood,
      city: savedAddr.city,
      state: savedAddr.state,
      complement: savedAddr.complement || "",
    };

    setAddress(nextAddress);
    setUsingSavedAddress(true);
    await calculateDeliveryForAddress(nextAddress);
  };

  const resetCheckout = () => {
    setStep("cart");
    setIsCartOpen(false);
    setDeliveryInfo(null);
    setAppliedCoupon(null);
    enableAutomaticReward();
  };

  const contrastColor = storefrontTheme.contrast_color || "#1f2937";
  const pageBackground = storefrontTheme.background_color || "#f5f6f7";
  const readableBrandColor = getReadableBrandColor(primaryColor);
  const visiblePromotions = promotions.filter((promotion) => promotion.kind === "loyalty" ? storefrontTheme.show_benefits_discovery !== false : storefrontTheme.show_promotion_discovery !== false);
  const showBenefitsNavigation = storefrontTheme.show_benefits_discovery !== false && promotions.some((promotion) => promotion.kind === "loyalty" || promotion.kind === "wheel");
  const openAccountPath = (path: string) => {
    const destination = `${path}?returnUrl=${encodeURIComponent(pathname)}`;
    router.push(currentUser ? destination : `/auth?returnUrl=${encodeURIComponent(destination)}`);
  };
  const brandTextColor = getContrastTextColor(primaryColor || "#ff5a1f");
  const heroBackground = `linear-gradient(135deg, ${primaryColor || "#ff5a1f"} 0%, ${contrastColor} 100%)`;
  const heroTitle =
    storefrontHeadline || restaurant?.name || "Sua vitrine digital com pedidos no WhatsApp";
  const heroSubtitle =
    storefrontSubheadline ||
    restaurant?.description ||
    "Monte seu pedido, personalize os itens e finalize direto com a loja.";
  const showHeroHeadline = storefrontTheme.banner_show_text !== false && (Boolean(storefrontHeadline.trim()) || !storefrontTheme.show_logo);
  const showHeroSupportText = storefrontTheme.banner_show_text !== false && (Boolean(storefrontSubheadline.trim()) || showHeroHeadline || storefrontTheme.hero_style === "spotlight");
  const cardTone =
    storefrontTheme.card_style === "outline"
      ? "border-2 border-[var(--line)] bg-white shadow-none"
      : storefrontTheme.card_style === "elevated"
        ? "border border-white/60 bg-white shadow-[0_24px_48px_rgba(17,16,15,0.12)]"
      : "border border-[var(--line)] bg-white shadow-[0_10px_25px_rgba(17,16,15,0.05)]";
  const catalogGridClass =
    storefrontTheme.catalog_layout === "list"
      ? "grid-cols-1"
      : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3";
  const usesHeroBanner =
    storefrontTheme.show_banners && (banners.length > 0 || Boolean(restaurant?.image_url));
  const currentBannerUrl = banners[currentBanner] || "";
  const currentBannerProductId = storefrontTheme.show_banners && storefrontTheme.banner_show_action !== false && currentBannerUrl
    ? storefrontTheme.banner_product_links?.[currentBannerUrl] || ""
    : "";
  const availableProducts = filterAvailableStorefrontProducts(products);
  const currentBannerProduct = currentBannerProductId
    ? availableProducts.find((product) => product.id === currentBannerProductId) || null
    : null;
  const hasBannerCarousel = usesHeroBanner && banners.length > 1;
  const moveBanner = (direction: number) => {
    if (banners.length <= 1) return;
    setCurrentBanner((current) => (current + direction + banners.length) % banners.length);
  };
  const handleBannerTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    bannerTouchStartXRef.current = event.touches[0]?.clientX ?? null;
  };
  const handleBannerTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const startX = bannerTouchStartXRef.current;
    bannerTouchStartXRef.current = null;
    if (startX === null || banners.length <= 1) return;

    const endX = event.changedTouches[0]?.clientX ?? startX;
    const deltaX = endX - startX;
    if (Math.abs(deltaX) < 45) return;

    bannerIgnoreClickUntilRef.current = event.timeStamp + 500;
    moveBanner(deltaX < 0 ? 1 : -1);
  };
  const handleBannerProductClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!currentBannerProduct || event.timeStamp < bannerIgnoreClickUntilRef.current) return;
    openProduct(currentBannerProduct);
  };
  const heroHeightClass =
    storefrontTheme.hero_style === "spotlight"
      ? "h-[120px] sm:h-[240px]"
      : storefrontTheme.hero_style === "split"
        ? "h-[116px] sm:h-[220px]"
        : "h-[108px] sm:h-[200px]";
  const totalProducts = availableProducts.length;
  const featuredProduct = availableProducts[0] || null;
  const hasFreeDelivery = deliveryTiers.some((tier: any) => Number(tier.price || 0) === 0);
  const startingDeliveryFee = deliveryTiers.length > 0
    ? Math.min(...deliveryTiers.map((tier: any) => Math.max(0, Number(tier.price) || 0)))
    : 0;
  const deliveryFeeLabel = deliveryTiers.length === 0
    ? "Taxa a consultar"
    : hasFreeDelivery
      ? "Entrega grátis"
      : `Entrega a partir de ${formatMoney(startingDeliveryFee)}`;
  const deliveryEstimate = formatDeliveryEstimate(deliveryTiers);
  const serviceRegion = formatServiceRegion(restaurant || {});
  const storeStatus = getStoreStatus(restaurant?.work_hours, storeClock);
  const minimumOrderAmount = Math.max(0, Number(restaurant?.minimum_order_amount) || 0);
  const scheduledOrdersEnabled = Boolean(restaurant?.scheduled_orders_enabled);
  const pickupEnabled = Boolean(restaurant?.pickup_enabled);
  const scheduledOrderLeadMinutes = Math.max(
    30,
    Number(restaurant?.scheduled_order_lead_minutes) || 60,
  );
  const minimumScheduleDate = new Date(storeClock.getTime() + scheduledOrderLeadMinutes * 60_000);
  const minimumScheduleValue = new Date(
    minimumScheduleDate.getTime() - minimumScheduleDate.getTimezoneOffset() * 60_000,
  ).toISOString().slice(0, 16);
  const todayHours = formatTodayHours(restaurant?.work_hours, storeClock);
  const statusStyles = {
    open: "text-emerald-700 bg-emerald-50",
    closing: "text-amber-800 bg-amber-50",
    closed: "text-rose-700 bg-rose-50",
  }[storeStatus.tone];
  const statusDotStyles = {
    open: "bg-emerald-500",
    closing: "bg-amber-500",
    closed: "bg-rose-500",
  }[storeStatus.tone];
  const customerCategories = categories.filter(
    (category) =>
      !isHomologationCategory(category.name) &&
      availableProducts.some((product) => product.category_id === category.id),
  );
  const customerCategoryIds = new Set(customerCategories.map((category) => category.id));
  const customerProducts = availableProducts.filter((product) => customerCategoryIds.has(product.category_id));
  const bestSellerProductId = getBestSellerProductId(customerProducts);
  const featuredItems = customerProducts.filter((product) => product.id === bestSellerProductId || (storefrontTheme.show_promotion_discovery !== false && product.is_promotional)).slice(0, 4);
  const bannerCategory = !menuSearch && storefrontTheme.banner_show_action !== false && customerCategories.find((category) => category.id === storefrontTheme.banner_category_id);
  const visibleProducts = customerProducts.filter((product) => productMatchesSearch(product, menuSearch));
  const displayedCategories = customerCategories.filter((category) =>
    visibleProducts.some((product) => product.category_id === category.id),
  );

  useEffect(() => {
    if (displayedCategories.length === 0) return;
    if (!displayedCategories.some((category) => category.id === activeCategory)) {
      setActiveCategory(displayedCategories[0].id);
    }
  }, [activeCategory, displayedCategories, setActiveCategory]);

  // The visible section, rather than a fixed global pixel offset, controls
  // the highlighted tab. This remains accurate as the sticky bar changes size.
  const visibleCategoryIds = displayedCategories.map((category) => category.id).join("|");
  useEffect(() => {
    if (!visibleCategoryIds) return;
    const ids = visibleCategoryIds.split("|");
    let frame = 0;
    const syncCategory = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const navBottom = categoryNavRef.current?.closest("[data-catalog-nav]")
          ?.getBoundingClientRect().bottom ?? 0;
        let currentId = ids[0];
        for (const id of ids) {
          const top = document.getElementById(`cat-${id}`)?.getBoundingClientRect().top;
          if (top !== undefined && top <= navBottom + 32) currentId = id;
        }
        // On very short categories the final section may not reach the sticky
        // bar even when the customer has scrolled to the end of the document.
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8) {
          currentId = ids[ids.length - 1];
        }
        setActiveCategory((previous: string) => previous === currentId ? previous : currentId);
      });
    };
    window.addEventListener("scroll", syncCategory, { passive: true });
    window.addEventListener("resize", syncCategory);
    syncCategory();
    return () => {
      window.removeEventListener("scroll", syncCategory);
      window.removeEventListener("resize", syncCategory);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [visibleCategoryIds, setActiveCategory]);

  if (loading) {
    return (
      <div className="min-h-screen animate-pulse bg-[#f6f1ea]">
        <div className="mx-auto max-w-5xl bg-white pb-5 sm:px-4">
          <div className="h-[136px] rounded-b-[18px] bg-gray-200 sm:h-[200px] sm:rounded-b-[28px]" />
          <div className="flex items-end gap-4 px-4">
            <div className="-mt-7 h-16 w-16 rounded-[18px] border-4 border-white bg-gray-200 sm:h-20 sm:w-20" />
            <div className="flex-1 pb-2 pt-5">
              <div className="h-6 w-48 rounded bg-gray-200" />
              <div className="mt-3 h-4 w-72 max-w-full rounded bg-gray-100" />
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
          <div className="h-10 rounded-xl bg-white" />
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="flex h-40 gap-4 rounded-[18px] bg-white p-4">
                <div className="flex-1 space-y-3"><div className="h-5 w-2/3 rounded bg-gray-200" /><div className="h-4 w-full rounded bg-gray-100" /><div className="h-5 w-24 rounded bg-gray-200" /></div>
                <div className="aspect-square h-full rounded-xl bg-gray-200" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!restaurant) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f1ea] px-6 py-12">
        <div className="surface-card w-full max-w-lg rounded-[28px] p-8 text-center">
          <div
            className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: primaryColor }}
          >
            <ShoppingBag size={30} />
          </div>
          <h1 className="mt-6 text-3xl font-black tracking-tight text-gray-950">
            Loja não encontrada
          </h1>
          <p className="mt-3 text-base leading-7 text-[var(--muted)]">
            Confira se o link da vitrine está correto ou volte ao início para acessar novamente.
          </p>
          <button
            onClick={() => router.push("/")}
            className="mt-8 w-full rounded-2xl px-6 py-4 text-sm font-black text-white"
            style={{ backgroundColor: primaryColor }}
          >
            Ir para o início
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-consumer-experience="2.1" className="min-h-screen w-full min-w-0 overflow-x-clip pb-28 text-gray-950" style={{ backgroundColor: pageBackground }}>
      <StorefrontBridges showBenefits={storefrontTheme.show_benefits_discovery !== false}/>
      <section className="bg-white">
        <div className="mx-auto w-full max-w-5xl px-0 pb-3 sm:px-4 sm:pb-5">
          {storefrontTheme.show_banners && (
          <div data-storefront-hero data-banner-size={storefrontTheme.banner_size || "auto"} className="relative overflow-hidden rounded-b-[18px] sm:rounded-[28px]">
            <div
              className={`relative bg-gray-200 ${heroHeightClass}`}
              onTouchStart={handleBannerTouchStart}
              onTouchEnd={handleBannerTouchEnd}
            >
            {usesHeroBanner && banners.length > 0 ? (
              <Image
                key={currentBannerUrl}
                src={currentBannerUrl}
                alt={`Banner da ${restaurant.name}`}
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 1024px"
                className="object-cover"
              />
            ) : usesHeroBanner && restaurant.image_url ? (
              <Image src={restaurant.image_url} alt={restaurant.name} fill priority sizes="(max-width: 1024px) 100vw, 1024px" className="object-cover" />
            ) : (
              <div className="h-full w-full" style={{ background: heroBackground }} />
            )}
            {currentBannerProduct && (
              <button
                type="button"
                data-banner-product-link
                onClick={handleBannerProductClick}
                className="absolute inset-0 z-10 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-white"
                aria-label={`Ver produto ${currentBannerProduct.name}`}
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
            {currentBannerProduct && (
              <span className="pointer-events-none absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-white/92 px-3 py-1.5 text-[10px] font-black text-gray-800 shadow-sm backdrop-blur sm:right-4 sm:top-4 sm:text-xs">
                Ver produto <ArrowRight size={13} />
              </span>
            )}
            <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 p-4 sm:p-7 ${
              hasBannerCarousel ? "pb-11 sm:pb-12" : ""
            } ${
              storefrontTheme.hero_style === "split" ? "text-right" : ""
            }`}>
              {storefrontTheme.show_promo_badge && storefrontTheme.promo_text && (
                <span
                  className="mb-3 inline-flex rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] sm:mb-4 sm:px-3 sm:text-xs"
                  style={{ backgroundColor: "rgba(255,255,255,0.92)", color: contrastColor }}
                >
                  {storefrontTheme.promo_text}
                </span>
              )}
              {showHeroHeadline && (
                <h2 className={`text-2xl font-black leading-tight tracking-tight text-white sm:text-4xl ${
                  storefrontTheme.hero_style === "split" ? "ml-auto max-w-lg" : "max-w-2xl"
                }`}>
                  {heroTitle}
                </h2>
              )}
              {showHeroSupportText && (
                <p className={`${showHeroHeadline ? "mt-1.5 sm:mt-3" : ""} max-w-xl text-xs leading-5 text-white/85 sm:text-base sm:leading-7 ${
                  storefrontTheme.hero_style === "split" ? "ml-auto max-w-lg" : "max-w-2xl"
                }`}>
                  {heroSubtitle}
                </p>
              )}
            </div>
            {!currentBannerProduct && bannerCategory && (
              <button type="button" className="absolute right-3 top-3 z-30 min-h-11 rounded-full bg-white px-4 text-xs font-bold text-gray-900 shadow-sm" onClick={() => navigateToCategory(bannerCategory.id)}>Ver categoria <ArrowRight size={14} className="inline"/></button>
            )}
            {hasBannerCarousel && (
              <>
                <button
                  type="button"
                  onClick={() => moveBanner(-1)}
                  className="absolute left-2 top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition hover:bg-black/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white sm:flex"
                  aria-label="Banner anterior"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  onClick={() => moveBanner(1)}
                  className="absolute right-2 top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition hover:bg-black/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white sm:flex"
                  aria-label="Próximo banner"
                >
                  <ChevronRight size={20} />
                </button>
                <div className="absolute bottom-0 left-1/2 z-30 flex max-w-[80%] -translate-x-1/2 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {banners.map((banner, index) => (
                    <button
                      key={banner}
                      type="button"
                      onClick={() => setCurrentBanner(index)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center"
                      aria-label={`Exibir banner ${index + 1}`}
                      aria-current={index === currentBanner ? "true" : undefined}
                    >
                      <span
                        className={`block h-1.5 rounded-full bg-white shadow-sm transition-all ${
                          index === currentBanner ? "w-5 opacity-100" : "w-1.5 opacity-65"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
            </div>
          </div>
          )}

          <div data-storefront-identity className={storefrontTheme.show_banners && storefrontTheme.show_logo ? "-mt-1 relative z-10 px-3 sm:mt-0 sm:px-0" : "relative z-10 px-4 py-3"}>
            <div className="flex min-w-0 items-end gap-3 sm:gap-5">
              {storefrontTheme.show_logo && (
                <div className="relative flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden rounded-[18px] border-[3px] border-white bg-white shadow-[0_10px_24px_rgba(17,16,15,0.14)] sm:h-20 sm:w-20 sm:rounded-[18px] sm:border-4">
                  {restaurant.logo_url ? (
                    <Image src={restaurant.logo_url} alt={`Logo da ${restaurant.name}`} fill sizes="80px" className="object-contain p-1" />
                  ) : restaurant.image_url ? (
                    <Image src={restaurant.image_url} alt={`Logo da ${restaurant.name}`} fill sizes="80px" className="object-cover" />
                  ) : (
                    <span className="text-3xl font-black" style={{ color: primaryColor }}>
                      {restaurant.name.charAt(0)}
                    </span>
                  )}
                </div>
              )}
              <div className="min-w-0 flex-1 pb-1 pt-5 sm:pb-2 sm:pt-8">
                <div className="flex items-start justify-between gap-3">
                  <h1 className="truncate pr-2 text-[20px] font-black leading-tight tracking-tight text-gray-950 sm:text-[28px]">
                    {restaurant.name}
                  </h1>
                  <div className="sm:hidden">
                    {currentUser ? (
                      <button
                        onClick={() => router.push(`/minha-conta?returnUrl=${encodeURIComponent(pathname)}`)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Minha conta"
                        title="Minha conta"
                      >
                        <UserRound size={17} />
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          const accountUrl = `/minha-conta?returnUrl=${encodeURIComponent(pathname)}`;
                          router.push(`/auth?returnUrl=${encodeURIComponent(accountUrl)}`);
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Entrar na conta"
                        title="Entrar"
                      >
                        <UserRound size={17} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] font-bold text-gray-600 sm:mt-2.5 sm:text-sm">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 ${statusStyles}`}>
                    <span className={`h-2 w-2 rounded-full ${statusDotStyles}`} />
                    {storeStatus.label}
                  </span>
                  <span aria-hidden="true" className="text-gray-300">·</span>
                  <span>{deliveryEstimate}</span>
                  <span aria-hidden="true" className="text-gray-300">·</span>
                  <span>{deliveryFeeLabel}</span>
                </div>
              </div>
            </div>
            <div className="mt-2 flex min-w-0 flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-medium text-gray-500 sm:mt-3 sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <ShoppingBag size={14} className="shrink-0 text-gray-400" />
                {minimumOrderAmount > 0
                  ? `Pedido mínimo ${formatMoney(minimumOrderAmount)}`
                  : "Sem pedido mínimo"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CreditCard size={14} className="shrink-0 text-gray-400" />
                Pix, cartão e dinheiro
              </span>
              {storefrontTheme.show_reviews && Number(restaurant.rating_count || 0) > 0 && Number(restaurant.rating_average || 0) > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <Star size={14} className="fill-yellow-400 text-yellow-400" />
                  {Number(restaurant.rating_average).toFixed(1)}
                </span>
              )}
            </div>
            <details className="group mt-2">
              <summary className="flex cursor-pointer list-none items-center justify-between py-2 text-xs font-bold text-gray-600 sm:text-sm">
                <span>Informações da loja</span>
                <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
              </summary>
              <div className="grid gap-2 pb-2 text-xs text-gray-600 sm:grid-cols-2 sm:text-sm">
                <span className="inline-flex items-center gap-2">
                  <Clock3 size={15} className="shrink-0 text-gray-400" />
                  {todayHours}
                </span>
                {restaurant.phone && (
                  <a className="inline-flex items-center gap-2 hover:underline" href={`tel:${restaurant.phone}`}>
                    <Phone size={15} className="shrink-0 text-gray-400" />
                    {formatPhone(restaurant.phone)}
                  </a>
                )}
                <span className="inline-flex items-center gap-2 sm:col-span-2">
                  <MapPin size={15} className="shrink-0 text-gray-400" />
                  {[restaurant.address_street, restaurant.address_number, serviceRegion].filter(Boolean).join(", ")}
                </span>
              </div>
            </details>
          </div>

        </div>
      </section>

      <StorefrontPromotionDiscoveryBridge promotions={visiblePromotions} color={readableBrandColor}/>
      <div data-catalog-nav className="sticky top-0 z-30 w-full min-w-0 overflow-hidden border-b border-gray-200 bg-white transition-[padding,box-shadow] duration-200">
        <div className={`mx-auto w-full min-w-0 max-w-5xl px-2.5 transition-all duration-200 sm:px-6 ${isCatalogNavCompact ? "py-1 shadow-[0_5px_16px_rgba(17,16,15,0.05)]" : "py-2"}`}>
          <div className={`flex items-center gap-2 rounded-xl border border-gray-200 bg-[#f7f7f7] px-3 transition-all duration-200 sm:gap-2.5 sm:px-3.5 ${isCatalogNavCompact ? "mb-1 h-11" : "mb-2 h-11 sm:mb-2.5"}`}>
            <Search size={16} className="text-gray-400" />
            <input
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder="Buscar no cardápio"
              type="search"
              aria-label="Buscar produtos no cardápio"
              aria-controls="storefront-catalog"
              className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-gray-400 sm:text-sm"
            />
            {menuSearch && (
              <button type="button" aria-label="Limpar busca no cardápio" onClick={() => setMenuSearch("")} className="flex h-11 w-11 shrink-0 items-center justify-center text-gray-500">
                <X size={16} />
              </button>
            )}
          </div>
          <nav aria-label="Categorias do cardápio" ref={categoryNavRef} className="flex w-full min-w-0 gap-2 overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {displayedCategories.map((category) => (
              <button
                key={category.id}
                data-category-tab={category.id}
                aria-current={activeCategory === category.id ? "true" : undefined}
                onClick={() => navigateToCategory(category.id)}
                className={`max-w-[75vw] shrink-0 truncate whitespace-nowrap rounded-full border px-3.5 text-xs font-bold transition-all duration-200 sm:max-w-none sm:text-sm ${isCatalogNavCompact ? "min-h-11 py-2" : "min-h-11 py-2"} ${
                  activeCategory === category.id
                    ? "border-transparent text-gray-950"
                    : "border-gray-200 bg-white text-gray-600"
                }`}
                style={
                  activeCategory === category.id
                    ? { backgroundColor: storefrontTheme.category_style === "pill" ? primaryColor : "#ffffff", color: storefrontTheme.category_style === "pill" ? brandTextColor : readableBrandColor, borderBottomColor: readableBrandColor }
                    : undefined
                }
              >
                {category.name}
              </button>
            ))}
          </nav>
        </div>
      </div>

      <main id="storefront-catalog" className="mx-auto w-full min-w-0 max-w-5xl px-2.5 py-3 pb-32 sm:px-6 sm:py-5 lg:pb-5">
        {cartNotice && (
          <div role="status" aria-live="polite" className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
            <span>{cartNotice}</span>
            <button type="button" className="min-h-11 shrink-0 underline" onClick={dismissCartNotice} aria-label="Dispensar aviso da sacola">Entendi</button>
          </div>
        )}
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-4">
            {menuSearch && (
              <div className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-bold text-gray-700">
                <span role="status" aria-live="polite">{visibleProducts.length} {visibleProducts.length === 1 ? "resultado" : "resultados"} para &quot;{menuSearch}&quot;</span>
              </div>
            )}

            {!menuSearch && storefrontTheme.show_featured_section && featuredItems.length > 0 && (
              <section aria-label="Produtos em destaque" className="rounded-2xl bg-white p-3">
                <h2 className="mb-3 text-lg font-black">Destaques da casa</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {featuredItems.map((product) => <button type="button" key={product.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-gray-100 p-3 text-left" onClick={() => openProduct(product)} aria-label={`Ver destaque: ${product.name}`}>
                    {product.image_url && <div data-featured-photo className="relative size-16 shrink-0 overflow-hidden rounded-lg"><ProductImage src={product.image_url} alt={product.name} sizes="64px"/></div>}
                    <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold">{product.name}</span><span className="text-sm font-bold" style={{color:readableBrandColor}}>{formatMoney(product.price)}</span></span><Plus size={19} style={{color:readableBrandColor}}/>
                  </button>)}
                </div>
              </section>
            )}
            {displayedCategories.map((category) => {
              const categoryProducts = visibleProducts.filter((product) => product.category_id === category.id);
              if (categoryProducts.length === 0) return null;

              return (
                <section key={category.id} id={`cat-${category.id}`} data-category-section className="catalog-section w-full min-w-0 scroll-mt-28">
                  <div className="px-1 pb-2 pt-1 sm:px-1 sm:pb-3">
                    <h2 className="break-words text-[15px] font-black text-gray-950 sm:text-[17px]">{category.name}</h2>
                    <p className="mt-0.5 text-[10px] font-medium text-gray-500 sm:text-[11px]">{categoryProducts.length} {categoryProducts.length === 1 ? "item" : "itens"}</p>
                  </div>

                  <div data-catalog-layout={storefrontTheme.catalog_layout}
                    className={
                      storefrontTheme.catalog_layout === "list"
                        ? "space-y-2.5"
                        : `space-y-2.5 sm:grid sm:gap-3 sm:space-y-0 ${catalogGridClass}`
                    }
                  >
                    {categoryProducts.map((product) => {
                      const hasPaidAddons = product.addons?.some((group: any) =>
                        Array.isArray(group?.options)
                          ? group.options.some((option: any) => Number(option?.price) > 0)
                          : Number(group?.price) > 0,
                      );

                      return (
                        <button
                          key={product.id}
                          data-product-card
                          onClick={() => product.is_active && openProduct(product)}
                          disabled={!product.is_active}
                          className={`group relative text-left transition-all ${product.is_active ? "hover:-translate-y-0.5" : "cursor-not-allowed"} ${
                            storefrontTheme.catalog_layout !== "grid"
                              ? "flex w-full min-w-0 gap-3 overflow-hidden rounded-2xl border border-white/80 bg-white px-4 py-4 shadow-[0_5px_18px_rgba(17,16,15,0.05)] hover:bg-[#fffdfa] min-[380px]:gap-4 sm:px-5 sm:py-5"
                              : `flex w-full min-w-0 gap-3 overflow-hidden rounded-2xl px-4 py-4 hover:bg-[#fffdfa] min-[380px]:gap-4 sm:block sm:rounded-[20px] sm:p-3 ${cardTone}`
                          }`}
                        >
                          <div className={`min-w-0 flex-1 ${product.is_active ? "" : "opacity-55"}`}>
                            <div className="mb-2 flex flex-wrap gap-1.5">
                              {!product.is_active && <span className="rounded-md bg-gray-200 px-2 py-1 text-[9px] font-black uppercase text-gray-600">Indisponível</span>}
                              {storefrontTheme.show_promotion_discovery !== false && product.is_promotional && <span className="rounded-md bg-rose-50 px-2 py-1 text-[9px] font-black uppercase text-rose-700">Promoção</span>}
                              {product.is_vegetarian && <span className="rounded-md bg-emerald-50 px-2 py-1 text-[9px] font-black uppercase text-emerald-700">Vegetariano</span>}
                              {product.id === bestSellerProductId && <span className="rounded-md bg-amber-50 px-2 py-1 text-[9px] font-black uppercase text-amber-800">Mais pedido</span>}
                            </div>
                            <h3 className="break-words text-[14px] font-black leading-snug text-gray-950 [overflow-wrap:anywhere] sm:text-[16px]">{product.name}</h3>
                            <p className="mt-1.5 line-clamp-2 break-words text-[12px] leading-5 text-gray-500 [overflow-wrap:anywhere] sm:text-[13px]">{product.description}</p>
                            {!product.is_active && (
                              <p className="mt-2 text-xs font-bold text-gray-500">Temporariamente indisponível para pedidos.</p>
                            )}
                            <div className="mt-3 flex flex-wrap items-baseline gap-x-1 gap-y-0.5">
                              {hasPaidAddons && <span className="text-[10px] font-bold leading-none text-gray-400">A partir de</span>}
                              <span className="text-[15px] font-black" style={{color:readableBrandColor}}>{formatMoney(product.price)}</span>
                              <span data-product-noimage-action aria-hidden="true" className="ml-auto hidden size-11 items-center justify-center rounded-full" style={{backgroundColor:hexToRgba(primaryColor,0.12),color:readableBrandColor}}><Plus size={20}/></span>
                            </div>
                          </div>
                          {product.image_url && <div data-product-photo className={`relative overflow-hidden rounded-xl ${
                            storefrontTheme.catalog_layout !== "grid"
                              ? "aspect-square w-[clamp(112px,36vw,132px)] self-start flex-shrink-0 sm:w-36"
                              : "aspect-square w-[clamp(112px,36vw,132px)] self-start flex-shrink-0 sm:mt-3 sm:w-full"
                          }`}>
                            <ProductImage
                              src={product.image_url}
                              alt={product.name}
                              sizes="(max-width: 379px) 132px, (max-width: 640px) 132px, (max-width: 1280px) 144px, 320px"
                            />
                            {product.is_active && (
                              <span className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-white shadow-[0_4px_12px_rgba(17,16,15,0.14)]" style={{ color: primaryColor }}><Plus size={17} /></span>
                            )}
                            {!product.is_active && <div className="absolute inset-0 bg-white/45" />}
                          </div>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}

            {visibleProducts.length === 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white px-6 py-16 text-center">
                {menuSearch ? <Search className="mx-auto text-gray-300" size={36} /> : <ShoppingBag className="mx-auto text-gray-300" size={36} />}
                <p className="mt-3 font-bold text-gray-900">
                  {menuSearch ? "Nenhum item encontrado" : "Cardápio sendo preparado"}
                </p>
                <p className="mt-1 text-sm text-gray-500">
                  {menuSearch
                    ? "Tente buscar por outro nome, descrição ou complemento."
                    : "A loja ainda não publicou itens disponíveis. Volte novamente em breve."}
                </p>
                {menuSearch && (
                  <button onClick={() => setMenuSearch("")} className="mt-4 text-sm font-black" style={{ color: primaryColor }}>
                    Limpar busca
                  </button>
                )}
              </div>
            )}
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-28 rounded-2xl border border-gray-200 bg-white p-5">
              <h3 className="text-lg font-black text-gray-950">Sua sacola</h3>
              {cart.length === 0 ? (
                <div className="py-10 text-center">
                  <ShoppingBag className="mx-auto text-gray-300" size={36} />
                  <p className="mt-3 text-sm font-medium text-gray-500">Adicione itens para montar seu pedido.</p>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {cart.slice(0, 3).map((item) => (
                    <div key={item.internalId} className="border-b border-gray-100 pb-3 text-sm last:border-0">
                      <div className="flex justify-between gap-3">
                        <span className="line-clamp-1 font-medium text-gray-700">{item.product.name}</span>
                        <span className="shrink-0 font-bold text-gray-950">{formatMoney(item.totalPrice)}</span>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-1.5 py-1">
                          <button onClick={() => updateCartItemQuantity(item.internalId, item.quantity - 1)} className="p-0.5 text-gray-500" aria-label={`Diminuir ${item.product.name}`}><Minus size={13} /></button>
                          <span className="min-w-4 text-center text-xs font-black">{item.quantity}</span>
                          <button onClick={() => updateCartItemQuantity(item.internalId, item.quantity + 1)} className="p-0.5" style={{ color: primaryColor }} aria-label={`Aumentar ${item.product.name}`}><Plus size={13} /></button>
                        </div>
                        <div className="flex gap-3">
                          <button onClick={() => editCartItem(item)} className="text-xs font-bold" style={{ color: primaryColor }}>Editar</button>
                          <button onClick={() => removeFromCart(item.internalId)} className="text-xs font-bold text-gray-400 hover:text-rose-600">Remover</button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {cart.length > 3 && <p className="text-xs font-bold text-gray-400">+ {cart.length - 3} item(ns)</p>}
                  <div className="border-t border-gray-100 pt-3">
                    <div className="flex justify-between text-base font-black">
                      <span>Total</span>
                      <span>{formatMoney(cartSubtotal)}</span>
                    </div>
                    <button
                      onClick={() => {
                        setStep("cart");
                        setIsCartOpen(true);
                      }}
                      className="mt-4 w-full rounded-xl px-4 py-3 text-sm font-black text-white"
                      style={{ backgroundColor: primaryColor }}
                    >
                      Ver sacola
                    </button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      {!isCartOpen && !selectedProduct && (
        <div className="fixed bottom-0 left-0 right-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 sm:bottom-4 sm:px-6 sm:pb-0 lg:hidden">
          <div className="mx-auto max-w-3xl">
            {cart.length > 0 && <button
              onClick={() => {
                setStep("cart");
                setIsCartOpen(true);
              }}
              aria-label={`Abrir sacola com ${cartQuantity} ${cartQuantity === 1 ? "item" : "itens"}, subtotal ${formatMoney(cartSubtotal)}`}
              className="w-full min-h-14 rounded-2xl border border-white/80 bg-[#fffdfa] p-2.5 text-gray-950 shadow-[0_14px_36px_rgba(17,16,15,0.16)]"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: hexToRgba(primaryColor, 0.12), color: primaryColor }}>
                    <ShoppingBag size={18} />
                  </div>
                  <div className="min-w-0 text-left">
                    <p className="truncate text-sm font-black">Sacola · {cartQuantity} {cartQuantity === 1 ? "item" : "itens"}</p>
                    <p className="text-sm font-bold text-gray-600">{formatMoney(cartSubtotal)}</p>
                  </div>
                </div>
                <span className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-black" style={{ backgroundColor: primaryColor, color: brandTextColor }}>
                  Ver pedido <ArrowRight size={15} />
                </span>
              </div>
            </button>}
            <nav data-consumer-nav aria-label="Navegação do consumidor" className="mt-2 flex items-stretch justify-around gap-1 rounded-2xl border border-gray-200 bg-white p-1 shadow-sm">
              <button type="button" aria-current="page" className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold" style={{backgroundColor:hexToRgba(primaryColor,0.12),color:readableBrandColor}} onClick={() => window.scrollTo({top:0,behavior:"smooth"})}><Utensils size={19}/>Cardápio</button>
              {showBenefitsNavigation && <button type="button" className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold text-gray-700" onClick={() => openAccountPath("/minha-conta/fidelidade")}><Gift size={19}/>Benefícios</button>}
              <button type="button" className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold text-gray-700" onClick={() => {setStep("cart");setIsCartOpen(true)}}><ShoppingBag size={19}/>Sacola{cartQuantity > 0 ? ` (${cartQuantity})` : ""}</button>
              <button type="button" className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold text-gray-700" onClick={() => openAccountPath("/minha-conta")}><UserRound size={19}/>Conta</button>
            </nav>
          </div>
        </div>
      )}

      <ProductPicker
        product={selectedProduct}
        primaryColor={primaryColor}
        addonSelections={addonSelections}
        quantity={quantity}
        observation={observation}
        isEditing={Boolean(editingCartItemId)}
        onClose={closeProduct}
        onToggleAddon={toggleAddon}
        onQuantityChange={setQuantity}
        onObservationChange={setObservation}
        onAddToCart={addToCart}
        calculateProductTotal={calculateProductTotal}
      />
      <CheckoutDrawer
        isOpen={isCartOpen}
        step={step}
        primaryColor={primaryColor}
        cart={cart}
        cartSubtotal={cartSubtotal}
        customerName={customerName}
        customerPhone={customerPhone}
        savedAddresses={savedAddresses}
        usingSavedAddress={usingSavedAddress}
        address={address}
        calculatingFee={calculatingFee}
        deliveryInfo={deliveryInfo}
        hasAddressMinimum={hasAddressMinimum}
        deliveryError={deliveryError}
        couponCode={couponCode}
        appliedCoupon={appliedCoupon}
        verifyingCoupon={verifyingCoupon}
        discountAmount={discountAmount}
        feeValue={feeValue}
        finalTotal={finalTotal}
        checkoutRewards={checkoutRewards}
        selectedReward={selectedReward}
        selectedRewardId={selectedRewardId}
        rewardsLoading={rewardsLoading}
        rewardsError={rewardsError}
        rewardsOptedOut={rewardsOptedOut}
        paymentMethod={paymentMethod}
        changeFor={changeFor}
        cashNeedsChange={cashNeedsChange}
        checkoutError={checkoutError}
        completedOrder={completedOrder}
        couponError={couponError}
        isSubmitting={isSubmitting}
        storeStatus={storeStatus}
        minimumOrderAmount={minimumOrderAmount}
        scheduledOrdersEnabled={scheduledOrdersEnabled}
        pickupEnabled={pickupEnabled}
        fulfillmentType={fulfillmentType}
        pickupAddress={[restaurant?.address_street, restaurant?.address_number, restaurant?.address_neighborhood, restaurant?.address_city, restaurant?.address_state].filter(Boolean).join(", ")}
        minimumScheduleValue={minimumScheduleValue}
        scheduledFor={scheduledFor}
        onClose={() => setIsCartOpen(false)}
        onBackToCart={() => setStep("cart")}
        onContinueShopping={() => setIsCartOpen(false)}
        onBackToAddress={() => setStep("address")}
        onStepChange={setStep}
        onRemoveFromCart={removeFromCart}
        onCartItemQuantityChange={updateCartItemQuantity}
        onEditCartItem={(item) => {
          editCartItem(item);
          setIsCartOpen(false);
        }}
        onCustomerNameChange={(value) => { setCustomerName(value); setCheckoutError(""); }}
        onCustomerPhoneChange={(value) => { setCustomerPhone(value); setCheckoutError(""); }}
        onAddressChange={handleAddressChange}
        onBlurCep={handleBlurCep}
        onCalculateDelivery={calculateDeliveryForAddress}
        onRetryDelivery={() => calculateDeliveryForAddress(address)}
        onSelectSavedAddress={selectSavedAddress}
        onUseAnotherAddress={() => {
          setUsingSavedAddress(false);
          setAddress(EMPTY_ADDRESS);
          setDeliveryInfo(null);
          setDeliveryError("");
        }}
        onCouponCodeChange={(value) => { setCouponCode(value); setCouponError(""); }}
        onApplyCoupon={handleApplyCoupon}
        onRemoveCoupon={() => {
          setAppliedCoupon(null);
          setCouponCode("");
          setCouponError("");
          enableAutomaticReward();
        }}
        onSelectReward={handleSelectReward}
        onSkipRewards={handleSkipRewards}
        onEnableAutomaticReward={() => {
          enableAutomaticReward();
        }}
        onPaymentMethodChange={(value) => { setPaymentMethod(value); setCheckoutError(""); }}
        onChangeForChange={(value) => { setChangeFor(value); setCheckoutError(""); }}
        onCashNeedsChange={(value) => { setCashNeedsChange(value); setCheckoutError(""); }}
        onScheduledForChange={(value) => { setScheduledFor(value); setCheckoutError(""); }}
        onFulfillmentTypeChange={(value) => {
          setFulfillmentType(value);
          setCheckoutError("");
          setDeliveryError("");
          if (value === "pickup") setDeliveryInfo(null);
        }}
        onPlaceOrder={handlePlaceOrder}
        onTrackOrder={handleTrackCompletedOrder}
        onFinishOrder={handleFinishCompletedOrder}
      />
    </div>
  );
}

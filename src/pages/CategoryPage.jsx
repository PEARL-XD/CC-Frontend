import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon } from "@heroicons/react/outline";
import { useCart } from "../contexts/CartContext";
import StorefrontBanner from "../components/StorefrontBanner";
import ProductCard from "../components/ProductCard";
import useCatalogue from "../hooks/useCatalogue";
import "../storefront.css";
import { cataloguePriceForItem } from "../utils/cataloguePricing";
import {
  categorySlug,
  getCategoryMeta,
} from "../utils/categoryMeta";

export default function CategoryPage() {
  const { categorySlug: routeSlug } = useParams();
  const navigate = useNavigate();
  const { addItem, error: cartError } = useCart();

  const { sections, loading, error, banner, retry } = useCatalogue();
  const [showToast, setShowToast] = useState(false);
  const [heroImageIndex, setHeroImageIndex] = useState(0);
  const pendingAddsRef = useRef(new Set());
  const [pendingAdds, setPendingAdds] = useState(new Set());
  const toastTimer = useRef(null);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const currentSection = useMemo(() => {
    return (
      sections.find((section) => categorySlug(section.title) === routeSlug) ||
      null
    );
  }, [sections, routeSlug]);

  const currentMeta = getCategoryMeta(currentSection?.title || routeSlug);
  const heroCandidates = useMemo(() => {
    return [...new Set([
      currentSection?.image,
      currentMeta.image,
      _firstImageUrl(currentSection?.articles),
    ].filter(Boolean))];
  }, [currentSection?.image, currentMeta.image, currentSection?.articles]);

  const categoryLinks = useMemo(() => {
    return sections.map((section) => ({
      title: section.title,
      slug: categorySlug(section.title),
      meta: getCategoryMeta(section.title),
      active: categorySlug(section.title) === routeSlug,
    }));
  }, [sections, routeSlug]);

  const addToCartHandler = async (item, { selectedSize, amount }) => {
    if (!item) return;

    const isOutOfStock = item.isOutOfStock === true;
    const isUnavailable =
      item.isUnavailable === true ||
      item.isCategoryDisabled === true ||
      isOutOfStock ||
      currentSection?.isDisabled === true;

    if (isUnavailable) return;

    const key = `${item._id || item.id}-${selectedSize}`;
    if (pendingAddsRef.current.has(key)) return;

    pendingAddsRef.current.add(key);
    setPendingAdds(new Set(pendingAddsRef.current));

    try {
      const added = await addItem({
        _id: item._id || item.id,
        name: item.name || item.title || "Item",
        price: amount,
        selectedSize,
        quantity: 1,
        img: item.img || item.image || "",
        category: item.category || currentSection?.title || "",
      });
      if (!added) return;
      setShowToast(true);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setShowToast(false), 1800);
    } catch (err) {
      console.error("addItem failed:", err);
    } finally {
      pendingAddsRef.current.delete(key);
      setPendingAdds(new Set(pendingAddsRef.current));
    }
  };

  const heroImage =
    heroCandidates[heroImageIndex] || "";

  useEffect(() => {
    setHeroImageIndex(0);
  }, [routeSlug, currentSection?.image, currentMeta.image]);

  if (loading) {
    return (
      <div className="cc-storefront min-h-screen px-3 py-5 sm:px-6 lg:px-8" aria-busy="true" aria-label="Loading products">
        <div className="mx-auto max-w-7xl">
          <div className="mb-5 h-28 rounded-2xl bg-[#f0e6dc]" />
          <div className="cc-product-grid">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="cc-product-skeleton" />)}
          </div>
        </div>
      </div>
    );
  }

  if (error || !currentSection) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="rounded-[32px] border border-black/8 bg-white p-8 text-center shadow-[0_18px_50px_rgba(0,0,0,0.08)]">
          <p className="text-sm font-semibold uppercase tracking-[0.28em] text-[#E53935]">
            {error ? "Menu unavailable" : "Category not found"}
          </p>
          <h1 className="mt-3 text-3xl font-black text-[#161616]">
            {error || "We couldn't find this menu right now."}
          </h1>
          <p className="mt-3 text-base leading-8 text-black/65">
            Try going back to the category hub and pick another menu.
          </p>
          {error && <button type="button" onClick={retry} className="mt-4 min-h-11 rounded-xl bg-[#c92f2d] px-5 py-3 font-bold text-white">Try again</button>}
          <Link
            to="/home"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#fb923c] to-[#ef4444] px-5 py-3 text-sm font-bold text-white shadow-lg"
          >
            <ArrowLeftIcon className="h-4 w-4" />
            Back to categories
          </Link>
        </div>
      </div>
    );
  }

  const itemCount = currentSection.articles?.length || 0;

  return (
    <div className="cc-storefront min-h-[calc(100vh-64px)] px-3 py-4 pb-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        {cartError && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{cartError}</p>}
        <Link to="/home" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#766a63]">
          <ArrowLeftIcon className="h-4 w-4" /> All categories
        </Link>
        <nav className="cc-category-links" aria-label="Shop categories">
          {categoryLinks.map((link) => (
            <button key={link.slug} type="button" aria-current={link.active ? "page" : undefined} onClick={() => navigate(`/category/${link.slug}`)}>
              {link.meta.label}
            </button>
          ))}
        </nav>
        <StorefrontBanner className="my-3" enabled={banner.enabled} title={banner.title} message={banner.message} tone={banner.tone} />
        <header className="cc-category-hero">
          <div className="min-w-0">
            <div className="cc-eyebrow">The CleanChops selection</div>
            <h1 className="cc-storefront-heading mt-2">{currentSection.title}</h1>
            <p>{currentSection.isDisabled ? "This category is temporarily unavailable." : currentMeta.summary}</p>
          </div>
          {heroImage && <img src={heroImage} alt="" decoding="async" onError={() => setHeroImageIndex((index) => index + 1)} />}
        </header>
        <section aria-label="Products">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-bold">Explore the menu</h2>
            <p className="text-xs text-[#766a63]">{itemCount} item{itemCount === 1 ? "" : "s"}</p>
          </div>
          <div className="cc-product-grid">
            {currentSection.articles?.map((article, index) => {
              const item = String(article.category ?? "").trim() ? article : { ...article, category: currentSection.title };
              const pricing = cataloguePriceForItem(item);
              return <ProductCard
                key={item._id || item.id || index}
                item={item}
                pricing={pricing}
                disabled={currentSection.isDisabled === true}
                pending={pendingAdds.has(`${item._id || item.id}-${pricing.selectedSize}`)}
                priority={index < 2}
                onAdd={addToCartHandler}
              />;
            })}
          </div>
          {itemCount === 0 && <p className="rounded-2xl border border-[#eee3dc] bg-white p-8 text-center text-[#766a63]">No items here yet. Explore another category.</p>}
        </section>
      </div>

      {showToast && (
        <div className="fixed bottom-4 left-4 right-4 z-50 rounded-2xl bg-[#161616] px-5 py-3 text-center text-sm font-semibold text-white shadow-lg sm:bottom-6 sm:left-auto sm:right-6 sm:rounded-full">
          Item added to cart
        </div>
      )}
    </div>
  );
}

function _firstImageUrl(articles) {
  if (!Array.isArray(articles)) return "";
  for (const article of articles) {
    const url = String(article?.img || article?.image || "").trim();
    if (url) return url;
  }
  return "";
}

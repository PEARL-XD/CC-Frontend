import {
  defaultSelectedSizeForItem,
  getOldPriceForItem,
  getPackPriceForItem,
  isRtcCategory,
  packDisplayText,
  packOptionForSize,
  packOptionsForItem,
  pricingModeForItem,
} from "./packPricing.js";

const wholeRupees = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export const formatMenuPrice = (amount) => `\u20b9${wholeRupees.format(amount)}`;

export function cataloguePriceForItem(item) {
  const readyToCook = isRtcCategory(item?.category);
  const mode = pricingModeForItem(item);
  let selectedSize = defaultSelectedSizeForItem(item);
  let unitLabel = null;

  if (!readyToCook && mode === "uncooked") {
    selectedSize = 1000;
    unitLabel = "/ kg";
  } else if (!readyToCook && mode === "cooked" && getPackPriceForItem(item, 1000) > 0) {
    selectedSize = 1000;
    unitLabel = "Full portion";
  } else if (!readyToCook && mode === "rtc") {
    const full = packOptionsForItem(item).find((option) =>
      option.label.trim().toLowerCase() === "full" && option.price > 0);
    if (full) {
      selectedSize = full.grams;
      unitLabel = "Full portion";
    }
  }

  const amount = getPackPriceForItem(item, selectedSize);
  const oldAmount = getOldPriceForItem(item, selectedSize);
  const quickAddPack = unitLabel === "/ kg" ? packOptionForSize(selectedSize, item).label : unitLabel;
  let caption = null;
  if (!readyToCook) {
    if (unitLabel === "/ kg") caption = quickAddPack;
    else if (!unitLabel) caption = packDisplayText(selectedSize, item);
  }

  return {
    selectedSize,
    amount,
    oldAmount: oldAmount != null && Math.round(oldAmount) > Math.round(amount) ? oldAmount : null,
    unitLabel,
    caption,
    quickAddPack,
    readyToCook,
  };
}

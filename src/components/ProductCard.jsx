import { useState } from "react";
import { Link } from "react-router-dom";
import { formatMenuPrice } from "../utils/cataloguePricing";

export default function ProductCard({ item, pricing, disabled = false, pending = false, onAdd, priority = false }) {
  const [failedImage, setFailedImage] = useState("");
  const id = item._id || item.id;
  const name = item.name || item.title || "Item";
  const image = item.img || item.image || "";
  const unavailable = disabled || item.isUnavailable === true || item.isCategoryDisabled === true || item.isOutOfStock === true;
  const addLabel = pricing.quickAddPack ? `Add ${name} (${pricing.quickAddPack}) to cart` : `Add ${name} to cart`;
  const details = `/product/${id}`;
  const content = <>
    <div className="cc-product-image">
      {image && failedImage !== image ? <img src={image} alt={name} loading={priority ? "eager" : "lazy"} decoding="async" onError={() => setFailedImage(image)} /> :
        <div className="cc-image-placeholder" role="img" aria-label={`${name}: image unavailable`}><span>CleanChops</span><small>Image coming soon</small></div>}
      {unavailable && <span className="cc-stock-label">{item.isOutOfStock ? "Out of stock" : "Coming soon"}</span>}
    </div>
    <div className="cc-product-copy">
      <h3 title={name}>{name}</h3>
      {item.desc && <p>{item.desc}</p>}
    </div>
  </>;

  return <article className="cc-product-card" aria-label={name} data-unavailable={unavailable || undefined}>
    {unavailable ? <div>{content}</div> : <Link className="cc-product-details" to={details} aria-label={`View ${name}`}>{content}</Link>}
    <div className="cc-product-bottom">
      <div className="cc-product-actions">
        <div className="cc-product-price">
          <strong>{formatMenuPrice(pricing.amount)}</strong>
          {pricing.unitLabel && <small className="cc-price-unit"> {pricing.unitLabel}</small>}
          {pricing.oldAmount != null && <del>{formatMenuPrice(pricing.oldAmount)}</del>}
        </div>
        <button type="button" className="cc-add-button" disabled={unavailable || pending} aria-label={unavailable ? `${name} unavailable` : addLabel} aria-busy={pending} onClick={() => onAdd(item, pricing)}>
          {pending ? "Adding…" : unavailable ? (item.isOutOfStock ? "Sold out" : "Soon") : "+ Add"}
        </button>
      </div>
      {pricing.caption && <p className="cc-product-pack">{pricing.caption}</p>}
    </div>
    {!unavailable && !pricing.readyToCook && <Link className="cc-customize" to={details} aria-label={`Customize ${name}`}>{pricing.unitLabel === "/ kg" ? "Choose your cut & size" : "View options"} <span aria-hidden="true">→</span></Link>}
  </article>;
}

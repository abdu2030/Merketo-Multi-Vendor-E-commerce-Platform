"use client";

import Link from "@/components/ui/link";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useProductChoice } from "@/components/products/product-choice";
import { StockAlert } from "@/components/products/stock-alert";
import { SaveButton } from "@/components/saved/save-button";
import { Notice } from "@/components/ui/states";
import { addCartItem } from "@/lib/cart";
import { messageFrom } from "@/lib/format";

const FEW_LEFT = 5;

/** Sits under the price, and stays at the bottom of the screen on phones. In a seller's preview it looks the same, but nothing can be bought. `whyClosed` is for a stall that is on a break. */
export function ProductPurchaseActions({ isPreview = false, whyClosed }: { isPreview?: boolean; whyClosed?: string }) {
  const { missing, price, product, remind, stockQuantity, variant } = useProductChoice();
  const { accessToken, isLoading, isSessionUnknown, retrySession } = useAuth();
  const [isAdding, setIsAdding] = useState(false);
  const [addedId, setAddedId] = useState("");
  const [isTried, setIsTried] = useState(false);
  const [error, setError] = useState("");
  const chosenId = variant?.id ?? product.id;
  const canBuy = stockQuantity > 0;
  const isNeverSold = product.optionNames.length > 0 && !missing.length && !variant;

  const remindToChoose = () => {
    remind();
    // Moving there also scrolls to it, which matters on a phone where the button stays on screen.
    document.querySelector<HTMLInputElement>("fieldset:not(:has(:checked)) input[name^='option-']")?.focus();
  };

  const handleAddToCart = async () => {
    if (!canBuy || isAdding) {
      return;
    }

    if (isPreview) {
      setIsTried(true);
      return;
    }

    setIsAdding(true);
    setAddedId("");
    setError("");

    try {
      await addCartItem(accessToken, { productId: product.id, variantId: variant?.id, quantity: 1 });
      setAddedId(chosenId);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t add this to your cart. Please try again."));
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="mt-6">
      {whyClosed ? (
        <Notice className="mb-3" tone="note">
          {whyClosed} You can’t buy this right now, but you can save it for later.
        </Notice>
      ) : (
        <div className="mb-3">
          <p className="text-sm text-muted" role="status">
            {isNeverSold
              ? "The stall doesn’t sell this combination."
              : !canBuy
                ? `${variant ? `${variant.optionValues.join(", ")} is sold out` : "Sold out"}.`
                : missing.length
                  ? `Choose your ${listMissing(missing)} to see what’s left.`
                  : stockQuantity <= FEW_LEFT
                    ? `Only ${stockQuantity} left`
                    : "In stock"}
          </p>
          {canBuy || isNeverSold || isPreview ? null : <StockAlert key={chosenId} name={product.title} productId={product.id} variantId={variant?.id} />}
        </div>
      )}
      <div className="bottom-bar fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper px-4 py-3 lg:static lg:border-0 lg:p-0">
        {addedId === chosenId ? (
          <Notice className="mb-3" tone="good">
            It’s in your cart.{" "}
            <Link className="link" href="/cart">
              Go to your cart
            </Link>
          </Notice>
        ) : null}
        {isTried ? (
          <Notice className="mb-3" tone="good">
            This is only a preview. Shoppers put it in their cart here.
          </Notice>
        ) : null}
        {error ? <Notice className="mb-3">{error}</Notice> : null}
        {isSessionUnknown ? <Notice className="mb-3">We couldn’t check whether you’re signed in. Wait a minute, then try again.</Notice> : null}

        <div className="flex gap-2.5">
          {whyClosed ? (
            <button className="btn flex-1 lg:h-[58px] lg:text-lg" disabled type="button">
              On a break
            </button>
          ) : isLoading ? (
            <button className="btn flex-1 lg:h-[58px] lg:text-lg" disabled type="button">
              One moment...
            </button>
          ) : isSessionUnknown ? (
            <button className="btn flex-1 lg:h-[58px] lg:text-lg" onClick={retrySession} type="button">
              Try again
            </button>
          ) : !canBuy ? (
            <button className="btn flex-1 lg:h-[58px] lg:text-lg" disabled type="button">
              Sold out
            </button>
          ) : missing.length ? (
            <button className="btn flex-1 lg:h-[58px] lg:text-lg" onClick={remindToChoose} type="button">
              Choose your {listMissing(missing)}
            </button>
          ) : (
            <button className="btn flex-1 lg:h-[58px] lg:text-lg" disabled={isAdding} onClick={() => void handleAddToCart()} type="button">
              {isAdding ? "Adding..." : `Add to cart, ${price}`}
            </button>
          )}
          {isPreview ? null : <SaveButton className="hidden lg:flex" product={product} shape="square" />}
        </div>
      </div>
    </div>
  );
}

/** "colour and size" */
function listMissing(names: string[]) {
  return names.map((name) => name.toLowerCase()).join(" and ");
}
